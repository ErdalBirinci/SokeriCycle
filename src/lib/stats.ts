/**
 * Small, dependency-free statistics helpers.
 *
 * The app reports an effect as a percentage change with a confidence interval
 * and a two-sided p-value, so a visible window is never mistaken for a proven
 * one. All functions return null instead of NaN when a sample is too small.
 */

export interface Interval {
  estimate: number;
  low: number;
  high: number;
}

export interface TestResult {
  diff: number;
  t: number;
  df: number;
  p: number;
  ci: Interval;
}

export type Strength = 'strong' | 'moderate' | 'weak' | 'unclear' | 'insufficient';

const Z_975 = 1.959963984540054;

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Sample standard deviation (n − 1). */
export function sampleSd(values: number[]): number | null {
  if (values.length < 2) return null;
  const average = mean(values);
  if (average == null) return null;
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function logGamma(x: number): number {
  const coefficients = [
    76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2,
    -0.5395239384953e-5,
  ];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let series = 1.000000000190015;
  for (const coefficient of coefficients) {
    y += 1;
    series += coefficient / y;
  }
  return -tmp + Math.log((2.5066282746310005 * series) / x);
}

function betacf(a: number, b: number, x: number): number {
  const MAX_ITER = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= MAX_ITER; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta function I_x(a, b). */
function incompleteBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (front * betacf(a, b, x)) / a;
  return 1 - (front * betacf(b, a, 1 - x)) / b;
}

function tCdf(t: number, df: number): number {
  const x = df / (df + t * t);
  const tail = 0.5 * incompleteBeta(df / 2, 0.5, x);
  return t > 0 ? 1 - tail : tail;
}

/** Two-sided p-value for a t statistic. */
export function tTwoSided(t: number, df: number): number {
  if (!Number.isFinite(t) || df <= 0) return 1;
  return Math.min(1, Math.max(0, 2 * Math.min(tCdf(t, df), 1 - tCdf(t, df))));
}

/** Two-sided 95% critical value, Cornish–Fisher expansion around 1.96. */
export function tCritical95(df: number): number {
  if (!Number.isFinite(df) || df <= 0) return Z_975;
  if (df > 300) return Z_975;
  const z2 = Z_975 * Z_975;
  const g1 = ((z2 + 1) * Z_975) / 4;
  const g2 = (((5 * z2 + 16) * z2 + 3) * Z_975) / 96;
  const g3 = ((((3 * z2 + 19) * z2 + 17) * z2 - 15) * Z_975) / 384;
  return Z_975 + g1 / df + g2 / df ** 2 + g3 / df ** 3;
}

/** Welch's unequal-variance t test for two independent samples. */
export function welch(a: number[], b: number[]): TestResult | null {
  if (a.length < 2 || b.length < 2) return null;
  const meanA = mean(a);
  const meanB = mean(b);
  const sdA = sampleSd(a);
  const sdB = sampleSd(b);
  if (meanA == null || meanB == null || sdA == null || sdB == null) return null;
  const varianceA = sdA ** 2;
  const varianceB = sdB ** 2;
  const seA = varianceA / a.length;
  const seB = varianceB / b.length;
  const se = Math.sqrt(seA + seB);
  if (!Number.isFinite(se) || se === 0) return null;
  const diff = meanA - meanB;
  const t = diff / se;
  const denominator = seA ** 2 / (a.length - 1) + seB ** 2 / (b.length - 1);
  const df = denominator > 0 ? (seA + seB) ** 2 / denominator : a.length + b.length - 2;
  const margin = tCritical95(df) * se;
  return { diff, t, df, p: tTwoSided(t, df), ci: { estimate: diff, low: diff - margin, high: diff + margin } };
}

/**
 * Paired ratio of two per-cycle means, tested on the log scale so the result
 * is a percentage change with a symmetric interval. Positive = higher need.
 */
export function pairedRatio(
  numerator: number[],
  denominator: number[],
): { ratio: number; low: number; high: number; t: number; df: number; p: number } | null {
  if (numerator.length !== denominator.length || numerator.length < 2) return null;
  const logs: number[] = [];
  for (let i = 0; i < numerator.length; i += 1) {
    const a = numerator[i];
    const b = denominator[i];
    if (a > 0 && b > 0) logs.push(Math.log(a / b));
  }
  if (logs.length < 2) return null;
  const average = mean(logs);
  const sd = sampleSd(logs);
  if (average == null || sd == null) return null;
  const se = sd / Math.sqrt(logs.length);
  const df = logs.length - 1;
  const t = se === 0 ? 0 : average / se;
  const margin = tCritical95(df) * se;
  return {
    ratio: Math.exp(average),
    low: Math.exp(average - margin),
    high: Math.exp(average + margin),
    t,
    df,
    p: tTwoSided(t, df),
  };
}

export interface Trend {
  slope: number;
  intercept: number;
  r2: number;
  p: number;
  n: number;
}

/** Ordinary least squares with a two-sided test on the slope. */
export function linearTrend(x: number[], y: number[]): Trend | null {
  if (x.length !== y.length || x.length < 3) return null;
  const meanX = mean(x);
  const meanY = mean(y);
  if (meanX == null || meanY == null) return null;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i += 1) {
    const dx = x[i] - meanX;
    const dy = y[i] - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const r2 = syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  const df = x.length - 2;
  if (df <= 0) return null;
  const residual = Math.max(0, syy - slope * sxy);
  const se = Math.sqrt(residual / df / sxx);
  const t = se === 0 ? 0 : slope / se;
  return { slope, intercept, r2, p: tTwoSided(t, df), n: x.length };
}

export function strengthOf(p: number | null, lowPct: number | null, highPct: number | null): Strength {
  if (p == null) return 'insufficient';
  const crossesZero = lowPct != null && highPct != null && lowPct <= 0 && highPct >= 0;
  if (crossesZero) return p < 0.1 ? 'weak' : 'unclear';
  if (p < 0.01) return 'strong';
  if (p < 0.05) return 'moderate';
  if (p < 0.1) return 'weak';
  return 'unclear';
}

export function formatP(p: number | null): string {
  if (p == null || !Number.isFinite(p)) return '—';
  if (p < 0.001) return '<0.001';
  if (p < 0.01) return p.toFixed(3);
  return p.toFixed(2);
}

export function describeStrength(strength: Strength): string {
  switch (strength) {
    case 'strong':
      return 'Strong signal';
    case 'moderate':
      return 'Moderate signal';
    case 'weak':
      return 'Weak signal';
    case 'unclear':
      return 'Unclear signal';
    default:
      return 'Not enough cycles';
  }
}

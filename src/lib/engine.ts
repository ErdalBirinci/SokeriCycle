import type { DataSet, Phase, Profile } from './types';
import { addDays, daysBetween, todayKey, toDateKey, PHASE_LABEL } from './dates';
import {
  buildCycles,
  cycleDayFor,
  cycleStats,
  phaseForCycleDay,
  type CycleStats,
  type CycleWindow,
} from './cycle';
import { linearTrend, pairedRatio, strengthOf, welch, type Strength } from './stats';

export interface DayMetric {
  cycleDay: number;
  phase: Phase;
  daysObserved: number;
  meanGlucose: number | null;
  glucoseDelta: number | null;
  tir: number | null;
  basalUnits: number | null;
  bolusUnits: number | null;
  totalUnits: number | null;
  /** Insulin need relative to the follicular baseline (0.28 = +28%). */
  index: number | null;
  glucoseIndex: number | null;
  signal: number | null;
  smoothed: number | null;
  /** 0–100 relative need score, 50 = personal follicular baseline. */
  score: number | null;
}

export interface PhaseStat {
  phase: Phase;
  label: string;
  daysObserved: number;
  meanGlucose: number | null;
  tir: number | null;
  basalUnits: number | null;
  bolusUnits: number | null;
  totalUnits: number | null;
  index: number | null;
  shareOfWindow: number | null;
}

export interface OverallMetrics {
  meanGlucose: number;
  sd: number;
  cv: number;
  tir: number;
  tar: number;
  tbr: number;
  gmi: number;
  readings: number;
  days: number;
}

export interface Baseline {
  totalUnits: number | null;
  basalUnits: number | null;
  bolusUnits: number | null;
  meanGlucose: number | null;
  tir: number | null;
  days: number;
  source: 'follicular' | 'overall' | 'profile';
}

export interface WindowStats {
  /** Paired cycles are compared within-cycle; unpaired falls back to day-level tests. */
  method: 'paired' | 'unpaired' | 'none';
  cycles: number;
  windowDays: number;
  follicularDays: number;
  /** Percentage change in daily insulin need versus the follicular phase. */
  estimatePct: number | null;
  ciLowPct: number | null;
  ciHighPct: number | null;
  pValue: number | null;
  /** Slope of the smoothed need index inside the window, percent per day. */
  slopePerDayPct: number | null;
  strength: Strength;
}

export interface ResistanceWindow {
  startDay: number;
  endDay: number;
  peakDay: number;
  uplift: number;
  source: 'insulin' | 'glucose';
  daysMeasured: number;
  confidence: 'low' | 'moderate' | 'high';
  confidenceScore: number;
  stats: WindowStats;
}

export interface DailyPoint {
  date: string;
  glucose: number | null;
  cycleDay: number | null;
  phase: Phase | null;
  totalUnits: number | null;
}

export interface HeatRow {
  start: string;
  end: string;
  length: number;
  cells: (number | null)[];
}

export interface CorrelationMap {
  ready: boolean;
  profile: Profile | null;
  cycles: CycleWindow[];
  cycleStats: CycleStats | null;
  days: DayMetric[];
  phases: PhaseStat[];
  baseline: Baseline | null;
  window: ResistanceWindow | null;
  overall: OverallMetrics | null;
  timeline: DailyPoint[];
  heatmap: HeatRow[];
  readings: number;
  observationDays: number;
  coverage: number;
  spanDays: number;
  maxCycleDay: number;
  cyclesAnalyzed: number;
}

interface DayRecord {
  date: string;
  cycleDay: number;
  phase: Phase;
  cycleIndex: number;
  glucoseSum: number;
  glucoseCount: number;
  glucoseSq: number;
  inRange: number;
  above: number;
  below: number;
  basal: number;
  bolus: number;
  hasInsulin: boolean;
}

const MAX_CYCLE_DAYS = 60;
const PHASE_ORDER: Phase[] = ['menstrual', 'follicular', 'ovulation', 'luteal'];

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function emptyMap(): CorrelationMap {
  return {
    ready: false,
    profile: null,
    cycles: [],
    cycleStats: null,
    days: [],
    phases: [],
    baseline: null,
    window: null,
    overall: null,
    timeline: [],
    heatmap: [],
    readings: 0,
    observationDays: 0,
    coverage: 0,
    spanDays: 0,
    maxCycleDay: 28,
    cyclesAnalyzed: 0,
  };
}

function overallMetrics(readings: { mgdl: number; t: number }[], profile: Profile, today: string): OverallMetrics | null {
  if (readings.length === 0) return null;
  const values = readings.map((reading) => reading.mgdl);
  const average = mean(values) ?? 0;
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
  const sd = Math.sqrt(variance);
  const inRange = readings.filter((r) => r.mgdl >= profile.targetLow && r.mgdl <= profile.targetHigh).length;
  const above = readings.filter((r) => r.mgdl > profile.targetHigh).length;
  const below = readings.filter((r) => r.mgdl < profile.targetLow).length;
  const dates = new Set(readings.map((reading) => toDateKey(new Date(reading.t))));
  const sorted = [...dates].sort();
  return {
    meanGlucose: average,
    sd,
    cv: average > 0 ? (sd / average) * 100 : 0,
    tir: (inRange / readings.length) * 100,
    tar: (above / readings.length) * 100,
    tbr: (below / readings.length) * 100,
    gmi: 3.31 + 0.02392 * average,
    readings: readings.length,
    days: sorted.length === 0 ? 0 : daysBetween(sorted[0], today) + 1,
  };
}

export function computeCorrelation(data: DataSet, now = new Date()): CorrelationMap {
  const profile = data.profile;
  const today = todayKey(now);
  const base = emptyMap();
  if (!profile) return base;

  const overall = overallMetrics(data.glucose, profile, today);
  const cycles = buildCycles(data.cycles, profile.cycleLength, profile.lutealLength, today);
  const stats = cycleStats(cycles);

  if (cycles.length === 0 || data.glucose.length === 0) {
    return { ...base, profile, cycles, cycleStats: stats, overall, readings: data.glucose.length };
  }

  const records: DayRecord[] = [];
  const byDate = new Map<string, DayRecord>();

  for (const cycle of cycles) {
    const lastDay = Math.min(cycle.length, Math.max(0, daysBetween(cycle.start, today) + 1));
    for (let day = 1; day <= lastDay; day += 1) {
      const date = addDays(cycle.start, day - 1);
      const record: DayRecord = {
        date,
        cycleDay: day,
        phase: phaseForCycleDay(day, cycle.length, profile.periodLength, profile.lutealLength),
        cycleIndex: cycle.index,
        glucoseSum: 0,
        glucoseCount: 0,
        glucoseSq: 0,
        inRange: 0,
        above: 0,
        below: 0,
        basal: 0,
        bolus: 0,
        hasInsulin: false,
      };
      records.push(record);
      byDate.set(date, record);
    }
  }

  for (const reading of data.glucose) {
    const record = byDate.get(toDateKey(new Date(reading.t)));
    if (!record) continue;
    record.glucoseSum += reading.mgdl;
    record.glucoseCount += 1;
    record.glucoseSq += reading.mgdl * reading.mgdl;
    if (reading.mgdl > profile.targetHigh) record.above += 1;
    else if (reading.mgdl < profile.targetLow) record.below += 1;
    else record.inRange += 1;
  }

  for (const dose of data.insulin) {
    const record = byDate.get(toDateKey(new Date(dose.t)));
    if (!record) continue;
    if (dose.kind === 'basal') record.basal += dose.units;
    else record.bolus += dose.units;
    record.hasInsulin = true;
  }

  const observationDays = records.filter((record) => record.glucoseCount > 0 || record.hasInsulin).length;
  if (observationDays === 0) {
    return { ...base, profile, cycles, cycleStats: stats, overall, readings: data.glucose.length };
  }

  const follicular = records.filter((record) => record.phase === 'follicular');
  const follicularInsulin = follicular.filter((record) => record.hasInsulin);
  const follicularGlucose = follicular.filter((record) => record.glucoseCount > 0);
  const allInsulin = records.filter((record) => record.hasInsulin);
  const allGlucose = records.filter((record) => record.glucoseCount > 0);

  const baselineInsulinDays = follicularInsulin.length >= 3 ? follicularInsulin : allInsulin;
  const baselineGlucoseDays = follicularGlucose.length >= 3 ? follicularGlucose : allGlucose;
  const baseline: Baseline = {
    totalUnits: mean(baselineInsulinDays.map((record) => record.basal + record.bolus)),
    basalUnits: mean(baselineInsulinDays.map((record) => record.basal)),
    bolusUnits: mean(baselineInsulinDays.map((record) => record.bolus)),
    meanGlucose: mean(baselineGlucoseDays.map((record) => record.glucoseSum / record.glucoseCount)),
    tir:
      baselineGlucoseDays.length > 0
        ? (baselineGlucoseDays.reduce((sum, record) => sum + record.inRange, 0) /
            baselineGlucoseDays.reduce((sum, record) => sum + record.glucoseCount, 0)) *
          100
        : null,
    days: baselineInsulinDays.length,
    source: follicularInsulin.length >= 3 ? 'follicular' : allInsulin.length > 0 ? 'overall' : 'profile',
  };

  const dayGroups = new Map<number, DayRecord[]>();
  for (const record of records) {
    const list = dayGroups.get(record.cycleDay) ?? [];
    list.push(record);
    dayGroups.set(record.cycleDay, list);
  }

  const maxCycleDay = Math.min(MAX_CYCLE_DAYS, Math.max(profile.cycleLength, ...cycles.map((cycle) => cycle.length)));
  const days: DayMetric[] = [];

  for (let day = 1; day <= maxCycleDay; day += 1) {
    const group = dayGroups.get(day) ?? [];
    const glucoseDays = group.filter((record) => record.glucoseCount > 0);
    const insulinDays = group.filter((record) => record.hasInsulin);
    const phase = phaseForCycleDay(day, profile.cycleLength, profile.periodLength, profile.lutealLength);
    const dayGlucose = glucoseDays.length > 0 ? mean(glucoseDays.map((r) => r.glucoseSum / r.glucoseCount)) : null;
    const totalUnits = insulinDays.length > 0 ? mean(insulinDays.map((r) => r.basal + r.bolus)) : null;
    const basalUnits = insulinDays.length > 0 ? mean(insulinDays.map((r) => r.basal)) : null;
    const bolusUnits = insulinDays.length > 0 ? mean(insulinDays.map((r) => r.bolus)) : null;
    const index =
      baseline.totalUnits && baseline.totalUnits > 0 && totalUnits != null ? totalUnits / baseline.totalUnits - 1 : null;
    const glucoseDelta = dayGlucose != null && baseline.meanGlucose != null ? dayGlucose - baseline.meanGlucose : null;
    const glucoseIndex = glucoseDelta != null ? glucoseDelta / 100 : null;
    const signal = index ?? glucoseIndex;
    const tir =
      glucoseDays.length > 0
        ? (glucoseDays.reduce((sum, r) => sum + r.inRange, 0) /
            glucoseDays.reduce((sum, r) => sum + r.glucoseCount, 0)) *
          100
        : null;

    days.push({
      cycleDay: day,
      phase,
      daysObserved: group.filter((record) => record.glucoseCount > 0 || record.hasInsulin).length,
      meanGlucose: dayGlucose,
      glucoseDelta,
      tir,
      basalUnits,
      bolusUnits,
      totalUnits,
      index,
      glucoseIndex,
      signal,
      smoothed: null,
      score: signal != null ? Math.round(Math.min(100, Math.max(0, 50 + signal * 120))) : null,
    });
  }

  for (const metric of days) {
    const window: number[] = [];
    for (let offset = -1; offset <= 1; offset += 1) {
      const neighbour = days[metric.cycleDay - 1 + offset];
      if (neighbour && neighbour.signal != null) window.push(neighbour.signal);
    }
    metric.smoothed = window.length > 0 ? window.reduce((sum, value) => sum + value, 0) / window.length : null;
  }

  const hasInsulin = allInsulin.length > 0;
  const window = detectWindow(days, data.settings.resistanceThreshold / 100, hasInsulin ? 'insulin' : 'glucose', records);

  const phaseStats: PhaseStat[] = PHASE_ORDER.map((phase) => {
    const group = records.filter((record) => record.phase === phase);
    const glucoseDays = group.filter((record) => record.glucoseCount > 0);
    const insulinDays = group.filter((record) => record.hasInsulin);
    const totalUnits = insulinDays.length > 0 ? mean(insulinDays.map((r) => r.basal + r.bolus)) : null;
    const index = baseline.totalUnits && totalUnits != null ? totalUnits / baseline.totalUnits - 1 : null;
    const inWindowDays =
      window != null ? group.filter((record) => record.cycleDay >= window.startDay && record.cycleDay <= window.endDay).length : 0;
    return {
      phase,
      label: PHASE_LABEL[phase],
      daysObserved: group.filter((record) => record.glucoseCount > 0 || record.hasInsulin).length,
      meanGlucose: glucoseDays.length > 0 ? mean(glucoseDays.map((r) => r.glucoseSum / r.glucoseCount)) : null,
      tir:
        glucoseDays.length > 0
          ? (glucoseDays.reduce((sum, r) => sum + r.inRange, 0) /
              glucoseDays.reduce((sum, r) => sum + r.glucoseCount, 0)) *
            100
          : null,
      basalUnits: insulinDays.length > 0 ? mean(insulinDays.map((r) => r.basal)) : null,
      bolusUnits: insulinDays.length > 0 ? mean(insulinDays.map((r) => r.bolus)) : null,
      totalUnits,
      index,
      shareOfWindow: window != null && group.length > 0 ? (inWindowDays / group.length) * 100 : null,
    };
  });

  const heatmap: HeatRow[] = cycles.slice(-6).map((cycle) => {
    const cells: (number | null)[] = [];
    for (let day = 1; day <= cycle.length; day += 1) {
      const record = byDate.get(addDays(cycle.start, day - 1));
      const total = record && record.hasInsulin ? record.basal + record.bolus : null;
      cells.push(total != null && baseline.totalUnits ? total / baseline.totalUnits - 1 : null);
    }
    return { start: cycle.start, end: cycle.end, length: cycle.length, cells };
  });

  const dailyGlucose = new Map<string, { sum: number; count: number }>();
  for (const reading of data.glucose) {
    const key = toDateKey(new Date(reading.t));
    const bucket = dailyGlucose.get(key) ?? { sum: 0, count: 0 };
    bucket.sum += reading.mgdl;
    bucket.count += 1;
    dailyGlucose.set(key, bucket);
  }
  const dailyInsulin = new Map<string, number>();
  for (const dose of data.insulin) {
    const key = toDateKey(new Date(dose.t));
    dailyInsulin.set(key, (dailyInsulin.get(key) ?? 0) + dose.units);
  }

  const timeline: DailyPoint[] = [];
  for (let offset = 29; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset);
    const glucose = dailyGlucose.get(date);
    const mapped = cycleDayFor(date, cycles);
    timeline.push({
      date,
      glucose: glucose && glucose.count > 0 ? glucose.sum / glucose.count : null,
      cycleDay: mapped?.day ?? null,
      phase: mapped
        ? phaseForCycleDay(mapped.day, mapped.cycle.length, profile.periodLength, profile.lutealLength)
        : null,
      totalUnits: dailyInsulin.get(date) ?? null,
    });
  }

  const sortedDays = [...byDate.keys()].sort();
  const expectedDays = Math.max(1, cycles.length * profile.cycleLength);
  const analyzed = cycles.filter((cycle) => {
    const observed = records.filter((record) => record.cycleIndex === cycle.index && (record.glucoseCount > 0 || record.hasInsulin));
    return observed.length >= 5;
  }).length;

  return {
    ready: window != null,
    profile,
    cycles,
    cycleStats: stats,
    days,
    phases: phaseStats,
    baseline,
    window,
    overall,
    timeline,
    heatmap,
    readings: data.glucose.length,
    observationDays,
    coverage: Math.min(1, observationDays / expectedDays),
    spanDays: sortedDays.length > 1 ? daysBetween(sortedDays[0], today) + 1 : 1,
    maxCycleDay,
    cyclesAnalyzed: analyzed,
  };
}

function analyzeWindow(days: DayMetric[], records: DayRecord[], startDay: number, endDay: number): WindowStats {
  const inWindow = records.filter(
    (record) => record.cycleDay >= startDay && record.cycleDay <= endDay && record.hasInsulin,
  );
  const follicular = records.filter(
    (record) =>
      record.phase === 'follicular' && record.hasInsulin && !(record.cycleDay >= startDay && record.cycleDay <= endDay),
  );
  const windowUnits = inWindow.map((record) => record.basal + record.bolus);
  const follicularUnits = follicular.map((record) => record.basal + record.bolus);

  const perCycle = new Map<number, { window: number[]; follicular: number[] }>();
  for (const record of records) {
    if (!record.hasInsulin) continue;
    const entry = perCycle.get(record.cycleIndex) ?? { window: [], follicular: [] };
    if (record.cycleDay >= startDay && record.cycleDay <= endDay) {
      entry.window.push(record.basal + record.bolus);
    } else if (record.phase === 'follicular') {
      entry.follicular.push(record.basal + record.bolus);
    }
    perCycle.set(record.cycleIndex, entry);
  }

  const pairedWindow: number[] = [];
  const pairedFollicular: number[] = [];
  for (const entry of perCycle.values()) {
    if (entry.window.length > 0 && entry.follicular.length > 0) {
      const windowMean = mean(entry.window);
      const follicularMean = mean(entry.follicular);
      if (windowMean != null && follicularMean != null) {
        pairedWindow.push(windowMean);
        pairedFollicular.push(follicularMean);
      }
    }
  }

  let method: WindowStats['method'] = 'none';
  let estimatePct: number | null = null;
  let ciLowPct: number | null = null;
  let ciHighPct: number | null = null;
  let pValue: number | null = null;

  if (pairedWindow.length >= 2) {
    method = 'paired';
    const result = pairedRatio(pairedWindow, pairedFollicular);
    if (result) {
      estimatePct = (result.ratio - 1) * 100;
      ciLowPct = (result.low - 1) * 100;
      ciHighPct = (result.high - 1) * 100;
      pValue = result.p;
    }
  } else if (windowUnits.length >= 2 && follicularUnits.length >= 2) {
    const result = welch(windowUnits, follicularUnits);
    const reference = mean(follicularUnits);
    if (result && reference && reference > 0) {
      method = 'unpaired';
      estimatePct = (result.diff / reference) * 100;
      ciLowPct = (result.ci.low / reference) * 100;
      ciHighPct = (result.ci.high / reference) * 100;
      pValue = result.p;
    }
  }

  const trendPoints = days.filter(
    (day) => day.cycleDay >= startDay && day.cycleDay <= endDay && day.smoothed != null,
  );
  const trend = linearTrend(
    trendPoints.map((day) => day.cycleDay),
    trendPoints.map((day) => day.smoothed as number),
  );

  const cycles =
    method === 'paired'
      ? pairedWindow.length
      : new Set(inWindow.map((record) => record.cycleIndex)).size;

  return {
    method,
    cycles,
    windowDays: inWindow.length,
    follicularDays: follicular.length,
    estimatePct,
    ciLowPct,
    ciHighPct,
    pValue,
    slopePerDayPct: trend ? trend.slope * 100 : null,
    strength: strengthOf(pValue, ciLowPct, ciHighPct),
  };
}

function detectWindow(
  days: DayMetric[],
  threshold: number,
  source: 'insulin' | 'glucose',
  records: DayRecord[],
): ResistanceWindow | null {
  let best: { start: number; end: number; mean: number } | null = null;
  let cursor = 0;

  while (cursor < days.length) {
    const metric = days[cursor];
    const active = metric.cycleDay >= 8 && metric.smoothed != null && metric.smoothed >= threshold;
    if (!active) {
      cursor += 1;
      continue;
    }
    let end = cursor;
    while (end + 1 < days.length) {
      const next = days[end + 1];
      if (next.cycleDay < 8 || next.smoothed == null || next.smoothed < threshold) break;
      end += 1;
    }
    const slice = days.slice(cursor, end + 1);
    const observed = slice.filter((day) => day.daysObserved > 0);
    if (observed.length >= 2) {
      const value = mean(observed.map((day) => day.smoothed ?? 0)) ?? 0;
      const length = end - cursor + 1;
      const bestLength = best ? best.end - best.start + 1 : 0;
      if (best == null || length > bestLength || (length === bestLength && value > best.mean)) {
        best = { start: slice[0].cycleDay, end: slice[slice.length - 1].cycleDay, mean: value };
      }
    }
    cursor = end + 1;
  }

  if (!best) return null;

  const windowDays = days.filter((day) => day.cycleDay >= best.start && day.cycleDay <= best.end);
  const measured = windowDays.filter((day) => day.signal != null);
  const peak = measured.reduce((acc, day) => ((day.smoothed ?? 0) > (acc.smoothed ?? 0) ? day : acc), measured[0]);

  const stats = analyzeWindow(days, records, best.start, best.end);

  let confidenceScore = 25;
  if (stats.cycles >= 2) confidenceScore += 20;
  if (stats.cycles >= 3) confidenceScore += 20;
  if (stats.cycles >= 4) confidenceScore += 10;
  confidenceScore += Math.min(20, measured.length * 5);
  if (source === 'glucose') confidenceScore -= 15;
  if (stats.strength === 'strong') confidenceScore += 12;
  else if (stats.strength === 'moderate') confidenceScore += 6;
  else if (stats.strength === 'weak') confidenceScore -= 5;
  else if (stats.strength === 'unclear') confidenceScore -= 12;
  confidenceScore = Math.round(Math.min(95, Math.max(15, confidenceScore)));

  return {
    startDay: best.start,
    endDay: best.end,
    peakDay: peak?.cycleDay ?? best.start,
    uplift: measured.length > 0 ? mean(measured.map((day) => day.signal ?? 0)) ?? best.mean : best.mean,
    source,
    daysMeasured: measured.length,
    confidence: confidenceScore >= 75 ? 'high' : confidenceScore >= 50 ? 'moderate' : 'low',
    confidenceScore,
    stats,
  };
}

import type { DataSet } from './types';
import { daysBetween, formatDate, toDateKey } from './dates';

export type IssueSeverity = 'critical' | 'warning' | 'info';

export interface QualityIssue {
  id: string;
  severity: IssueSeverity;
  title: string;
  detail: string;
}

export interface DataGap {
  start: string;
  end: string;
  hours: number;
}

export interface QualityReport {
  score: number;
  grade: 'good' | 'fair' | 'limited';
  readings: number;
  insulinDoses: number;
  spanDays: number;
  daysWithReadings: number;
  readingCoverage: number;
  medianIntervalMinutes: number | null;
  expectedReadings: number;
  density: number;
  gaps: DataGap[];
  gapHours: number;
  duplicateTimestamps: number;
  implausibleValues: number;
  futureRecords: number;
  insulinDaysWithoutGlucose: number;
  glucoseDaysWithoutInsulin: number;
  issues: QualityIssue[];
}

const EMPTY: QualityReport = {
  score: 0,
  grade: 'limited',
  readings: 0,
  insulinDoses: 0,
  spanDays: 0,
  daysWithReadings: 0,
  readingCoverage: 0,
  medianIntervalMinutes: null,
  expectedReadings: 0,
  density: 0,
  gaps: [],
  gapHours: 0,
  duplicateTimestamps: 0,
  implausibleValues: 0,
  futureRecords: 0,
  insulinDaysWithoutGlucose: 0,
  glucoseDaysWithoutInsulin: 0,
  issues: [],
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

/**
 * Audits the record set before any correlation is trusted.
 *
 * The audit answers one practical question: is there enough continuous,
 * plausible data to place a day inside a cycle phase? It never edits data.
 */
export function auditData(data: DataSet, now = new Date()): QualityReport {
  const nowMs = now.getTime();
  const readings = [...data.glucose].sort((a, b) => a.t - b.t);
  if (readings.length === 0) {
    return {
      ...EMPTY,
      insulinDoses: data.insulin.length,
      issues: [
        {
          id: 'no-glucose',
          severity: 'critical',
          title: 'No glucose readings yet',
          detail: 'Import a CGM export or add a reading to start the cycle-phase analysis.',
        },
      ],
    };
  }

  const firstDay = toDateKey(new Date(readings[0].t));
  const lastDay = toDateKey(new Date(readings[readings.length - 1].t));
  const spanDays = Math.max(1, daysBetween(firstDay, lastDay) + 1);

  const perDay = new Map<string, number>();
  const seenMinutes = new Set<number>();
  let duplicateTimestamps = 0;
  let implausibleValues = 0;
  let futureRecords = 0;
  const intervals: number[] = [];

  readings.forEach((reading, index) => {
    const key = toDateKey(new Date(reading.t));
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
    const minute = Math.round(reading.t / 60000);
    if (seenMinutes.has(minute)) duplicateTimestamps += 1;
    seenMinutes.add(minute);
    if (reading.mgdl < 20 || reading.mgdl > 650) implausibleValues += 1;
    if (reading.t > nowMs + 60 * 60_000) futureRecords += 1;
    if (index > 0) {
      const delta = (reading.t - readings[index - 1].t) / 60000;
      if (delta >= 1 && delta <= 30) intervals.push(delta);
    }
  });

  const insulinDays = new Set<string>();
  for (const dose of data.insulin) {
    insulinDays.add(toDateKey(new Date(dose.t)));
    if (dose.t > nowMs + 60 * 60_000) futureRecords += 1;
    if (!Number.isFinite(dose.units) || dose.units <= 0 || dose.units > 200) implausibleValues += 1;
  }

  const daysWithReadings = perDay.size;
  const readingCoverage = Math.min(1, daysWithReadings / spanDays);
  const medianIntervalMinutes = median(intervals);
  const expectedPerDay = medianIntervalMinutes ? 1440 / medianIntervalMinutes : null;
  const expectedReadings = expectedPerDay ? Math.round(expectedPerDay * daysWithReadings) : readings.length;
  const density = expectedReadings > 0 ? Math.min(1.2, readings.length / expectedReadings) : 0;

  const gaps: DataGap[] = [];
  for (let i = 1; i < readings.length; i += 1) {
    const hours = (readings[i].t - readings[i - 1].t) / 3_600_000;
    if (hours >= 2) {
      gaps.push({
        start: toDateKey(new Date(readings[i - 1].t)),
        end: toDateKey(new Date(readings[i].t)),
        hours: Math.round(hours * 10) / 10,
      });
    }
  }
  gaps.sort((a, b) => b.hours - a.hours);
  const gapHours = gaps.reduce((sum, gap) => sum + gap.hours, 0);

  let insulinDaysWithoutGlucose = 0;
  for (const day of insulinDays) if (!perDay.has(day)) insulinDaysWithoutGlucose += 1;
  let glucoseDaysWithoutInsulin = 0;
  for (const day of perDay.keys()) if (!insulinDays.has(day)) glucoseDaysWithoutInsulin += 1;

  const issues: QualityIssue[] = [];

  if (!data.profile) {
    issues.push({
      id: 'no-profile',
      severity: 'critical',
      title: 'Profile missing',
      detail: 'The engine needs cycle length, period length and target range before it can place days.',
    });
  }

  if (readingCoverage < 0.5) {
    issues.push({
      id: 'coverage-low',
      severity: 'critical',
      title: 'Less than half of the calendar span has readings',
      detail: `${daysWithReadings} of ${spanDays} days contain CGM data. Phase averages will lean on a few days.`,
    });
  } else if (readingCoverage < 0.8) {
    issues.push({
      id: 'coverage-fair',
      severity: 'warning',
      title: 'Coverage has holes',
      detail: `${daysWithReadings} of ${spanDays} days contain readings (${Math.round(readingCoverage * 100)}%).`,
    });
  }

  if (density < 0.5) {
    issues.push({
      id: 'density-low',
      severity: 'warning',
      title: 'Sparser than the device interval',
      detail: `About ${Math.round(density * 100)}% of the readings expected at a ${
        medianIntervalMinutes ? Math.round(medianIntervalMinutes) : 5
      }-minute interval are present.`,
    });
  }

  if (gapHours > 24) {
    issues.push({
      id: 'gaps',
      severity: 'warning',
      title: 'Long sensor gaps',
      detail: `${Math.round(gapHours)} hours without readings across ${gaps.length} gaps; the longest is ${Math.round(
        gaps[0]?.hours ?? 0,
      )} hours.`,
    });
  }

  if (duplicateTimestamps > 0) {
    issues.push({
      id: 'duplicates',
      severity: 'info',
      title: 'Duplicate timestamps',
      detail: `${duplicateTimestamps} readings share a minute with another reading. New imports are deduplicated by minute.`,
    });
  }

  if (implausibleValues > 0) {
    issues.push({
      id: 'implausible',
      severity: 'warning',
      title: 'Values outside the sensor range',
      detail: `${implausibleValues} records fall outside 20–650 mg/dL or 0–200 U and may be sensor noise.`,
    });
  }

  if (futureRecords > 0) {
    issues.push({
      id: 'future',
      severity: 'warning',
      title: 'Records dated in the future',
      detail: `${futureRecords} records are stamped more than an hour ahead. Check the device clock or time zone.`,
    });
  }

  if (glucoseDaysWithoutInsulin > 0 && data.insulin.length > 0) {
    issues.push({
      id: 'insulin-missing',
      severity: 'info',
      title: 'Glucose days without insulin records',
      detail: `${glucoseDaysWithoutInsulin} days have CGM data but no logged dose. The engine falls back to glucose where insulin is missing.`,
    });
  }

  if (insulinDaysWithoutGlucose > 0) {
    issues.push({
      id: 'glucose-missing',
      severity: 'info',
      title: 'Insulin days without glucose records',
      detail: `${insulinDaysWithoutGlucose} days have doses but no CGM readings, so they cannot show a glucose response.`,
    });
  }

  let score = 100;
  if (readingCoverage < 0.5) score -= 30;
  else if (readingCoverage < 0.8) score -= 15;
  else if (readingCoverage < 0.95) score -= 5;
  if (density < 0.5) score -= 20;
  else if (density < 0.75) score -= 10;
  else if (density < 0.9) score -= 4;
  if (gapHours / spanDays > 2) score -= 15;
  else if (gapHours / spanDays > 1) score -= 8;
  if (duplicateTimestamps > 0) score -= 5;
  if (implausibleValues / Math.max(1, readings.length) > 0.02) score -= 10;
  else if (implausibleValues > 0) score -= 4;
  if (glucoseDaysWithoutInsulin > daysWithReadings * 0.5 && data.insulin.length > 0) score -= 10;
  if (futureRecords > 0) score -= 5;
  score = Math.round(Math.min(100, Math.max(0, score)));
  const grade = score >= 80 ? 'good' : score >= 60 ? 'fair' : 'limited';

  if (issues.length === 0) {
    issues.push({
      id: 'clean',
      severity: 'info',
      title: 'No structural problems found',
      detail: `Continuous readings from ${formatDate(firstDay, 'medium')} to ${formatDate(lastDay, 'medium')} with matching insulin logs.`,
    });
  }

  return {
    score,
    grade,
    readings: readings.length,
    insulinDoses: data.insulin.length,
    spanDays,
    daysWithReadings,
    readingCoverage,
    medianIntervalMinutes,
    expectedReadings,
    density,
    gaps: gaps.slice(0, 5),
    gapHours,
    duplicateTimestamps,
    implausibleValues,
    futureRecords,
    insulinDaysWithoutGlucose,
    glucoseDaysWithoutInsulin,
    issues,
  };
}

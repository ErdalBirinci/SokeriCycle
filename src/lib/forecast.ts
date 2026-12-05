import type { CycleContext, Profile, Phase } from './types';
import { addDays, daysBetween, formatDate, todayKey } from './dates';
import { ovulationDayFor, phaseForCycleDay } from './cycle';
import { contextInfo } from './context';
import type { CorrelationMap } from './engine';

export interface ForecastDay {
  date: string;
  cycleDay: number;
  phase: Phase;
  level: 'peak' | 'elevated' | 'watch' | 'baseline';
  uplift: number | null;
}

export interface ForecastWindow {
  startDay: number;
  endDay: number;
  peakDay: number | null;
  uplift: number | null;
  source: 'insulin' | 'glucose' | 'physiology';
}

export interface ForecastResult {
  ready: boolean;
  days: ForecastDay[];
  window: ForecastWindow | null;
  nextPeriod: string | null;
  nextOvulation: string | null;
  currentCycleDay: number | null;
  currentPhase: Phase | null;
  predictedCycles: { start: string; end: string }[];
  confidence: 'low' | 'moderate' | 'high';
  currentCycleStart: string | null;
}

/**
 * Projects the *learned* resistance window onto the upcoming calendar.
 * When no window has been measured yet, the physiological late-luteal
 * range is used and clearly labeled as unmeasured.
 */
export function buildForecast(
  map: CorrelationMap,
  profile: Profile | null,
  leadDays: number,
  now = new Date(),
  cycleContext: CycleContext = 'natural',
): ForecastResult {
  const today = todayKey(now);
  const empty: ForecastResult = {
    ready: false,
    days: [],
    window: null,
    nextPeriod: null,
    nextOvulation: null,
    currentCycleDay: null,
    currentPhase: null,
    predictedCycles: [],
    confidence: 'low',
    currentCycleStart: null,
  };
  if (!profile) return empty;

  const last = map.cycles[map.cycles.length - 1];
  const currentStart = last?.start ?? addDays(today, -Math.floor(profile.cycleLength / 2));
  const length = profile.cycleLength;
  const horizon = Math.max(leadDays, 21);

  const predictedCycles: { start: string; end: string }[] = [];
  let cursor = currentStart;
  for (let i = 0; i < 4; i += 1) {
    predictedCycles.push({ start: cursor, end: addDays(cursor, length - 1) });
    cursor = addDays(cursor, length);
  }

  const measured = map.window;
  const window: ForecastWindow = measured
    ? {
        startDay: measured.startDay,
        endDay: measured.endDay,
        peakDay: measured.peakDay,
        uplift: measured.uplift,
        source: measured.source,
      }
    : {
        startDay: Math.max(profile.periodLength + 10, length - 7),
        endDay: length,
        peakDay: null,
        uplift: null,
        source: 'physiology',
      };

  const days: ForecastDay[] = [];
  for (let offset = 0; offset <= horizon; offset += 1) {
    const date = addDays(today, offset);
    const cycle = predictedCycles.find((item, index) => {
      const end = index === predictedCycles.length - 1 ? item.end : addDays(item.start, length - 1);
      return daysBetween(item.start, date) >= 0 && daysBetween(date, end) >= 0;
    });
    if (!cycle) continue;
    const cycleDay = daysBetween(cycle.start, date) + 1;
    const phase = phaseForCycleDay(cycleDay, length, profile.periodLength, profile.lutealLength);
    const inWindow = cycleDay >= window.startDay && cycleDay <= window.endDay;
    const level: ForecastDay['level'] = inWindow
      ? cycleDay === window.peakDay
        ? 'peak'
        : 'elevated'
      : cycleDay >= window.startDay - 2 && cycleDay < window.startDay
        ? 'watch'
        : 'baseline';
    days.push({ date, cycleDay, phase, level, uplift: inWindow ? window.uplift : null });
  }

  const currentCycle = predictedCycles.find(
    (item) => daysBetween(addDays(item.start, -0), today) >= 0 && daysBetween(today, addDays(item.start, length - 1)) >= 0,
  );
  const currentDay = currentCycle ? daysBetween(currentCycle.start, today) + 1 : null;

  const upcomingStarts = predictedCycles.map((item) => item.start).filter((start) => daysBetween(today, start) > 0);
  const nextPeriod = upcomingStarts[0] ?? null;

  const ovulationDay = ovulationDayFor(length, profile.lutealLength);
  let nextOvulation: string | null = null;
  if (contextInfo(cycleContext).predictsOvulation) {
    let ovulationCursor = currentStart;
    let candidate = addDays(ovulationCursor, ovulationDay - 1);
    while (daysBetween(today, candidate) < 0) {
      ovulationCursor = addDays(ovulationCursor, length);
      candidate = addDays(ovulationCursor, ovulationDay - 1);
    }
    nextOvulation = candidate;
  }

  return {
    ready: true,
    days,
    window,
    nextPeriod,
    nextOvulation,
    currentCycleDay: currentDay,
    currentPhase: currentDay
      ? phaseForCycleDay(currentDay, length, profile.periodLength, profile.lutealLength)
      : null,
    predictedCycles,
    confidence: measured ? measured.confidence : 'low',
    currentCycleStart: currentCycle?.start ?? currentStart,
  };
}

export function forecastDaysInWindow(forecast: ForecastResult): ForecastDay[] {
  return forecast.days.filter((day) => day.level === 'peak' || day.level === 'elevated');
}

export function upliftPercent(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

/** All-day calendar events for the next resistance windows. */
export function buildIcs(forecast: ForecastResult, map: CorrelationMap): string {
  if (!forecast.ready || !forecast.window) return '';
  const groups: ForecastDay[][] = [];
  for (const day of forecast.days) {
    if (day.level !== 'peak' && day.level !== 'elevated') continue;
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && daysBetween(lastGroup[lastGroup.length - 1].date, day.date) === 1) lastGroup.push(day);
    else groups.push([day]);
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SokeriCycle//Insulin Resistance Forecast//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  const uplift = upliftPercent(forecast.window.uplift);
  const baseline = map.baseline?.totalUnits;

  groups.forEach((group, index) => {
    const start = group[0].date.replace(/-/g, '');
    const end = addDays(group[group.length - 1].date, 1).replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:sokericycle-${start}-${index}@local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:Luteal insulin resistance window (cycle day ${group[0].cycleDay}–${group[group.length - 1].cycleDay})`,
      `DESCRIPTION:${
        uplift != null
          ? `Learned insulin need is about ${uplift > 0 ? '+' : ''}${uplift}% versus your follicular baseline`
          : 'Physiological late-luteal window (not yet measured)'
      }${baseline ? `; baseline ${baseline.toFixed(1)} U/day` : ''}. Generated locally by SokeriCycle. Not medical advice.`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function forecastLabel(forecast: ForecastResult): string {
  if (!forecast.ready || !forecast.window) return 'Forecast unavailable';
  if (forecast.window.source === 'physiology') {
    return `Predicted late-luteal window · day ${forecast.window.startDay}–${forecast.window.endDay}`;
  }
  const uplift = upliftPercent(forecast.window.uplift);
  return `Resistance window · day ${forecast.window.startDay}–${forecast.window.endDay}${
    uplift != null ? ` · ${uplift > 0 ? '+' : ''}${uplift}%` : ''
  }`;
}

export function describeWindow(forecast: ForecastResult): string {
  if (!forecast.window) return 'No window yet';
  return `Cycle day ${forecast.window.startDay}–${forecast.window.endDay}`;
}

export function windowDateRange(forecast: ForecastResult): string {
  const days = forecastDaysInWindow(forecast).filter((day) => daysBetween(todayKey(), day.date) >= 0);
  if (days.length === 0) return 'Not in the next 21 days';
  return `${formatDate(days[0].date, 'short')} – ${formatDate(days[days.length - 1].date, 'short')}`;
}

import type { CycleEntry, Phase } from './types';
import { addDays, daysBetween, todayKey } from './dates';

export interface CycleWindow {
  index: number;
  start: string;
  end: string;
  length: number;
  ongoing: boolean;
  isPredicted: boolean;
  ovulationDay: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ovulationDayFor(cycleLength: number, lutealLength: number): number {
  return clamp(cycleLength - lutealLength, 10, Math.max(11, cycleLength - 5));
}

/**
 * Builds observed cycles from bleeding-start entries. A cycle ends the day
 * before the next entry; the newest cycle is projected with the profile's
 * average length so "today" always has a cycle day.
 */
export function buildCycles(
  entries: CycleEntry[],
  averageLength: number,
  lutealLength: number,
  today = todayKey(),
): CycleWindow[] {
  const starts = [...new Set(entries.map((entry) => entry.startDate))]
    .filter((key) => daysBetween(key, today) >= 0)
    .sort();
  const windows: CycleWindow[] = [];

  for (let i = 0; i < starts.length; i += 1) {
    const start = starts[i];
    const next = starts[i + 1];
    const daysSince = daysBetween(start, today) + 1;
    let length: number;
    let ongoing = false;
    let isPredicted = false;

    if (next) {
      length = clamp(daysBetween(start, next), 21, 60);
    } else {
      ongoing = daysSince <= averageLength + 10;
      length = clamp(Math.max(averageLength, ongoing ? daysSince : averageLength), 21, 60);
      isPredicted = daysSince > averageLength;
    }

    windows.push({
      index: i,
      start,
      end: addDays(start, length - 1),
      length,
      ongoing,
      isPredicted,
      ovulationDay: ovulationDayFor(length, lutealLength),
    });
  }

  return windows;
}

export function phaseForCycleDay(
  cycleDay: number,
  cycleLength: number,
  periodLength: number,
  lutealLength: number,
): Phase {
  const ovulation = ovulationDayFor(cycleLength, lutealLength);
  if (cycleDay <= periodLength) return 'menstrual';
  if (Math.abs(cycleDay - ovulation) <= 1) return 'ovulation';
  if (cycleDay < ovulation) return 'follicular';
  return 'luteal';
}

export function cycleDayFor(dateKey: string, cycles: CycleWindow[]): { day: number; cycle: CycleWindow } | null {
  for (const cycle of cycles) {
    const offset = daysBetween(cycle.start, dateKey);
    if (offset >= 0 && offset < cycle.length) {
      return { day: offset + 1, cycle };
    }
  }
  return null;
}

export function cycleDayToday(cycles: CycleWindow[], today = todayKey()): number | null {
  return cycleDayFor(today, cycles)?.day ?? null;
}

export interface CycleStats {
  average: number;
  shortest: number;
  longest: number;
  variability: number;
  measured: number;
}

export function cycleStats(cycles: CycleWindow[]): CycleStats | null {
  const measured = cycles.filter((cycle) => !cycle.ongoing && !cycle.isPredicted).map((cycle) => cycle.length);
  if (measured.length === 0) return null;
  const average = measured.reduce((sum, value) => sum + value, 0) / measured.length;
  const variance = measured.reduce((sum, value) => sum + (value - average) ** 2, 0) / measured.length;
  return {
    average: Math.round(average * 10) / 10,
    shortest: Math.min(...measured),
    longest: Math.max(...measured),
    variability: Math.round(Math.sqrt(variance) * 10) / 10,
    measured: measured.length,
  };
}

/** Contiguous phase blocks for charts and calendars. */
export function phaseBlocks(cycleLength: number, periodLength: number, lutealLength: number) {
  const ovulation = ovulationDayFor(cycleLength, lutealLength);
  return [
    { phase: 'menstrual' as Phase, start: 1, end: Math.min(periodLength, cycleLength) },
    { phase: 'follicular' as Phase, start: periodLength + 1, end: Math.max(periodLength + 1, ovulation - 2) },
    { phase: 'ovulation' as Phase, start: Math.max(1, ovulation - 1), end: ovulation + 1 },
    { phase: 'luteal' as Phase, start: ovulation + 2, end: cycleLength },
  ].filter((block) => block.end >= block.start);
}

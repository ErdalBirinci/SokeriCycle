import type { CycleEntry, GlucoseReading, InsulinDose, Profile } from './types';
import { addDays, dateKeyToUTC, daysBetween, toDateKey, todayKey } from './dates';
import { phaseForCycleDay, ovulationDayFor } from './cycle';

function mulberry32(seed: number): () => number {
  let value = seed;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DemoBundle {
  profile: Profile;
  cycles: CycleEntry[];
  glucose: GlucoseReading[];
  insulin: InsulinDose[];
}

/**
 * Builds roughly 4.5 months of 15-minute CGM data with a realistic luteal
 * resistance ramp, so the correlation engine has something to find on a
 * first visit. Every record is tagged as demo data.
 */
export function generateDemoData(now = new Date()): DemoBundle {
  const today = todayKey(now);
  const random = mulberry32(20260305);
  const lengths = [29, 28, 27, 28, 28];
  const currentDay = 24;
  const totalHistory = lengths.slice(0, 4).reduce((sum, value) => sum + value, 0);
  const firstStart = addDays(today, -(currentDay - 1) - totalHistory);

  const starts: string[] = [firstStart];
  for (let i = 0; i < lengths.length - 1; i += 1) {
    starts.push(addDays(starts[starts.length - 1], lengths[i]));
  }

  const cycles: CycleEntry[] = starts.map((start, index) => ({
    id: `demo_cycle_${index}`,
    startDate: start,
    source: 'demo',
    notes: index === starts.length - 1 ? 'Current cycle (demo)' : undefined,
  }));

  const profile: Profile = {
    name: 'Demo profile',
    cycleLength: 28,
    periodLength: 5,
    lutealLength: 14,
    basalDailyUnits: 22,
    icRatio: 10,
    isf: 50,
    targetLow: 70,
    targetHigh: 180,
    diagnosisYear: 2016,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const glucose: GlucoseReading[] = [];
  const insulin: InsulinDose[] = [];
  const startMs = dateKeyToUTC(firstStart);
  const endMs = dateKeyToUTC(today) + 21 * 3600_000;

  const cycleInfoFor = (timestamp: number) => {
    const key = toDateKey(new Date(timestamp));
    let index = 0;
    for (let i = 0; i < starts.length; i += 1) {
      if (daysBetween(starts[i], key) >= 0) index = i;
    }
    const length = lengths[index] ?? 28;
    const day = Math.min(length, daysBetween(starts[index], key) + 1);
    const phase = phaseForCycleDay(day, length, profile.periodLength, profile.lutealLength);
    const ovulation = ovulationDayFor(length, profile.lutealLength);
    const lutealProgress = day > ovulation ? (day - ovulation) / Math.max(1, length - ovulation) : 0;
    const bell = lutealProgress > 0 ? Math.sin(Math.PI * Math.min(1, lutealProgress ** 0.85)) : 0;
    return { day, length, phase, bell };
  };

  const baseMs = dateKeyToUTC(today);
  const firstMs = Math.max(startMs, baseMs - 132 * 86_400_000);

  for (let timestamp = firstMs; timestamp <= endMs; timestamp += 15 * 60_000) {
    const date = new Date(timestamp);
    const localKey = `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`;
    if (daysBetween(firstStart, localKey) < 0) continue;
    const info = cycleInfoFor(timestamp);
    const hour = date.getHours() + date.getMinutes() / 60;

    const dawn = 13 * Math.exp(-((hour - 6.5) ** 2) / 3.2);
    const circadian = 6 * Math.cos(((hour - 15) / 24) * Math.PI * 2);

    const meals = [
      { at: 8, carbs: 45, spike: 62 },
      { at: 13, carbs: 55, spike: 58 },
      { at: 19.5, carbs: 60, spike: 72 },
    ];
    let mealEffect = 0;
    for (const meal of meals) {
      const delta = hour - meal.at;
      if (delta >= 0 && delta < 5) {
        const rise = meal.spike * Math.exp(-((delta - 0.55) ** 2) / 0.55);
        const tail = meal.spike * 0.28 * Math.exp(-((delta - 2.6) ** 2) / 2.6);
        mealEffect += rise + tail;
      }
    }

    const resistance = 15 * info.bell;
    const noise = (random() - 0.5) * 16 + (random() - 0.5) * 6;
    let value = 108 + circadian + dawn + mealEffect + resistance + noise;

    if (hour > 23 || hour < 5) value -= 4;
    if (info.phase === 'menstrual' && info.day <= 2) value += 5;
    if (random() < 0.0025) value -= 28;

    value = Math.max(58, Math.min(286, Math.round(value)));
    glucose.push({
      id: `demo_g_${timestamp}`,
      t: timestamp,
      mgdl: value,
      source: 'demo',
      tag: info.phase,
    });
  }

  for (let offset = 0; offset <= 132; offset += 1) {
    const key = addDays(firstStart, offset);
    if (daysBetween(key, today) < 0) break;
    if (daysBetween(firstStart, key) < 0) continue;
    const noon = dateKeyToUTC(key) + 12 * 3600_000;
    const info = cycleInfoFor(noon);

    const basal = 22 * (1 + 0.3 * info.bell);
    insulin.push({
      id: `demo_basal_${key}`,
      t: dateKeyToUTC(key) + 7.5 * 3600_000,
      units: Math.round(basal * 20) / 20,
      kind: 'basal',
      source: 'demo',
      note: 'Daily basal (demo)',
    });

    const meals = [
      { at: 8, carbs: 45 },
      { at: 13, carbs: 55 },
      { at: 19.5, carbs: 60 },
    ];
    for (const meal of meals) {
      const units = (meal.carbs / 10) * (1 + 0.24 * info.bell);
      insulin.push({
        id: `demo_bolus_${key}_${meal.at}`,
        t: dateKeyToUTC(key) + (meal.at + 0.1) * 3600_000,
        units: Math.round(units * 2) / 2,
        kind: 'bolus',
        source: 'demo',
        note: `${meal.carbs} g meal (demo)`,
      });
    }
  }

  return { profile, cycles, glucose, insulin };
}

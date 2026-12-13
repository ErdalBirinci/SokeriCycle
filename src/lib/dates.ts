import type { Phase } from './types';

export const DAY_MS = 86_400_000;

/** Local calendar date as YYYY-MM-DD. */
export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dateKeyToUTC(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Local Date at noon, so DST shifts never move the calendar day. */
export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDays(key: string, amount: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d + amount, 12, 0, 0, 0);
  return toDateKey(date);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((dateKeyToUTC(to) - dateKeyToUTC(from)) / DAY_MS);
}

export function todayKey(now = new Date()): string {
  return toDateKey(now);
}

export function startOfLocalDay(timestamp: number): Date {
  const d = new Date(timestamp);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function formatDate(key: string, style: 'short' | 'medium' | 'long' | 'weekday' = 'medium'): string {
  const date = fromDateKey(key);
  const options: Intl.DateTimeFormatOptions =
    style === 'short'
      ? { month: 'short', day: 'numeric' }
      : style === 'medium'
        ? { month: 'short', day: 'numeric', year: 'numeric' }
        : style === 'weekday'
          ? { weekday: 'short', month: 'short', day: 'numeric' }
          : { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
  return new Intl.DateTimeFormat('en-US', options).format(date);
}

export function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp));
}

export function formatDateTime(timestamp: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

/** Monday-based week key, used to chunk glucose readings on disk. */
export function isoWeekKey(timestamp: number): string {
  const date = new Date(timestamp);
  const day = (date.getDay() + 6) % 7;
  return addDays(toDateKey(date), -day);
}

export function relativeDay(key: string, now = new Date()): string {
  const delta = daysBetween(todayKey(now), key);
  if (delta === 0) return 'Today';
  if (delta === 1) return 'Tomorrow';
  if (delta === -1) return 'Yesterday';
  if (delta > 1) return `In ${delta} days`;
  return `${Math.abs(delta)} days ago`;
}

export const PHASE_LABEL: Record<Phase, string> = {
  menstrual: 'Menstrual',
  follicular: 'Follicular',
  ovulation: 'Ovulation',
  luteal: 'Luteal',
};

export const PHASE_COLOR: Record<Phase, string> = {
  menstrual: '#B4676B',
  follicular: '#7C9A7E',
  ovulation: '#C79A4B',
  luteal: '#7A2E4A',
};

/** Chip text needs a darker tone than the chart mark to pass WCAG AA at 10px. */
export const PHASE_TEXT: Record<Phase, string> = {
  menstrual: '#8f4a4f',
  follicular: '#4f6b51',
  ovulation: '#7a5a1c',
  luteal: '#6f2843',
};

export function formatSpan(days: number): string {
  if (days < 31) return `${days} day${days === 1 ? '' : 's'}`;
  const months = Math.round(days / 30.44);
  return `${months} month${months === 1 ? '' : 's'}`;
}

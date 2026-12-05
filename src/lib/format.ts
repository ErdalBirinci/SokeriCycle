import type { GlucoseUnit } from './types';

export const MMOL_FACTOR = 18.0182;

export function toDisplayGlucose(mgdl: number, unit: GlucoseUnit): number {
  return unit === 'mmol/L' ? mgdl / MMOL_FACTOR : mgdl;
}

export function fmtGlucose(mgdl: number | null | undefined, unit: GlucoseUnit, digits?: number): string {
  if (mgdl == null || !Number.isFinite(mgdl)) return '—';
  const value = toDisplayGlucose(mgdl, unit);
  const decimals = digits ?? (unit === 'mmol/L' ? 1 : 0);
  return value.toFixed(decimals);
}

export function glucoseUnitLabel(unit: GlucoseUnit): string {
  return unit;
}

export function fmtUnits(units: number | null | undefined, digits = 1): string {
  if (units == null || !Number.isFinite(units)) return '—';
  return `${units.toFixed(digits)} U`;
}

export function fmtRatio(value: number | null | undefined, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const percent = value * 100;
  const sign = percent > 0 ? '+' : '';
  return `${sign}${percent.toFixed(digits)}%`;
}

export function fmtPercent(value: number | null | undefined, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function fmtNumber(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return `${prefix}_${crypto.randomUUID()}`;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  return count === 1 ? singular : (pluralForm ?? `${singular}s`);
}

export function downloadText(filename: string, content: string, mime = 'text/plain'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

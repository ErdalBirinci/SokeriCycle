import type { GlucoseReading, InsulinDose } from './types';
import { toDateKey } from './dates';
import { uid } from './format';

export interface ImportSummary {
  glucose: GlucoseReading[];
  insulin: InsulinDose[];
  warnings: string[];
  rows: number;
  skipped: number;
  firstDate: string | null;
  lastDate: string | null;
}

function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',' || char === ';' || char === '\t') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((line) => line.some((value) => value.trim().length > 0));
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function parseTimestamp(raw: string): number | null {
  const value = raw.trim().replace(/^"|"$/g, '');
  if (!value) return null;
  if (/^\d{10}$/.test(value)) return Number(value) * 1000;
  if (/^\d{13}$/.test(value)) return Number(value);

  const iso = value.replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}T\d{1,2}:\d{2}/.test(iso)) {
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
  }

  const match = value.match(
    /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (match) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    const year = Number(match[3]);
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    const parsed = new Date(
      year,
      month - 1,
      day,
      Number(match[4] ?? 0),
      Number(match[5] ?? 0),
      Number(match[6] ?? 0),
    );
    return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
  }

  const fallback = new Date(value);
  return Number.isNaN(fallback.getTime()) ? null : fallback.getTime();
}

function numeric(value: string | undefined): number | null {
  if (value == null) return null;
  const cleaned = value.trim().replace(',', '.');
  if (!cleaned) return null;
  // Never harvest digits out of text: a device name like "G6" must not become 6.
  if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) return Number(cleaned);
  const withUnit = cleaned.match(/^(-?\d+(?:\.\d+)?)\s*(?:mg\/dl|mmol\/l|u|units?)$/i);
  return withUnit ? Number(withUnit[1]) : null;
}

const GLUCOSE_HEADER_PRIORITY = ['historicglucose', 'glucosevalue', 'scanglucose', 'glucose'];

/**
 * Accepts Dexcom Clarity, LibreView and generic CGM/insulin CSV exports.
 * Timestamps without a year-first order are read as day-month-year.
 */
export function parseImport(text: string): ImportSummary {
  const warnings: string[] = [];
  const glucose: GlucoseReading[] = [];
  const insulin: InsulinDose[] = [];
  const rows = splitCsv(text);
  if (rows.length < 2) {
    return { glucose, insulin, warnings: ['The file has no data rows.'], rows: 0, skipped: 0, firstDate: null, lastDate: null };
  }

  let headerIndex = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i += 1) {
    const normalized = rows[i].map(normalize);
    const hasSignal = normalized.some(
      (cell) => cell.includes('glucose') || cell.includes('insulin') || cell.includes('timestamp'),
    );
    if (hasSignal && normalized.length >= 3) {
      headerIndex = i;
      break;
    }
  }
  if (headerIndex === -1) {
    return {
      glucose,
      insulin,
      warnings: ['No header row with glucose, insulin or timestamp columns was found.'],
      rows: rows.length,
      skipped: 0,
      firstDate: null,
      lastDate: null,
    };
  }

  const header = rows[headerIndex].map(normalize);
  const timestampIndex = header.findIndex(
    (cell) => cell.includes('timestamp') || cell === 'date' || cell === 'datetime' || cell.includes('devicedate'),
  );
  if (timestampIndex === -1) {
    warnings.push('No timestamp column was found, so the file could not be imported.');
    return { glucose, insulin, warnings, rows: rows.length - headerIndex - 1, skipped: 0, firstDate: null, lastDate: null };
  }

  const glucoseCandidates = header
    .map((cell, index) => ({ cell, index }))
    .filter(({ cell }) => cell.includes('glucose') && !cell.includes('rate') && !cell.includes('ketone') && !cell.includes('strip'));
  const glucoseIndex =
    GLUCOSE_HEADER_PRIORITY.map((needle) => glucoseCandidates.find(({ cell }) => cell.includes(needle))?.index).find(
      (value) => value != null,
    ) ?? glucoseCandidates[0]?.index ?? -1;
  // LibreView writes scans and historic values in separate columns; one row can
  // carry only the scan. Read the alternate column when the primary is empty.
  const alternateGlucoseIndex =
    glucoseCandidates.find(({ cell, index }) => index !== glucoseIndex && cell.includes('scan'))?.index ?? -1;
  const glucoseIsMmol = glucoseIndex >= 0 && header[glucoseIndex].includes('mmol');

  const insulinIndexes = header
    .map((cell, index) => ({ cell, index }))
    .filter(
      ({ cell }) =>
        (cell.includes('insulin') || cell.includes('basal') || cell.includes('bolus')) &&
        !cell.includes('nonnumeric') &&
        !cell.includes('total') &&
        !cell.includes('ratio'),
    );

  const eventTypeIndex = header.findIndex((cell) => cell === 'eventtype');
  const eventSubtypeIndex = header.findIndex((cell) => cell === 'eventsubtype');

  const seenGlucose = new Set<number>();
  const seenInsulin = new Set<string>();
  let skipped = 0;
  let convertedMmol = false;

  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const timestamp = parseTimestamp(row[timestampIndex] ?? '');
    if (timestamp == null) {
      skipped += 1;
      continue;
    }

    let added = false;
    const eventTypeValue = eventTypeIndex >= 0 ? (row[eventTypeIndex] ?? '').toLowerCase() : '';

    if (glucoseIndex >= 0 && eventTypeValue !== 'calibration') {
      const primary = row[glucoseIndex];
      const rawValue =
        alternateGlucoseIndex >= 0 && (primary == null || primary.trim() === '')
          ? numeric(row[alternateGlucoseIndex])
          : numeric(primary);
      if (rawValue != null && rawValue > 0) {
        let mgdl = rawValue;
        if (glucoseIsMmol || rawValue < 30) {
          mgdl = rawValue * 18.0182;
          convertedMmol = true;
        }
        if (mgdl >= 20 && mgdl <= 650) {
          const roundedTime = Math.round(timestamp / 60000);
          if (!seenGlucose.has(roundedTime)) {
            seenGlucose.add(roundedTime);
            glucose.push({ id: uid('g'), t: timestamp, mgdl: Math.round(mgdl), source: 'cgm' });
            added = true;
          }
        }
      }
    }

    const subtype = eventSubtypeIndex >= 0 ? (row[eventSubtypeIndex] ?? '').toLowerCase() : '';
    for (const column of insulinIndexes) {
      const units = numeric(row[column.index]);
      if (units == null || units <= 0 || units > 200) continue;
      const isBasal =
        column.cell.includes('longacting') || column.cell.includes('basal') || subtype.includes('long');
      const kind = isBasal ? 'basal' : 'bolus';
      const key = `${Math.round(timestamp / 60000)}:${kind}:${units}`;
      if (seenInsulin.has(key)) continue;
      seenInsulin.add(key);
      insulin.push({ id: uid('i'), t: timestamp, units, kind, source: 'manual' });
      added = true;
    }

    if (added && eventTypeValue === 'insulin' && glucose.length === 0 && insulin.length === 0) skipped += 0;
  }

  if (convertedMmol) warnings.push('Glucose values in mmol/L were converted to mg/dL for storage.');
  if (glucoseIndex === -1) warnings.push('No glucose column was found; only insulin rows were imported.');
  if (insulinIndexes.length === 0 && glucose.length > 0) warnings.push('No insulin column was found; the map will use glucose as its signal.');
  if (skipped > 0) warnings.push(`${skipped} row${skipped === 1 ? '' : 's'} had no usable timestamp and were skipped.`);
  if (glucose.length === 0 && insulin.length === 0) warnings.push('No usable readings were found in this file.');

  const allTimestamps = [...glucose.map((reading) => reading.t), ...insulin.map((dose) => dose.t)].sort((a, b) => a - b);

  return {
    glucose,
    insulin,
    warnings,
    rows: rows.length - headerIndex - 1,
    skipped,
    firstDate: allTimestamps.length > 0 ? toDateKey(new Date(allTimestamps[0])) : null,
    lastDate: allTimestamps.length > 0 ? toDateKey(new Date(allTimestamps[allTimestamps.length - 1])) : null,
  };
}

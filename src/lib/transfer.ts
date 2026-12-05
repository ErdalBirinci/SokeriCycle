import type { DataSet, Settings } from './types';
import { emptyDataset } from './types';
import { base64ToBytes, bytesToBase64, open as openSealed, randomBytes, seal } from './crypto';

/**
 * Encrypted device-transfer file.
 *
 * Unlike the plain JSON backup, this file is safe to move through cloud
 * storage or email: everything except the envelope metadata is sealed with
 * AES-256-GCM under a key stretched from the transfer passphrase.
 */

export const TRANSFER_FORMAT = 'sokericycle-transfer';
const TRANSFER_ITERATIONS = 310_000;

export interface TransferEnvelope {
  app: 'SokeriCycle';
  format: typeof TRANSFER_FORMAT;
  version: 1;
  exportedAt: string;
  kdf: { name: 'PBKDF2-SHA256'; iterations: number; salt: string };
  cipher: { name: 'AES-256-GCM'; iv: string; ct: string };
  counts: { glucose: number; insulin: number; cycles: number };
}

export class TransferError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransferError';
  }
}

function encoded(value: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(value);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function deriveTransferKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoded(passphrase.normalize('NFKC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toBuffer(salt), iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function parseTransferEnvelope(text: string): TransferEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new TransferError('That file is not valid JSON.');
  }
  const envelope = parsed as Partial<TransferEnvelope>;
  if (envelope?.app !== 'SokeriCycle' || envelope.format !== TRANSFER_FORMAT) {
    throw new TransferError('That is not a SokeriCycle transfer file. Use Settings → Restore for plain JSON backups.');
  }
  if (envelope.version !== 1 || !envelope.kdf?.salt || !envelope.cipher?.iv || !envelope.cipher?.ct) {
    throw new TransferError('The transfer file is incomplete or from an unsupported version.');
  }
  return envelope as TransferEnvelope;
}

export async function createTransferFile(data: DataSet, passphrase: string, now = new Date()): Promise<string> {
  if (passphrase.length < 8) throw new TransferError('Use a transfer passphrase of at least 8 characters.');
  const salt = randomBytes(16);
  const key = await deriveTransferKey(passphrase, salt, TRANSFER_ITERATIONS);
  const payload = {
    profile: data.profile,
    cycles: data.cycles,
    glucose: data.glucose,
    insulin: data.insulin,
    settings: { ...data.settings, notificationsEnabled: false, lastNotified: null },
  };
  const sealed = await seal(key, payload);
  const envelope: TransferEnvelope = {
    app: 'SokeriCycle',
    format: TRANSFER_FORMAT,
    version: 1,
    exportedAt: now.toISOString(),
    kdf: { name: 'PBKDF2-SHA256', iterations: TRANSFER_ITERATIONS, salt: bytesToBase64(salt) },
    cipher: { name: 'AES-256-GCM', iv: sealed.iv, ct: sealed.ct },
    counts: { glucose: data.glucose.length, insulin: data.insulin.length, cycles: data.cycles.length },
  };
  return JSON.stringify(envelope, null, 2);
}

export async function openTransferFile(
  text: string,
  passphrase: string,
): Promise<{ data: DataSet; exportedAt: string; counts: TransferEnvelope['counts'] }> {
  const envelope = parseTransferEnvelope(text);
  const key = await deriveTransferKey(passphrase, base64ToBytes(envelope.kdf.salt), envelope.kdf.iterations);
  let payload: Partial<DataSet>;
  try {
    payload = await openSealed<Partial<DataSet>>(key, { iv: envelope.cipher.iv, ct: envelope.cipher.ct });
  } catch {
    throw new TransferError('That passphrase does not open this transfer file.');
  }
  if (!payload || !Array.isArray(payload.glucose) || !Array.isArray(payload.insulin) || !Array.isArray(payload.cycles)) {
    throw new TransferError('The transfer file is missing data arrays.');
  }
  if (!payload.profile) throw new TransferError('The transfer file does not contain a profile.');
  return {
    exportedAt: envelope.exportedAt,
    counts: envelope.counts,
    data: {
      profile: payload.profile,
      cycles: payload.cycles,
      glucose: [...payload.glucose].sort((a, b) => a.t - b.t),
      insulin: [...payload.insulin].sort((a, b) => a.t - b.t),
      settings: { ...emptyDataset().settings, ...(payload.settings as Partial<Settings>), notificationsEnabled: false },
    },
  };
}

/** Union of two record sets, deduplicated the same way the CSV importer does. */
export function mergeDatasets(current: DataSet, incoming: DataSet): DataSet {
  const glucoseKeys = new Set(current.glucose.map((reading) => Math.round(reading.t / 60_000)));
  const glucose = [...current.glucose];
  for (const reading of incoming.glucose) {
    const key = Math.round(reading.t / 60_000);
    if (glucoseKeys.has(key)) continue;
    glucoseKeys.add(key);
    glucose.push(reading);
  }

  const insulinKeys = new Set(
    current.insulin.map((dose) => `${Math.round(dose.t / 60_000)}:${dose.kind}:${dose.units}`),
  );
  const insulin = [...current.insulin];
  for (const dose of incoming.insulin) {
    const key = `${Math.round(dose.t / 60_000)}:${dose.kind}:${dose.units}`;
    if (insulinKeys.has(key)) continue;
    insulinKeys.add(key);
    insulin.push(dose);
  }

  const cycleStarts = new Set(current.cycles.map((cycle) => cycle.startDate));
  const cycles = [...current.cycles];
  for (const cycle of incoming.cycles) {
    if (cycleStarts.has(cycle.startDate)) continue;
    cycleStarts.add(cycle.startDate);
    cycles.push(cycle);
  }

  return {
    profile: current.profile ?? incoming.profile,
    cycles: cycles.sort((a, b) => a.startDate.localeCompare(b.startDate)),
    glucose: glucose.sort((a, b) => a.t - b.t),
    insulin: insulin.sort((a, b) => a.t - b.t),
    settings: { ...current.settings, ...(current.profile ? {} : incoming.settings), notificationsEnabled: false },
  };
}

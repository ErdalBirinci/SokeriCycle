/**
 * Client-side cryptography for the local vault.
 *
 * - A passphrase is stretched with PBKDF2-SHA256 (310k iterations, random salt).
 * - The derived AES-GCM-256 key never leaves memory and is not extractable.
 * - Every stored record gets a fresh random 96-bit IV.
 * - AES-GCM authenticates ciphertext, so tampering fails closed.
 */

export const KDF_ITERATIONS = 310_000;
const VERIFIER_TOKEN = 'sokericycle:vault:v1';
const CHECK_WORD = 'sokericycle-vault-check';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class PassphraseError extends Error {
  constructor() {
    super('That passphrase could not open this vault.');
    this.name = 'PassphraseError';
  }
}

function toBuf(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export interface SealedPayload {
  iv: string;
  ct: string;
}

export async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    toBuf(encoder.encode(passphrase.normalize('NFKC'))),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toBuf(salt), iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(key: CryptoKey, value: unknown): Promise<SealedPayload> {
  const iv = randomBytes(12);
  const plaintext = encoder.encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toBuf(iv) }, key, toBuf(plaintext));
  return { iv: bytesToBase64(iv), ct: bytesToBase64(new Uint8Array(ciphertext)) };
}

export async function open<T>(key: CryptoKey, payload: SealedPayload): Promise<T> {
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ct);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBuf(iv) }, key, toBuf(ciphertext));
  return JSON.parse(decoder.decode(plaintext)) as T;
}

export interface DerivedVault {
  key: CryptoKey;
  meta: {
    version: 1;
    salt: string;
    iterations: number;
    verifierIv: string;
    verifierCt: string;
    createdAt: string;
  };
}

export async function createVault(passphrase: string): Promise<DerivedVault> {
  const salt = randomBytes(16);
  const key = await deriveAesKey(passphrase, salt, KDF_ITERATIONS);
  const verifier = await seal(key, { token: VERIFIER_TOKEN, word: CHECK_WORD });
  return {
    key,
    meta: {
      version: 1,
      salt: bytesToBase64(salt),
      iterations: KDF_ITERATIONS,
      verifierIv: verifier.iv,
      verifierCt: verifier.ct,
      createdAt: new Date().toISOString(),
    },
  };
}

export async function unlockVault(
  passphrase: string,
  meta: { salt: string; iterations: number; verifierIv: string; verifierCt: string },
): Promise<CryptoKey> {
  const key = await deriveAesKey(passphrase, base64ToBytes(meta.salt), meta.iterations);
  try {
    const payload = await open<{ token?: string; word?: string }>(key, {
      iv: meta.verifierIv,
      ct: meta.verifierCt,
    });
    if (payload.token !== VERIFIER_TOKEN || payload.word !== CHECK_WORD) throw new PassphraseError();
    return key;
  } catch (error) {
    if (error instanceof PassphraseError) throw error;
    throw new PassphraseError();
  }
}

export function passphraseStrength(value: string): { score: 0 | 1 | 2 | 3 | 4; label: string; hint: string } {
  let score = 0;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
  if (/[0-9]/.test(value) || /[^A-Za-z0-9]/.test(value)) score += 1;
  if (value.length >= 16) score = Math.min(4, score + 1);
  const labels = ['Too short', 'Weak', 'Fair', 'Strong', 'Excellent'];
  const hints = [
    'Use at least 8 characters.',
    'Add length before adding symbols.',
    'A short phrase of 3–4 words works well.',
    'Remember it: it cannot be recovered.',
    'Remember it: it cannot be recovered.',
  ];
  return { score: score as 0 | 1 | 2 | 3 | 4, label: labels[score], hint: hints[score] };
}

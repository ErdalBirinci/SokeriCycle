import { bytesToBase64, base64ToBytes, open as openSealed, randomBytes, seal } from './crypto';
import type { PasskeyBinding } from './types';

/**
 * Experimental passkey quick unlock.
 *
 * WebAuthn's PRF extension gives the browser a deterministic 32-byte secret
 * for a credential, without a relying-party server. SokeriCycle derives a
 * wrapping key from that secret and stores the vault passphrase sealed under
 * it. The vault itself is unchanged: AES-256-GCM under a PBKDF2 key.
 *
 * Trade-off, stated in the UI: the passphrase is recoverable by anyone who can
 * pass the device's biometric or PIN check. Remove the binding at any time.
 */

interface PrfResults {
  prf?: {
    enabled?: boolean;
    results?: { first?: ArrayBuffer | null } | null;
  };
}

export class PasskeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PasskeyError';
  }
}

export function passkeysSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator.credentials?.create === 'function'
  );
}

export async function platformAuthenticatorAvailable(): Promise<boolean> {
  if (!passkeysSupported()) return false;
  try {
    const available = window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable;
    return available ? await available.call(window.PublicKeyCredential) : false;
  } catch {
    return false;
  }
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function prfSecret(credential: Credential | null): ArrayBuffer {
  if (!credential) throw new PasskeyError('The passkey prompt returned no credential.');
  const results = (credential as PublicKeyCredential).getClientExtensionResults() as unknown as PrfResults;
  const first = results.prf?.results?.first;
  if (!first) {
    throw new PasskeyError(
      'This browser or authenticator did not return a passkey secret (PRF). Try Chrome, Edge or Safari 18+, or keep using the passphrase.',
    );
  }
  return first;
}

async function keyFromSecret(secret: ArrayBuffer): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toBuffer(encoder.encode('sokericycle-passkey-kdf-v1')),
      info: toBuffer(encoder.encode('vault-passphrase-wrap')),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function friendly(error: unknown): PasskeyError {
  if (error instanceof PasskeyError) return error;
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return new PasskeyError('The passkey prompt was dismissed or timed out.');
    if (error.name === 'InvalidStateError') return new PasskeyError('This passkey is already registered on the device.');
    if (error.name === 'SecurityError') return new PasskeyError('This origin cannot use passkeys. Use the HTTPS site or localhost.');
  }
  return new PasskeyError(error instanceof Error ? error.message : 'The passkey operation failed.');
}

export async function enrollPasskey(passphrase: string, label: string): Promise<PasskeyBinding> {
  if (!passkeysSupported()) throw new PasskeyError('This browser does not support passkeys.');
  const salt = randomBytes(32);
  const challenge = randomBytes(32);
  const userId = randomBytes(16);

  try {
    const created = (await navigator.credentials.create({
      publicKey: {
        challenge: toBuffer(challenge),
        rp: { id: window.location.hostname, name: 'SokeriCycle' },
        user: { id: toBuffer(userId), name: 'sokericycle-vault', displayName: 'SokeriCycle vault' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'required',
          userVerification: 'required',
        },
        timeout: 60_000,
        attestation: 'none',
        extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    if (!created) throw new PasskeyError('No passkey was created.');

    // PRF output is only produced by an assertion, so evaluate it once now.
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: toBuffer(randomBytes(32)),
        allowCredentials: [{ id: created.rawId, type: 'public-key' }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: { prf: { eval: { first: toBuffer(salt) } } } as AuthenticationExtensionsClientInputs,
      },
    });
    const key = await keyFromSecret(prfSecret(assertion));
    const sealed = await seal(key, { passphrase });

    return {
      credentialId: bytesToBase64(new Uint8Array(created.rawId)),
      salt: bytesToBase64(salt),
      iv: sealed.iv,
      ct: sealed.ct,
      label,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    throw friendly(error);
  }
}

export async function unlockWithPasskey(binding: PasskeyBinding): Promise<string> {
  if (!passkeysSupported()) throw new PasskeyError('This browser does not support passkeys.');
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: toBuffer(randomBytes(32)),
        allowCredentials: [{ id: toBuffer(base64ToBytes(binding.credentialId)), type: 'public-key' }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: { prf: { eval: { first: toBuffer(base64ToBytes(binding.salt)) } } } as AuthenticationExtensionsClientInputs,
      },
    });
    const key = await keyFromSecret(prfSecret(assertion));
    const payload = await openSealed<{ passphrase?: string }>(key, { iv: binding.iv, ct: binding.ct });
    if (!payload.passphrase) throw new PasskeyError('The stored passphrase could not be read.');
    return payload.passphrase;
  } catch (error) {
    throw friendly(error);
  }
}

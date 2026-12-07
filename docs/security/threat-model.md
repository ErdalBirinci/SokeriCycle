# Threat model — the cycle vault

SokeriCycle holds the most sensitive data in the family: cycle days next to insulin doses and glucose,
which together describe someone's body closely enough to be worth stealing. The vault is the answer to
one question — *what does an attacker get from this device?* This page is that answer, written from the
code in `src/lib/crypto.ts`, `src/lib/db.ts` and `src/lib/transfer.ts`, not from intent.

## What is protected

| Asset | Where it lives | Encrypted |
| --- | --- | --- |
| Cycle entries (dates, flow, symptoms, notes) | IndexedDB, one blob | Yes |
| Associated insulin, glucose and weight values | same blob | Yes |
| The export file (`.sokeri.json`, CSV, FHIR) | Your downloads folder | **No** — plaintext by design |
| Passphrase | Nowhere; stretched on unlock | — |
| Salt, iteration count, IVs, verifier | Same record, alongside the ciphertext | Not secret, and not treated as secret |

## The design, as it stands

- **KDF.** PBKDF2-SHA256, 310 000 iterations, 16 random bytes of salt. Chosen because it is the one KDF
  every browser's WebCrypto provides; Argon2id would be better against GPUs and is not available without
  a WASM dependency.
- **Cipher.** AES-GCM-256, a fresh 12-byte random IV per encryption, key derived per unlock and
  non-extractable, so a script cannot read it back out of the `CryptoKey`.
- **Integrity.** GCM authenticates; a modified ciphertext fails to decrypt rather than decrypting into
  plausible nonsense. A wrong passphrase fails on the verifier before any data is touched.
- **Optional passkey.** `src/lib/passkey.ts` can unwrap the vault key with a platform authenticator, which
  moves the threat from "guess the passphrase" to "hold the unlocked device".

## Adversaries, and what they get

| Adversary | Result |
| --- | --- |
| Someone who steals the powered-off device | The ciphertext, salt and iteration count. Cost is one PBKDF2 guess per passphrase candidate; a weak passphrase is the whole risk. |
| Someone who steals the *unlocked* device | Everything: the vault is open in a tab, and IndexedDB is readable. Screen lock is the only defence, and there is no auto-lock timer yet. |
| A shared family computer | Same as above if the tab is open; a locked vault keeps the data shut. Browser profiles separate storage, so switching Windows users is a real boundary. |
| A malicious browser extension with host permissions | Everything typed into the page, including the passphrase. No web app can defend against this, and this one does not pretend to. |
| Script injected into the page (XSS) | Everything in memory while unlocked. The defence is having no dynamic HTML: all strings are rendered as text by React, and there is no `dangerouslySetInnerHTML`. That must stay true. |
| A tampered export file | Import parses and validates before writing; a malformed file must fail closed. This is the reason the format has a validator. |
| Network attacker | Nothing: there is no backend, no sync, no telemetry, no third-party script. The hosting provider sees a page request, described in the privacy notice. |

## Residual risks we accept, and say out loud

1. **The passphrase is the lock.** There is no recovery, no reset and no escrow; a forgotten passphrase
   means the data is gone. That is the correct trade for a tool with no server, and it must be on the
   setup screen, not only in the docs.
2. **No auto-lock.** An open tab on a shared machine stays open. A timeout that re-locks after a few idle
   minutes is the next change worth making here.
3. **Exports are plaintext.** CSV, FHIR and the `.sokeri.json` envelope leave the vault deliberately, so
   they can be read elsewhere. The export screen must say so before the download starts, and the file
   must never be written to a shared or synced folder by the app itself.
4. **Compromised device.** If the operating system is compromised, the vault is compromised. Nothing in
   a browser tab changes that.
5. **PBKDF2 is not memory-hard.** 310 000 iterations is a deliberate balance for phones at 3 a.m.; an
   attacker with a GPU cluster still has an advantage over a phone.

## What would falsify this document

Each item below is a test, and each one should exist in the repository rather than in a promise:

- A round trip: encrypt, decrypt, compare bytes.
- A wrong passphrase fails on the verifier and leaves the stored blob unchanged.
- Flipping one byte of ciphertext fails to decrypt (no silent acceptance).
- Two encryptions of the same plaintext produce different ciphertexts (fresh IV).
- An export file with a schema violation is rejected, and the vault is untouched.
- The vault record contains no plaintext field names from the entry model.

## Review

This page is reviewed when crypto.ts, db.ts or transfer.ts changes, and at least once a year. The
version it describes is the commit that last touched `src/lib/crypto.ts`; if that is not visible in
`git log`, this document is stale.

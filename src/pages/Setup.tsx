import { useEffect, useState, type FormEvent } from 'react';
import { Logo } from '../components/Logo';
import { Icon } from '../components/Icons';
import { Button, Field, Input } from '../components/ui';
import { passphraseStrength } from '../lib/crypto';
import * as db from '../lib/db';
import { passkeysSupported, unlockWithPasskey } from '../lib/passkey';
import { navigate } from '../lib/router';
import { useSession } from '../lib/store';
import type { PasskeyBinding } from '../lib/types';

export function Setup() {
  const { status, createVault, unlock, busy, error, clearError } = useSession();
  const creating = status === 'empty';
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [binding, setBinding] = useState<PasskeyBinding | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const strength = passphraseStrength(passphrase);

  useEffect(() => {
    let cancelled = false;
    db.readPasskey()
      .then((value) => {
        if (!cancelled) setBinding(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const unlockWithDevice = async () => {
    if (!binding) return;
    setPasskeyBusy(true);
    setLocalError(null);
    clearError();
    try {
      const recovered = await unlockWithPasskey(binding);
      await unlock(recovered);
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : 'Passkey unlock failed. Use the passphrase.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    clearError();
    setLocalError(null);
    if (creating) {
      if (passphrase.length < 8) {
        setLocalError('Choose a passphrase of at least 8 characters.');
        return;
      }
      if (passphrase !== confirm) {
        setLocalError('The two passphrases do not match.');
        return;
      }
    }
    try {
      if (creating) {
        await createVault(passphrase);
        navigate('/app');
      } else {
        await unlock(passphrase);
      }
      setPassphrase('');
      setConfirm('');
    } catch {
      // The provider surfaces a readable message.
    }
  };

  return (
    <div className="auth">
      <aside className="auth__aside">
        <div className="auth__aside-inner">
          <a href="#/" className="auth__brand" aria-label="SokeriCycle home">
            <Logo size={32} tone="ink" />
          </a>
          <div>
            <span className="eyebrow eyebrow--accent">Local-first by design</span>
            <h1>
              Your cycle data
              <br />
              never leaves
              <br />
              this browser.
            </h1>
            <p className="auth__lede">
              SokeriCycle is an encrypted workspace for mapping insulin needs across your menstrual cycle.
              There is no account, no server, and no sync.
            </p>
          </div>

          <ul className="auth__points">
            <li>
              <Icon name="fingerprint" size={17} />
              <div>
                <strong>AES-256-GCM vault</strong>
                <span>Every record is encrypted with a key derived from your passphrase.</span>
              </div>
            </li>
            <li>
              <Icon name="device" size={17} />
              <div>
                <strong>IndexedDB on this device</strong>
                <span>Reproductive health data stays out of cloud infrastructure entirely.</span>
              </div>
            </li>
            <li>
              <Icon name="shield" size={17} />
              <div>
                <strong>Unrecoverable by design</strong>
                <span>No reset link exists. Only your passphrase can open the vault.</span>
              </div>
            </li>
          </ul>

          <div className="vault-anatomy">
            <span>Passphrase</span>
            <i />
            <span>PBKDF2 · 310k</span>
            <i />
            <span>AES key</span>
            <i />
            <span>IndexedDB</span>
          </div>
        </div>
      </aside>

      <main className="auth__panel">
        <div className="auth__card">
          <div className="auth__card-head">
            <span className="badge badge--accent" >
              <Icon name="lock" size={13} />
              {creating ? 'New vault' : 'Vault locked'}
            </span>
            <h2>{creating ? 'Create your private vault' : 'Welcome back'}</h2>
            <p>
              {creating
                ? 'Choose one passphrase. It encrypts all cycle, CGM and insulin data on this device.'
                : 'Enter your passphrase to decrypt your cycle map for this session.'}
            </p>
          </div>

          <form onSubmit={submit} className="auth__form">
            <Field
              label="Passphrase"
              hint={
                creating
                  ? passphrase.length === 0
                    ? 'At least 8 characters. There is no recovery, so store it safely.'
                    : `${strength.label} · ${strength.hint}`
                  : 'Sessions lock automatically when you step away.'
              }
            >
              <div className="input-wrap">
                <Input
                  type={show ? 'text' : 'password'}
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                  placeholder={creating ? 'A phrase you will remember' : 'Your vault passphrase'}
                  autoComplete={creating ? 'new-password' : 'current-password'}
                  autoFocus
                  required
                />
                <button
                  type="button"
                  className="input-wrap__action"
                  onClick={() => setShow((value) => !value)}
                  aria-label={show ? 'Hide passphrase' : 'Show passphrase'}
                >
                  <Icon name={show ? 'eyeOff' : 'eye'} size={17} />
                </button>
              </div>
            </Field>

            {creating && (
              <>
                <div className="strength" aria-hidden="true">
                  {[1, 2, 3, 4].map((level) => (
                    <span key={level} className={strength.score >= level ? 'is-on' : ''} />
                  ))}
                </div>
                <Field label="Confirm passphrase" hint="There is no recovery. Store it in a password manager.">
                  <Input
                    type={show ? 'text' : 'password'}
                    value={confirm}
                    onChange={(event) => setConfirm(event.target.value)}
                    placeholder="Repeat the passphrase"
                    autoComplete="new-password"
                    required
                  />
                </Field>
              </>
            )}

            {(localError || error) && (
              <p className="form-error" role="alert">
                <Icon name="info" size={15} />
                {localError ?? error}
              </p>
            )}

            <Button type="submit" size="lg" block icon={creating ? 'fingerprint' : 'lock'} disabled={busy || passkeyBusy}>
              {busy ? 'Deriving key…' : creating ? 'Create encrypted vault' : 'Unlock vault'}
            </Button>

            {!creating && binding && passkeysSupported() && (
              <Button type="button" size="lg" variant="outline" block icon="fingerprint" disabled={busy || passkeyBusy} onClick={unlockWithDevice}>
                {passkeyBusy ? 'Waiting for device…' : 'Unlock with passkey'}
              </Button>
            )}

            {creating && (
              <p className="auth__fine">
                By creating a vault you agree to use SokeriCycle as an educational tool, not as a substitute
                for medical advice.
              </p>
            )}
          </form>

          <div className="auth__alt">
            <Icon name="info" size={15} />
            <span>
              {creating
                ? 'Already have a vault in this browser? Locking keeps it here.'
                : 'No vault in this browser? A new one can be created after you clear this space.'}
            </span>
          </div>
        </div>

        <a href="#/" className="auth__back">
          <Icon name="arrow" size={15} />
          Back to the overview
        </a>
      </main>
    </div>
  );
}

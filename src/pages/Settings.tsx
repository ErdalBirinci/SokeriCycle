import { useEffect, useState, type FormEvent } from 'react';
import { useSession } from '../lib/store';
import { formatDate } from '../lib/dates';
import { fmtGlucose, downloadText } from '../lib/format';
import { Badge, Button, Callout, Card, Field, Input, Modal, Select, Toggle } from '../components/ui';
import { Icon } from '../components/Icons';
import { getPermission, notificationsSupported, requestPermission } from '../lib/notifications';
import { unlockVault } from '../lib/crypto';
import * as db from '../lib/db';
import { CYCLE_CONTEXTS, contextInfo } from '../lib/context';
import { createTransferFile, mergeDatasets, openTransferFile, parseTransferEnvelope } from '../lib/transfer';
import { enrollPasskey, passkeysSupported } from '../lib/passkey';
import { installAvailable, isStandalone, promptInstall, subscribeInstall } from '../lib/pwa';
import type { CycleContext, PasskeyBinding, Profile, UiScale } from '../lib/types';

export function Settings() {
  const {
    data,
    update,
    meta,
    storageBytes,
    lock,
    changePassphrase,
    resetVault,
    exportBackup,
    importBackup,
    replaceData,
    busy,
    error,
    clearError,
  } = useSession();
  const profile = data.profile;
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [cycleMessage, setCycleMessage] = useState<string | null>(null);
  const [passOpen, setPassOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{ name: string; text: string; glucose: number; insulin: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [binding, setBinding] = useState<PasskeyBinding | null>(null);
  const [passkeyPass, setPasskeyPass] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [transferPass, setTransferPass] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferFile, setTransferFile] = useState<{
    name: string;
    text: string;
    exportedAt: string;
    counts: { glucose: number; insulin: number; cycles: number };
  } | null>(null);
  const [canInstall, setCanInstall] = useState(() => installAvailable());
  const permission = getPermission();
  const context = contextInfo(data.settings.cycleContext);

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

  useEffect(() => subscribeInstall(() => setCanInstall(installAvailable())), []);

  const [form, setForm] = useState({
    name: profile?.name ?? '',
    diagnosisYear: profile?.diagnosisYear?.toString() ?? '',
    basal: profile?.basalDailyUnits?.toString() ?? '22',
    ic: profile?.icRatio?.toString() ?? '10',
    isf: profile?.isf?.toString() ?? '50',
    low: profile?.targetLow?.toString() ?? '70',
    high: profile?.targetHigh?.toString() ?? '180',
  });

  const [cycleForm, setCycleForm] = useState({
    cycleLength: profile?.cycleLength?.toString() ?? '28',
    periodLength: profile?.periodLength?.toString() ?? '5',
    lutealLength: profile?.lutealLength?.toString() ?? '14',
  });

  const saveProfile = (event: FormEvent) => {
    event.preventDefault();
    if (!profile) return;
    const next: Profile = {
      ...profile,
      name: form.name.trim() || 'You',
      diagnosisYear: form.diagnosisYear ? Number(form.diagnosisYear) : null,
      basalDailyUnits: Math.max(0, Number(form.basal) || 0),
      icRatio: Math.max(1, Number(form.ic) || 10),
      isf: Math.max(1, Number(form.isf) || 50),
      targetLow: Math.min(Number(form.low) || 70, Number(form.high) || 180),
      targetHigh: Math.max(Number(form.low) || 70, Number(form.high) || 180),
      updatedAt: new Date().toISOString(),
    };
    update((draft) => {
      draft.profile = next;
      draft.settings.lastNotified = null;
    });
    setProfileMessage('Profile saved.');
    window.setTimeout(() => setProfileMessage(null), 3000);
  };

  const saveCycle = (event: FormEvent) => {
    event.preventDefault();
    if (!profile) return;
    const cycle = Math.min(45, Math.max(21, Number(cycleForm.cycleLength) || 28));
    const period = Math.min(10, Math.max(1, Number(cycleForm.periodLength) || 5));
    const luteal = Math.min(17, Math.max(9, Number(cycleForm.lutealLength) || 14));
    update((draft) => {
      if (draft.profile) {
        draft.profile = { ...draft.profile, cycleLength: cycle, periodLength: period, lutealLength: luteal };
      }
      draft.settings.lastNotified = null;
    });
    setCycleMessage('Cycle settings saved.');
    window.setTimeout(() => setCycleMessage(null), 3000);
  };

  const handleNotification = async (value: boolean) => {
    if (!value) {
      update((draft) => {
        draft.settings.notificationsEnabled = false;
      });
      return;
    }
    const state = await requestPermission();
    if (state === 'granted') {
      update((draft) => {
        draft.settings.notificationsEnabled = true;
      });
      setNotice('Reminders enabled for this browser.');
    } else {
      setNotice('The browser declined notification permission.');
    }
  };

  const handleEnrollPasskey = async () => {
    setPasskeyBusy(true);
    setNotice(null);
    try {
      if (!meta) throw new Error('The vault is not open.');
      await unlockVault(passkeyPass, meta);
      const created = await enrollPasskey(passkeyPass, 'This device');
      await db.writePasskey(created);
      setBinding(created);
      setPasskeyPass('');
      setNotice('Passkey enrolled. The unlock screen can now use your device biometrics or PIN.');
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'The passkey could not be enrolled.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRemovePasskey = async () => {
    await db.clearPasskey();
    setBinding(null);
    setNotice('Passkey removed. The passphrase is the only unlock method again.');
  };

  const handleInstall = async () => {
    const outcome = await promptInstall();
    setCanInstall(installAvailable());
    setNotice(
      outcome === 'accepted'
        ? 'SokeriCycle was installed on this device.'
        : outcome === 'dismissed'
          ? 'The install prompt was dismissed.'
          : 'Use the browser menu and choose “Install app”.',
    );
  };

  const handleTransferExport = async () => {
    setTransferBusy(true);
    setNotice(null);
    try {
      const text = await createTransferFile(data, transferPass);
      downloadText(`sokericycle-transfer-${new Date().toISOString().slice(0, 10)}.sokericycle`, text, 'application/json');
      setTransferPass('');
      setNotice('Encrypted transfer file downloaded. The transfer passphrase is required to open it.');
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'The transfer file could not be created.');
    } finally {
      setTransferBusy(false);
    }
  };

  const handleTransferPick = async (file: File) => {
    setNotice(null);
    try {
      const text = await file.text();
      const envelope = parseTransferEnvelope(text);
      setTransferFile({ name: file.name, text, exportedAt: envelope.exportedAt, counts: envelope.counts });
    } catch (cause) {
      setTransferFile(null);
      setNotice(cause instanceof Error ? cause.message : 'The transfer file could not be read.');
    }
  };

  const confirmTransfer = async () => {
    if (!transferFile) return;
    setTransferBusy(true);
    setNotice(null);
    try {
      const opened = await openTransferFile(transferFile.text, transferPass);
      const merged = mergeDatasets(data, opened.data);
      replaceData(merged);
      setTransferFile(null);
      setTransferPass('');
      setNotice(
        `Transfer decrypted and merged: ${opened.counts.glucose.toLocaleString('en-US')} glucose readings and ${
          opened.counts.insulin
        } doses were available, duplicates skipped.`,
      );
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'The transfer file could not be opened.');
    } finally {
      setTransferBusy(false);
    }
  };

  const handleExport = () => {
    downloadText(`sokericycle-backup-${new Date().toISOString().slice(0, 10)}.json`, exportBackup(), 'application/json');
    setNotice('Backup downloaded. It contains decrypted data — store it carefully.');
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { app?: string; data?: { glucose?: unknown[]; insulin?: unknown[] } };
      if (parsed.app !== 'SokeriCycle' || !parsed.data) {
        setNotice('That file is not a SokeriCycle backup.');
        return;
      }
      setPendingImport({
        name: file.name,
        text,
        glucose: Array.isArray(parsed.data.glucose) ? parsed.data.glucose.length : 0,
        insulin: Array.isArray(parsed.data.insulin) ? parsed.data.insulin.length : 0,
      });
    } catch {
      setNotice('The backup could not be read.');
    }
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    try {
      await importBackup(pendingImport.text);
      setPendingImport(null);
      setNotice('Backup restored into the encrypted vault.');
    } catch {
      setNotice('Import failed. The existing vault was left untouched.');
    }
  };

  const submitPassphrase = async (event: FormEvent) => {
    event.preventDefault();
    setPassError(null);
    if (newPass !== confirmPass) {
      setPassError('The new passphrases do not match.');
      return;
    }
    try {
      await changePassphrase(currentPass, newPass);
      setPassOpen(false);
      setCurrentPass('');
      setNewPass('');
      setConfirmPass('');
      setNotice('Passphrase changed. The vault was re-encrypted with a new key.');
    } catch {
      setPassError('The current passphrase is incorrect or the change failed.');
    }
  };

  const confirmDelete = async () => {
    if (deleteConfirm !== 'DELETE') return;
    await resetVault();
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="page-eyebrow">Preferences</span>
          <h1>Settings</h1>
          <p className="page-sub">Profile, analysis thresholds, security and local backups.</p>
        </div>
        <div className="page-actions">
          <Button variant="outline" size="sm" icon="lock" onClick={lock}>
            Lock now
          </Button>
        </div>
      </header>

      {notice && (
        <Callout tone="sage" title="Notice" icon="info">
          {notice}
        </Callout>
      )}
      {error && (
        <Callout tone="warn" title="Something needs attention" icon="info">
          {error} <button type="button" className="text-link" onClick={clearError}>Dismiss</button>
        </Callout>
      )}

      {!profile ? (
        <Card>
          <p className="chart-empty">Profile setup is incomplete.</p>
        </Card>
      ) : (
        <>
          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Section 01</span>
                <h2>Profile & therapy</h2>
              </div>
              <Icon name="fingerprint" size={20} />
            </div>
            <form onSubmit={saveProfile} className="settings-form">
              <div className="form-grid form-grid--three">
                <Field label="Name or initials">
                  <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
                </Field>
                <Field label="Diagnosis year">
                  <Input
                    type="number"
                    min="1940"
                    max={new Date().getFullYear()}
                    value={form.diagnosisYear}
                    onChange={(event) => setForm({ ...form, diagnosisYear: event.target.value })}
                  />
                </Field>
                <Field label="Daily basal" suffix="U">
                  <Input
                    type="number"
                    min="0"
                    step="0.05"
                    value={form.basal}
                    onChange={(event) => setForm({ ...form, basal: event.target.value })}
                  />
                </Field>
                <Field label="Carb ratio" suffix="g/U">
                  <Input
                    type="number"
                    min="1"
                    step="0.5"
                    value={form.ic}
                    onChange={(event) => setForm({ ...form, ic: event.target.value })}
                  />
                </Field>
                <Field label="Sensitivity" suffix="mg/dL per U">
                  <Input
                    type="number"
                    min="1"
                    value={form.isf}
                    onChange={(event) => setForm({ ...form, isf: event.target.value })}
                  />
                </Field>
                <Field label="Target range" suffix={data.settings.unit}>
                  <div className="range-inputs">
                    <Input
                      type="number"
                      value={form.low}
                      onChange={(event) => setForm({ ...form, low: event.target.value })}
                      aria-label="Target low"
                    />
                    <span>–</span>
                    <Input
                      type="number"
                      value={form.high}
                      onChange={(event) => setForm({ ...form, high: event.target.value })}
                      aria-label="Target high"
                    />
                  </div>
                </Field>
              </div>
              <div className="button-row">
                <Button type="submit" icon="check">
                  Save profile
                </Button>
                {profileMessage && <span className="inline-message">{profileMessage}</span>}
              </div>
            </form>
          </Card>

          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Section 02</span>
                <h2>Cycle defaults</h2>
              </div>
              <Icon name="calendar" size={20} />
            </div>
            <form onSubmit={saveCycle} className="settings-form">
              <div className="form-grid form-grid--three">
                <Field label="Average cycle" suffix="days" hint="21–45">
                  <Input
                    type="number"
                    min="21"
                    max="45"
                    value={cycleForm.cycleLength}
                    onChange={(event) => setCycleForm({ ...cycleForm, cycleLength: event.target.value })}
                  />
                </Field>
                <Field label="Bleeding length" suffix="days">
                  <Input
                    type="number"
                    min="1"
                    max="10"
                    value={cycleForm.periodLength}
                    onChange={(event) => setCycleForm({ ...cycleForm, periodLength: event.target.value })}
                  />
                </Field>
                <Field label="Luteal phase" suffix="days" hint="Used to place ovulation">
                  <Input
                    type="number"
                    min="9"
                    max="17"
                    value={cycleForm.lutealLength}
                    onChange={(event) => setCycleForm({ ...cycleForm, lutealLength: event.target.value })}
                  />
                </Field>
                <Field label="Cycle context" hint={context.note}>
                  <Select
                    value={data.settings.cycleContext}
                    onChange={(event) => {
                      const value = event.target.value as CycleContext;
                      update((draft) => {
                        draft.settings.cycleContext = value;
                        draft.settings.lastNotified = null;
                      });
                    }}
                  >
                    {CYCLE_CONTEXTS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="button-row">
                <Button type="submit" icon="check">
                  Save cycle settings
                </Button>
                {cycleMessage && <span className="inline-message">{cycleMessage}</span>}
              </div>
            </form>
          </Card>

          <div className="grid grid-2">
            <Card>
              <div className="card-head">
                <div>
                  <span className="card-kicker">Section 03</span>
                  <h2>Display & analysis</h2>
                </div>
                <Icon name="target" size={20} />
              </div>
              <div className="settings-list">
                <Field label="Glucose unit">
                  <Select
                    value={data.settings.unit}
                    onChange={(event) => {
                      const unit = event.target.value as 'mg/dL' | 'mmol/L';
                      update((draft) => {
                        draft.settings.unit = unit;
                      });
                    }}
                  >
                    <option value="mg/dL">mg/dL</option>
                    <option value="mmol/L">mmol/L</option>
                  </Select>
                </Field>
                <Field
                  label="Resistance threshold"
                  suffix="% above baseline"
                  hint="A higher threshold finds fewer, stronger windows."
                >
                  <Input
                    type="range"
                    min="5"
                    max="35"
                    step="1"
                    value={data.settings.resistanceThreshold}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      update((draft) => {
                        draft.settings.resistanceThreshold = value;
                      });
                    }}
                  />
                  <span className="range-value">+{data.settings.resistanceThreshold}%</span>
                </Field>
                <Field label="Reminder lead time" hint="How early a notification can arrive.">
                  <Select
                    value={data.settings.leadDays}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      update((draft) => {
                        draft.settings.leadDays = value;
                      });
                    }}
                  >
                    {[1, 2, 3, 5, 7, 10, 14].map((value) => (
                      <option key={value} value={value}>
                        {value} day{value === 1 ? '' : 's'} ahead
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Text size" hint="Scales the whole workspace, not just the browser zoom.">
                  <Select
                    value={data.settings.uiScale}
                    onChange={(event) => {
                      const value = event.target.value as UiScale;
                      update((draft) => {
                        draft.settings.uiScale = value;
                      });
                    }}
                  >
                    <option value="comfortable">Comfortable (default)</option>
                    <option value="large">Large</option>
                    <option value="x-large">Extra large</option>
                  </Select>
                </Field>
                <Field label="Auto-lock" hint="Locks the vault after this much inactivity.">
                  <Select
                    value={data.settings.autoLockMinutes}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      update((draft) => {
                        draft.settings.autoLockMinutes = value;
                      });
                    }}
                  >
                    {[5, 15, 30, 60, 0].map((value) => (
                      <option key={value} value={value}>
                        {value === 0 ? 'Never (not recommended)' : `${value} minutes`}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Toggle
                  checked={data.settings.notificationsEnabled}
                  onChange={handleNotification}
                  label="Resistance reminders"
                  description={
                    notificationsSupported()
                      ? `Browser permission: ${permission}. Reminders are generated locally.`
                      : 'This browser does not support notifications.'
                  }
                  disabled={!notificationsSupported()}
                />
              </div>
            </Card>

            <Card>
              <div className="card-head">
                <div>
                  <span className="card-kicker">Section 04</span>
                  <h2>Security</h2>
                </div>
                <Icon name="shield" size={20} />
              </div>
              <div className="security-list">
                <div className="security-row">
                  <span>Encryption</span>
                  <strong>AES-256-GCM</strong>
                </div>
                <div className="security-row">
                  <span>Key derivation</span>
                  <strong>{meta?.iterations.toLocaleString('en-US') ?? '310,000'} × PBKDF2-SHA256</strong>
                </div>
                <div className="security-row">
                  <span>Vault created</span>
                  <strong>{meta ? formatDate(meta.createdAt.slice(0, 10), 'medium') : '—'}</strong>
                </div>
                <div className="security-row">
                  <span>Local storage used</span>
                  <strong>{storageBytes != null ? `${(storageBytes / 1024 / 1024).toFixed(2)} MB` : '—'}</strong>
                </div>
                <div className="button-row">
                  <Button variant="outline" icon="fingerprint" onClick={() => setPassOpen(true)}>
                    Change passphrase
                  </Button>
                </div>
                <div className="passkey-block">
                  <div className="security-row">
                    <span>Passkey quick unlock</span>
                    <strong>{binding ? 'Enrolled' : 'Not set up'}</strong>
                  </div>
                  {!passkeysSupported() ? (
                    <p className="card-note">This browser does not expose passkeys.</p>
                  ) : binding ? (
                    <>
                      <p className="card-note">
                        Enrolled {formatDate(binding.createdAt.slice(0, 10), 'medium')}. The passphrase is sealed with
                        the device passkey; anyone who can pass the device check can open the vault.
                      </p>
                      <Button variant="ghost" size="sm" onClick={handleRemovePasskey}>
                        Remove passkey
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="card-note">
                        Experimental. The current passphrase is sealed with a device passkey (WebAuthn PRF) so the
                        unlock screen can offer Face ID, Touch ID or Windows Hello. The vault key itself is unchanged.
                      </p>
                      <Field label="Current passphrase" hint="Verified before enrolling.">
                        <Input
                          type="password"
                          value={passkeyPass}
                          onChange={(event) => setPasskeyPass(event.target.value)}
                          autoComplete="current-password"
                        />
                      </Field>
                      <Button
                        variant="outline"
                        size="sm"
                        icon="fingerprint"
                        disabled={passkeyBusy || passkeyPass.length < 8}
                        onClick={handleEnrollPasskey}
                      >
                        {passkeyBusy ? 'Waiting for device…' : 'Enroll passkey'}
                      </Button>
                    </>
                  )}
                </div>
                <Callout tone="warn" title="No recovery path" icon="lock">
                  The passphrase is never stored in plaintext. Without it — or an enrolled passkey — the encrypted
                  records cannot be recovered.
                </Callout>
              </div>
            </Card>
          </div>

          <Card>
            <div className="card-head">
              <div>
                <span className="card-kicker">Section 05</span>
                <h2>Backup & transfer</h2>
              </div>
              <Icon name="download" size={20} />
            </div>
            <div className="backup-grid">
              <div>
                <h3>Export a decrypted backup</h3>
                <p className="card-note">
                  Creates a plain JSON file containing your profile, cycles, glucose and insulin history. Useful
                  for moving to another browser or keeping an offline archive.
                </p>
                <Button variant="outline" icon="download" onClick={handleExport}>
                  Download backup
                </Button>
              </div>
              <div>
                <h3>Restore a backup</h3>
                <p className="card-note">
                  Replaces the current vault contents after you confirm. Existing records are overwritten, not
                  merged.
                </p>
                <label className="file-button">
                  <Icon name="import" size={16} />
                  <span>Choose JSON backup</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void handleImportFile(file);
                      event.target.value = '';
                    }}
                    hidden
                  />
                </label>
              </div>
            </div>
            {pendingImport && (
              <div className="import-confirm">
                <div>
                  <strong>{pendingImport.name}</strong>
                  <p>
                    {pendingImport.glucose.toLocaleString('en-US')} glucose readings · {pendingImport.insulin}{' '}
                    insulin doses. This will replace the current vault contents.
                  </p>
                </div>
                <div className="button-row">
                  <Button size="sm" onClick={confirmImport} disabled={busy}>
                    Replace vault data
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPendingImport(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <Card className="transfer-card">
            <div className="card-head">
              <div>
                <span className="card-kicker">Section 06</span>
                <h2>Encrypted device transfer</h2>
              </div>
              <Icon name="device" size={20} />
            </div>
            <p className="card-note">
              A <code>.sokericycle</code> file keeps the same privacy as the vault in transit: AES-256-GCM under a
              key derived from a separate transfer passphrase. Use it to move to a new browser or phone without
              creating a plaintext file.
            </p>
            <div className="backup-grid">
              <div>
                <h3>Create a transfer file</h3>
                <Field label="Transfer passphrase" hint="At least 8 characters. Share it separately from the file.">
                  <Input
                    type="password"
                    value={transferPass}
                    onChange={(event) => setTransferPass(event.target.value)}
                    autoComplete="new-password"
                  />
                </Field>
                <Button
                  variant="outline"
                  icon="download"
                  disabled={transferBusy || transferPass.length < 8 || data.glucose.length === 0}
                  onClick={handleTransferExport}
                >
                  {transferBusy ? 'Sealing…' : 'Download transfer file'}
                </Button>
              </div>
              <div>
                <h3>Open a transfer file</h3>
                <label className="file-button">
                  <Icon name="import" size={16} />
                  <span>Choose .sokericycle file</span>
                  <input
                    type="file"
                    accept=".sokericycle,application/json,.json"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void handleTransferPick(file);
                      event.target.value = '';
                    }}
                    hidden
                  />
                </label>
                {transferFile && (
                  <div className="transfer-pending">
                    <p>
                      <strong>{transferFile.name}</strong> · exported{' '}
                      {formatDate(transferFile.exportedAt.slice(0, 10), 'medium')} ·{' '}
                      {transferFile.counts.glucose.toLocaleString('en-US')} readings, {transferFile.counts.insulin}{' '}
                      doses, {transferFile.counts.cycles} cycles.
                    </p>
                    <Field label="Transfer passphrase">
                      <Input
                        type="password"
                        value={transferPass}
                        onChange={(event) => setTransferPass(event.target.value)}
                      />
                    </Field>
                    <div className="button-row">
                      <Button size="sm" onClick={confirmTransfer} disabled={transferBusy || transferPass.length < 8}>
                        Decrypt and merge
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setTransferFile(null)}>
                        Cancel
                      </Button>
                    </div>
                    <p className="card-note">Existing records win on duplicate timestamps; nothing is overwritten.</p>
                  </div>
                )}
              </div>
            </div>
          </Card>

          <Card className="danger-zone">
            <div>
              <span className="card-kicker">Danger zone</span>
              <h2 className="card-title">Delete the local vault</h2>
              <p className="card-note">
                Removes the encryption verifier and every encrypted record from this browser, including demo
                data. This cannot be undone.
              </p>
              <div className="button-row">
                {data.settings.demoData && (
                  <Button
                    variant="ghost"
                    icon="spark"
                    onClick={() => {
                      update((draft) => {
                        draft.glucose = draft.glucose.filter((reading) => reading.source !== 'demo');
                        draft.insulin = draft.insulin.filter((dose) => dose.source !== 'demo');
                        draft.cycles = draft.cycles.filter((cycle) => cycle.source !== 'demo');
                        draft.settings.demoData = false;
                      });
                      setNotice('Demo records removed.');
                    }}
                  >
                    Remove demo data
                  </Button>
                )}
                <Button variant="danger" icon="trash" onClick={() => setDeleteOpen(true)}>
                  Delete vault
                </Button>
              </div>
            </div>
            <Badge tone="warn">Irreversible</Badge>
          </Card>
        </>
      )}

      <Card className="about-card">
        <div>
          <span className="card-kicker">About</span>
          <h2 className="card-title">SokeriCycle 1.1</h2>
          <p className="card-note">
            Local-first cycle-phase analysis for type 1 diabetes. No accounts, no servers, no telemetry.
            Source code is available on GitHub.
          </p>
          <div className="button-row">
            {!isStandalone() && (
              <Button variant="soft" size="sm" icon="download" onClick={handleInstall} disabled={!canInstall}>
                {canInstall ? 'Install on this device' : 'Install via browser menu'}
              </Button>
            )}
            {isStandalone() && <Badge tone="sage" icon="check">Installed app</Badge>}
          </div>
        </div>
        <div className="about-meta">
          <span>Target range {profile ? `${fmtGlucose(profile.targetLow, data.settings.unit)}–${fmtGlucose(profile.targetHigh, data.settings.unit)} ${data.settings.unit}` : '—'}</span>
          <a href="https://github.com/ErdalBirinci/SokeriCycle" target="_blank" rel="noreferrer" className="text-link">
            Repository <Icon name="arrow" size={14} />
          </a>
        </div>
      </Card>

      <Modal
        open={passOpen}
        onClose={() => setPassOpen(false)}
        title="Change vault passphrase"
        footer={
          <div className="button-row">
            <Button variant="ghost" onClick={() => setPassOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitPassphrase} disabled={busy}>
              Re-encrypt vault
            </Button>
          </div>
        }
      >
        <form className="modal-form" onSubmit={submitPassphrase}>
          <Field label="Current passphrase">
            <Input
              type="password"
              value={currentPass}
              onChange={(event) => setCurrentPass(event.target.value)}
              autoComplete="current-password"
              required
            />
          </Field>
          <Field label="New passphrase" hint="At least 8 characters. There is no recovery.">
            <Input
              type="password"
              value={newPass}
              onChange={(event) => setNewPass(event.target.value)}
              autoComplete="new-password"
              required
            />
          </Field>
          <Field label="Confirm new passphrase">
            <Input
              type="password"
              value={confirmPass}
              onChange={(event) => setConfirmPass(event.target.value)}
              autoComplete="new-password"
              required
            />
          </Field>
          {passError && <p className="form-error"><Icon name="info" size={15} />{passError}</p>}
        </form>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete the local vault?"
        footer={
          <div className="button-row">
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Keep my data
            </Button>
            <Button variant="danger" onClick={confirmDelete} disabled={deleteConfirm !== 'DELETE' || busy}>
              Delete permanently
            </Button>
          </div>
        }
      >
        <p className="modal-copy">
          This erases the encrypted profile, cycles, CGM readings and insulin history from this browser. Export
          a backup first if you may need it.
        </p>
        <Field label="Type DELETE to confirm">
          <Input value={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.value)} placeholder="DELETE" />
        </Field>
      </Modal>
    </div>
  );
}

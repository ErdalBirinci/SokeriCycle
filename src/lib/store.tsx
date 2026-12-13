import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createVault, unlockVault, seal, open as openSealed, PassphraseError } from './crypto';
import * as db from './db';
import {
  emptyDataset,
  type CycleEntry,
  type DataSet,
  type GlucoseReading,
  type InsulinDose,
  type Profile,
  type Settings,
  type VaultMeta,
} from './types';
import { isoWeekKey } from './dates';
import { computeCorrelation } from './engine';
import { buildForecast } from './forecast';
import { buildReminder, showLocalNotification } from './notifications';
import { generateDemoData } from './demo';

export type SessionStatus = 'booting' | 'empty' | 'locked' | 'unlocked';

interface SessionValue {
  status: SessionStatus;
  data: DataSet;
  meta: VaultMeta | null;
  busy: boolean;
  error: string | null;
  storageBytes: number | null;
  clearError: () => void;
  createVault: (passphrase: string) => Promise<void>;
  unlock: (passphrase: string) => Promise<void>;
  lock: () => void;
  update: (mutator: (draft: DataSet) => void) => void;
  replaceData: (next: DataSet) => void;
  changePassphrase: (current: string, next: string) => Promise<void>;
  resetVault: () => Promise<void>;
  exportBackup: () => string;
  importBackup: (text: string) => Promise<void>;
  refreshStorage: () => Promise<void>;
  /** True while an in-memory demo is open; nothing is written to a vault. */
  demoMode: boolean;
  startDemo: () => void;
  endDemo: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

const SETTINGS_DEFAULT = emptyDataset().settings;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('booting');
  const [data, setData] = useState<DataSet>(() => emptyDataset());
  const [meta, setMeta] = useState<VaultMeta | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [storageBytes, setStorageBytes] = useState<number | null>(null);
  const [demoMode, setDemoMode] = useState(false);

  const keyRef = useRef<CryptoKey | null>(null);
  const dataRef = useRef<DataSet>(data);
  const weeksRef = useRef<Set<string>>(new Set());
  const saveTimer = useRef<number | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const refreshStorage = useCallback(async () => {
    setStorageBytes(await db.estimateBytes());
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = await db.readMeta();
        if (cancelled) return;
        setMeta(stored);
        setStatus(stored ? 'locked' : 'empty');
        await refreshStorage();
      } catch {
        if (!cancelled) {
          setStatus('empty');
          setError('This browser blocked local storage. Private browsing can cause this.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshStorage]);

  const decryptAll = useCallback(async (key: CryptoKey): Promise<DataSet> => {
    const records = await db.allRecords();
    const next = emptyDataset();
    const weeks = new Set<string>();
    let loadedSettings: Partial<Settings> = {};

    for (const record of records) {
      if (record.id.startsWith('g:')) {
        const list = await openSealed<GlucoseReading[]>(key, record);
        if (Array.isArray(list)) next.glucose.push(...list);
        weeks.add(record.id.slice(2));
      } else if (record.id === 'profile') {
        next.profile = await openSealed<Profile | null>(key, record);
      } else if (record.id === 'cycles') {
        next.cycles = (await openSealed<CycleEntry[]>(key, record)) ?? [];
      } else if (record.id === 'insulin') {
        next.insulin = (await openSealed<InsulinDose[]>(key, record)) ?? [];
      } else if (record.id === 'settings') {
        loadedSettings = (await openSealed<Partial<Settings>>(key, record)) ?? {};
      }
    }

    next.settings = { ...SETTINGS_DEFAULT, ...loadedSettings };
    next.glucose.sort((a, b) => a.t - b.t);
    next.insulin.sort((a, b) => a.t - b.t);
    weeksRef.current = weeks;
    return next;
  }, []);

  const persist = useCallback(async (key: CryptoKey, next: DataSet): Promise<void> => {
    const records = [
      { id: 'profile', ...(await seal(key, next.profile)) },
      { id: 'cycles', ...(await seal(key, next.cycles)) },
      { id: 'insulin', ...(await seal(key, next.insulin)) },
      { id: 'settings', ...(await seal(key, next.settings)) },
    ];

    const weeks = new Map<string, GlucoseReading[]>();
    for (const reading of next.glucose) {
      const week = isoWeekKey(reading.t);
      const list = weeks.get(week) ?? [];
      list.push(reading);
      weeks.set(week, list);
    }
    for (const [week, list] of weeks) {
      records.push({ id: `g:${week}`, ...(await seal(key, list)) });
    }

    const stale = [...weeksRef.current].filter((week) => !weeks.has(week)).map((week) => `g:${week}`);
    await db.putRecords(records);
    if (stale.length > 0) await db.deleteRecords(stale);
    weeksRef.current = new Set(weeks.keys());
    await refreshStorage();
  }, [refreshStorage]);

  const enqueuePersist = useCallback(
    (key: CryptoKey, next: DataSet) => {
      queueRef.current = queueRef.current
        .then(() => persist(key, next))
        .catch((cause: unknown) => {
          const message =
            cause instanceof DOMException && cause.name === 'QuotaExceededError'
              ? 'Local storage is full. Remove some CGM history and try again.'
              : 'Changes could not be saved to the encrypted vault.';
          setError(message);
        });
      return queueRef.current;
    },
    [persist],
  );

  const scheduleSave = useCallback(
    (next: DataSet) => {
      const key = keyRef.current;
      if (!key) return;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void enqueuePersist(key, next);
      }, 350);
    },
    [enqueuePersist],
  );

  const update = useCallback(
    (mutator: (draft: DataSet) => void) => {
      const draft = structuredClone(dataRef.current);
      mutator(draft);
      dataRef.current = draft;
      setData(draft);
      scheduleSave(draft);
    },
    [scheduleSave],
  );

  const replaceData = useCallback(
    (next: DataSet) => {
      dataRef.current = next;
      setData(next);
      scheduleSave(next);
    },
    [scheduleSave],
  );

  const create = useCallback(
    async (passphrase: string) => {
      setBusy(true);
      setError(null);
      try {
        if (passphrase.length < 8) throw new Error('Use a passphrase of at least 8 characters.');
        const vault = await createVault(passphrase);
        await db.writeMeta(vault.meta);
        keyRef.current = vault.key;
        const initial = emptyDataset();
        weeksRef.current = new Set();
        dataRef.current = initial;
        setData(initial);
        setMeta(vault.meta);
        setStatus('unlocked');
        setDemoMode(false);
        await db.clearRecords();
        await enqueuePersist(vault.key, initial);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'The vault could not be created.');
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [enqueuePersist],
  );

  const unlock = useCallback(
    async (passphrase: string) => {
      setBusy(true);
      setError(null);
      try {
        const stored = meta ?? (await db.readMeta());
        if (!stored) throw new Error('No vault exists in this browser yet.');
        const key = await unlockVault(passphrase, stored);
        const next = await decryptAll(key);
        keyRef.current = key;
        dataRef.current = next;
        setData(next);
        setMeta(stored);
        setStatus('unlocked');
        setDemoMode(false);
        await refreshStorage();
      } catch (cause) {
        if (cause instanceof PassphraseError) setError('That passphrase does not open this vault.');
        else if (cause instanceof DOMException) setError('The vault could not be decrypted in this browser.');
        else setError(cause instanceof Error ? cause.message : 'Unlock failed.');
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [decryptAll, meta, refreshStorage],
  );

  const lock = useCallback(() => {
    keyRef.current = null;
    weeksRef.current = new Set();
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const cleared = emptyDataset();
    dataRef.current = cleared;
    setData(cleared);
    setStatus('locked');
    setDemoMode(false);
    setError(null);
  }, []);

  const changePassphrase = useCallback(
    async (current: string, next: string) => {
      if (!meta) throw new Error('No vault is open.');
      setBusy(true);
      setError(null);
      try {
        if (next.length < 8) throw new Error('Use a new passphrase of at least 8 characters.');
        await unlockVault(current, meta);
        const fresh = await createVault(next);
        await db.writeMeta(fresh.meta);
        keyRef.current = fresh.key;
        await db.clearRecords();
        weeksRef.current = new Set();
        await persist(fresh.key, dataRef.current);
        setMeta(fresh.meta);
      } catch (cause) {
        if (cause instanceof PassphraseError) setError('The current passphrase is incorrect.');
        else setError(cause instanceof Error ? cause.message : 'The passphrase could not be changed.');
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [meta, persist],
  );

  const resetVault = useCallback(async () => {
    setBusy(true);
    try {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      keyRef.current = null;
      weeksRef.current = new Set();
      await db.destroyVault();
      const cleared = emptyDataset();
      dataRef.current = cleared;
      setData(cleared);
      setMeta(null);
      setStatus('empty');
      setDemoMode(false);
      setStorageBytes(0);
    } finally {
      setBusy(false);
    }
  }, []);

  const startDemo = useCallback(() => {
    const demo = generateDemoData();
    const next: DataSet = {
      profile: demo.profile,
      cycles: demo.cycles,
      glucose: [...demo.glucose].sort((a, b) => a.t - b.t),
      insulin: [...demo.insulin].sort((a, b) => a.t - b.t),
      settings: {
        ...SETTINGS_DEFAULT,
        onboarded: true,
        demoData: true,
        notificationsEnabled: false,
        autoLockMinutes: 0,
      },
    };
    keyRef.current = null;
    weeksRef.current = new Set();
    dataRef.current = next;
    setData(next);
    setStatus('unlocked');
    setDemoMode(true);
    setError(null);
  }, []);

  const endDemo = useCallback(() => {
    const cleared = emptyDataset();
    keyRef.current = null;
    weeksRef.current = new Set();
    dataRef.current = cleared;
    setData(cleared);
    setDemoMode(false);
    setStatus(meta ? 'locked' : 'empty');
    setError(null);
  }, [meta]);

  const exportBackup = useCallback(() => {
    return JSON.stringify(
      {
        app: 'SokeriCycle',
        version: 1,
        exportedAt: new Date().toISOString(),
        note: 'Decrypted backup. Store it somewhere safe and delete it when no longer needed.',
        data: dataRef.current,
      },
      null,
      2,
    );
  }, []);

  const importBackup = useCallback(
    async (text: string) => {
      setBusy(true);
      setError(null);
      try {
        const parsed = JSON.parse(text) as { app?: string; data?: Partial<DataSet> };
        if (parsed.app !== 'SokeriCycle' || !parsed.data) throw new Error('This is not a SokeriCycle backup file.');
        const incoming = parsed.data;
        if (!incoming.profile) throw new Error('The backup does not contain a profile.');
        if (!Array.isArray(incoming.glucose) || !Array.isArray(incoming.insulin) || !Array.isArray(incoming.cycles)) {
          throw new Error('The backup is missing data arrays.');
        }
        const next: DataSet = {
          profile: incoming.profile,
          cycles: incoming.cycles,
          glucose: [...incoming.glucose].sort((a, b) => a.t - b.t),
          insulin: [...incoming.insulin].sort((a, b) => a.t - b.t),
          settings: { ...SETTINGS_DEFAULT, ...incoming.settings, notificationsEnabled: false },
        };
        dataRef.current = next;
        setData(next);
        const key = keyRef.current;
        if (key) {
          await db.clearRecords();
          weeksRef.current = new Set();
          await persist(key, next);
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'The backup could not be imported.');
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [persist],
  );

  // Automatic lock after inactivity.
  useEffect(() => {
    if (status !== 'unlocked') return;
    const minutes = data.settings.autoLockMinutes;
    if (minutes <= 0) return;
    let last = Date.now();
    const bump = () => {
      last = Date.now();
    };
    window.addEventListener('pointerdown', bump);
    window.addEventListener('keydown', bump);
    window.addEventListener('touchstart', bump);
    const timer = window.setInterval(() => {
      if (Date.now() - last > minutes * 60_000) lock();
    }, 15_000);
    return () => {
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
      window.removeEventListener('touchstart', bump);
      window.clearInterval(timer);
    };
  }, [status, data.settings.autoLockMinutes, lock]);

  // Local reminder for an approaching or active resistance window.
  useEffect(() => {
    if (status !== 'unlocked' || !data.settings.notificationsEnabled || !data.profile) return;
    const run = () => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      if (data.glucose.length === 0) return;
      const map = computeCorrelation(data);
      const forecast = buildForecast(map, data.profile, data.settings.leadDays, new Date(), data.settings.cycleContext);
      const reminder = buildReminder(forecast, data.settings.leadDays);
      if (!reminder) return;
      if (data.settings.lastNotified === reminder.key) return;
      showLocalNotification(reminder.title, reminder.body, reminder.key);
      update((draft) => {
        draft.settings.lastNotified = reminder.key;
      });
    };
    run();
    const timer = window.setInterval(run, 30 * 60_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, data.settings.notificationsEnabled, data.settings.leadDays, data.settings.lastNotified, data.profile, data.glucose, update]);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      data,
      meta,
      busy,
      error,
      storageBytes,
      clearError: () => setError(null),
      createVault: create,
      unlock,
      lock,
      update,
      replaceData,
      changePassphrase,
      resetVault,
      exportBackup,
      importBackup,
      refreshStorage,
      demoMode,
      startDemo,
      endDemo,
    }),
    [
      status,
      data,
      meta,
      busy,
      error,
      storageBytes,
      create,
      unlock,
      lock,
      update,
      replaceData,
      changePassphrase,
      resetVault,
      exportBackup,
      importBackup,
      refreshStorage,
      demoMode,
      startDemo,
      endDemo,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used inside SessionProvider');
  return context;
}

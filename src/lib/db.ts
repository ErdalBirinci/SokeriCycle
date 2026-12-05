import type { CipherRecord, PasskeyBinding, VaultMeta } from './types';

const DB_NAME = 'sokericycle';
const DB_VERSION = 1;
const RECORDS = 'records';
const META = 'meta';
const META_KEY = 'vault';
const PASSKEY_KEY = 'passkey';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDS)) db.createObjectStore(RECORDS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened.'));
  });
  return dbPromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

export async function readMeta(): Promise<VaultMeta | null> {
  const db = await openDb();
  const tx = db.transaction(META, 'readonly');
  const value = await requestResult(tx.objectStore(META).get(META_KEY));
  return (value as VaultMeta | undefined) ?? null;
}

export async function writeMeta(meta: VaultMeta): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  tx.objectStore(META).put(meta, META_KEY);
  await txDone(tx);
}

export async function readPasskey(): Promise<PasskeyBinding | null> {
  const db = await openDb();
  const tx = db.transaction(META, 'readonly');
  const value = await requestResult(tx.objectStore(META).get(PASSKEY_KEY));
  return (value as PasskeyBinding | undefined) ?? null;
}

export async function writePasskey(binding: PasskeyBinding): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  tx.objectStore(META).put(binding, PASSKEY_KEY);
  await txDone(tx);
}

export async function clearPasskey(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  tx.objectStore(META).delete(PASSKEY_KEY);
  await txDone(tx);
}

export async function getRecord(id: string): Promise<CipherRecord | null> {
  const db = await openDb();
  const tx = db.transaction(RECORDS, 'readonly');
  const value = await requestResult(tx.objectStore(RECORDS).get(id));
  return (value as CipherRecord | undefined) ?? null;
}

export async function allRecords(): Promise<CipherRecord[]> {
  const db = await openDb();
  const tx = db.transaction(RECORDS, 'readonly');
  return (await requestResult(tx.objectStore(RECORDS).getAll())) as CipherRecord[];
}

export async function putRecords(records: CipherRecord[]): Promise<void> {
  if (records.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(RECORDS, 'readwrite');
  const store = tx.objectStore(RECORDS);
  for (const record of records) store.put(record);
  await txDone(tx);
}

export async function deleteRecords(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  const tx = db.transaction(RECORDS, 'readwrite');
  const store = tx.objectStore(RECORDS);
  for (const id of ids) store.delete(id);
  await txDone(tx);
}

export async function clearRecords(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(RECORDS, 'readwrite');
  tx.objectStore(RECORDS).clear();
  await txDone(tx);
}

/** Removes the vault verifier as well as every encrypted record. */
export async function destroyVault(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([RECORDS, META], 'readwrite');
  tx.objectStore(RECORDS).clear();
  tx.objectStore(META).clear();
  await txDone(tx);
}

export async function hasVault(): Promise<boolean> {
  return (await readMeta()) !== null;
}

export async function estimateBytes(): Promise<number | null> {
  if (!('estimate' in navigator.storage) || typeof navigator.storage.estimate !== 'function') return null;
  try {
    const { usage } = await navigator.storage.estimate();
    return typeof usage === 'number' ? usage : null;
  } catch {
    return null;
  }
}

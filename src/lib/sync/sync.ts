/**
 * OneDrive sync, as in Household Finance: one encrypted file on your OneDrive is the shared copy,
 * every device keeps a full local copy, and writes are conditional so two devices can never
 * overwrite each other.
 *
 *   OneDrive/Portfolio Manager/Data/portfolio.json   the portfolio, AES-256-GCM encrypted
 *   OneDrive/Portfolio Manager/Data/keyring.json     the data key, wrapped by passphrase and recovery code
 *   OneDrive/Portfolio Manager/Backups/portfolio-YYYY-MM-DD.json   one encrypted backup a day
 *
 * A sync: download the file and its ETag → merge it three-way with this device's copy, using the
 * copy from the last sync as the common base (merge.ts) → save the result here → upload it with
 * If-Match on the ETag just read. If another device saved in between, OneDrive answers 412 and the
 * whole step repeats on the newer file.
 */
import { db, getKV, setKV, snapshot, replaceAll, localEditSeq, withoutEditTracking } from '../db';
import { decryptJson, encryptJson, createKeyring, unlock, changePassphrase, type Envelope, type Keyring } from './crypto';
import { AuthRequired, PreconditionFailed, createPortfolioFolder, download, upload, knownAccount, findPortfolioIn, type Location } from './graph';
import { merge3, type SyncData } from './merge';
import { today } from '../util';

export const SNAPSHOT_PATH = 'Data/portfolio.json';
export const KEYRING_PATH = 'Data/keyring.json';

export interface SyncState {
  location?: Location;
  etag?: string;
  lastSyncAt?: string;
  lastBackupDay?: string;
  remoteUpdatedAt?: string;
  remoteUpdatedBy?: string;
  lastConflicts?: string[];
  lastError?: string;
}
export type Phase = 'not-set-up' | 'signed-out' | 'locked' | 'idle' | 'syncing' | 'error' | 'offline';

// ---------- status for the UI ----------
const listeners = new Set<() => void>();
export const status = { phase: 'not-set-up' as Phase, message: '', state: {} as SyncState, version: 0 };
function emit(p: Partial<typeof status>) {
  Object.assign(status, p, { version: status.version + 1 });
  listeners.forEach((l) => l());
}
export const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// ---------- keys: in memory, and as a non-extractable CryptoKey in IndexedDB ----------
let dataKey: CryptoKey | null = null;
let ring: Keyring | null = null;
async function persistKey(k: CryptoKey, r: Keyring) {
  dataKey = k;
  ring = r;
  await setKV('sync.key', k); // the raw bytes cannot be read back out of a non-extractable key
  await setKV('sync.keyring', r);
}
async function restoreKey() {
  dataKey = (await getKV<CryptoKey>('sync.key')) ?? null;
  ring = (await getKV<Keyring>('sync.keyring')) ?? null;
  return !!dataKey && !!ring;
}

export async function loadState(): Promise<SyncState> {
  const s = (await getKV<SyncState>('sync.state')) ?? {};
  status.state = s;
  return s;
}
async function saveState(patch: Partial<SyncState>) {
  const s = { ...(await loadState()), ...patch };
  await setKV('sync.state', s);
  emit({ state: s });
  return s;
}

const data = async (): Promise<SyncData> => {
  const { settings, instruments, transactions, prices, fx } = await snapshot();
  return { settings, instruments, transactions, prices, fx };
};
const asBlob = (x: unknown) => new Blob([JSON.stringify(x)], { type: 'application/json' });
const decode = (b: ArrayBuffer) => JSON.parse(new TextDecoder().decode(b));

/** Works out the phase from what is stored, without touching the network. */
export async function initSync(): Promise<Phase> {
  const s = await loadState();
  if (!s.location) return emit({ phase: 'not-set-up', message: 'This device only' }), status.phase;
  if (!knownAccount()) return emit({ phase: 'signed-out', message: 'Signed out of Microsoft' }), status.phase;
  if (!(await restoreKey())) return emit({ phase: 'locked', message: 'Enter your passphrase to sync' }), status.phase;
  emit({ phase: 'idle', message: s.lastSyncAt ? 'Synced' : 'Ready' });
  return status.phase;
}

// ---------- first device: create the folder and the encrypted file ----------
export async function createRemote(passphrase: string): Promise<{ recovery: string }> {
  if (passphrase.length < 12) throw new Error('Use at least 12 characters; a short sentence works well.');
  const loc = await createPortfolioFolder();
  const existing = await download(loc, KEYRING_PATH);
  if (existing) throw new Error('There is already a Portfolio Manager file on this OneDrive. Use "Connect this device" with your passphrase instead.');
  const { keyring, key, recovery } = await createKeyring(passphrase);
  await upload(loc, KEYRING_PATH, asBlob(keyring), null);
  const local = await data();
  const put = await upload(loc, SNAPSHOT_PATH, asBlob(await encryptJson(key, keyring.keyId, local)), null);
  await persistKey(key, keyring);
  await setKV('sync.base', local);
  await saveState({ location: loc, etag: put.eTag, lastSyncAt: new Date().toISOString(), lastError: undefined });
  emit({ phase: 'idle', message: 'Synced' });
  return { recovery };
}

/**
 * Another device: unlock the existing file and take it as this device's data (this device's own data is replaced).
 * Without `shared`, the file is looked for in the signed-in account's own OneDrive; with it, in a folder
 * someone shared with this account (as in Household Finance).
 */
export async function connectDevice(secret: string, shared?: Location): Promise<void> {
  let loc: Location;
  if (shared) {
    const found = await findPortfolioIn(shared);
    if (!found) throw new Error(`"${shared.name}" has no Portfolio Manager data in it. Share the Portfolio Manager folder (the one with Data and Backups inside), or the folder that contains it.`);
    loc = found;
  } else loc = await createPortfolioFolder();
  const k = await download(loc, KEYRING_PATH);
  if (!k) throw new Error('No Portfolio Manager file in this OneDrive. If the portfolio is in someone else’s OneDrive and they shared the folder with you, use "Open a shared portfolio" instead.');
  const keyring = decode(k.body) as Keyring;
  const key = await unlock(keyring, secret);
  const f = await download(loc, SNAPSHOT_PATH);
  if (!f) throw new Error('The keyring is there but the portfolio file is missing.');
  const remote = await decryptJson<SyncData>(key, decode(f.body) as Envelope, keyring);
  await withoutEditTracking(() => replaceAll(remote));
  await persistKey(key, keyring);
  await setKV('sync.base', remote);
  await saveState({ location: loc, etag: f.meta.eTag, lastSyncAt: new Date().toISOString(), remoteUpdatedAt: f.meta.lastModifiedDateTime, remoteUpdatedBy: f.meta.lastModifiedBy?.user?.displayName, lastError: undefined });
  emit({ phase: 'idle', message: 'Synced' });
}

/** Unlock again on a device that is connected but lost its key (e.g. browser data cleared). */
export async function unlockDevice(secret: string) {
  const s = await loadState();
  if (!s.location) throw new Error('Sync is not set up on this device.');
  const k = await download(s.location, KEYRING_PATH);
  if (!k) throw new Error('The keyring is missing on OneDrive.');
  const keyring = decode(k.body) as Keyring;
  await persistKey(await unlock(keyring, secret), keyring);
  emit({ phase: 'idle', message: 'Unlocked' });
  return syncNow();
}

export async function setNewPassphrase(current: string, next: string) {
  const s = await loadState();
  if (!s.location || !ring) throw new Error('Sync is not set up on this device.');
  if (next.length < 12) throw new Error('Use at least 12 characters.');
  const k = await download(s.location, KEYRING_PATH);
  const updated = await changePassphrase(decode(k!.body) as Keyring, current, next);
  await upload(s.location, KEYRING_PATH, asBlob(updated), k!.meta.eTag);
  ring = updated;
  await setKV('sync.keyring', updated);
}

/** Stop syncing on this device. The data stays here and on OneDrive. */
export async function disconnect() {
  dataKey = null;
  ring = null;
  await Promise.all(['sync.key', 'sync.keyring', 'sync.base', 'sync.state'].map((k) => db.kv.delete(k)));
  emit({ phase: 'not-set-up', message: 'This device only', state: {} });
}

// ---------- the sync itself ----------
let running: Promise<void> | null = null;
export function syncNow(): Promise<void> {
  if (!running) running = run().finally(() => (running = null));
  return running;
}

async function run() {
  const s = await loadState();
  if (!s.location) return;
  if (!dataKey && !(await restoreKey())) return void emit({ phase: 'locked', message: 'Enter your passphrase to sync' });
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return void emit({ phase: 'offline', message: 'Offline: changes wait on this device' });
  emit({ phase: 'syncing', message: 'Syncing…' });
  try {
    for (let attempt = 0; ; attempt++) {
      const seq = localEditSeq();
      const local = await data();
      const base = (await getKV<SyncData>('sync.base')) ?? null;
      const f = await download(s.location, SNAPSHOT_PATH);
      let remote: SyncData;
      if (!f) remote = base ?? local;
      else if (f.meta.eTag === s.etag && base) remote = base; // nobody else saved: skip decrypting
      else remote = await decryptJson<SyncData>(dataKey!, decode(f.body) as Envelope, ring ?? undefined);
      const m = merge3(base, local, remote);
      if (m.localChanged) {
        // an edit made on this device while we were merging: start over rather than lose it
        if (localEditSeq() !== seq) continue;
        await withoutEditTracking(() => replaceAll(m.merged));
      }
      let etag = f?.meta.eTag;
      if (m.remoteChanged || !f) {
        try {
          const put = await upload(s.location, SNAPSHOT_PATH, asBlob(await encryptJson(dataKey!, ring!.keyId, m.merged)), f ? f.meta.eTag : null);
          etag = put.eTag;
        } catch (e) {
          if (e instanceof PreconditionFailed && attempt < 4) {
            await setKV('sync.base', base); // nothing was saved: same base next round
            continue;
          }
          throw e;
        }
      }
      await setKV('sync.base', m.merged);
      const now = new Date().toISOString();
      await saveState({
        etag,
        lastSyncAt: now,
        remoteUpdatedAt: m.remoteChanged ? now : f?.meta.lastModifiedDateTime,
        remoteUpdatedBy: m.remoteChanged ? 'this device' : f?.meta.lastModifiedBy?.user?.displayName,
        lastConflicts: m.conflicts.length ? m.conflicts : undefined,
        lastError: undefined
      });
      await dailyBackup(m.merged);
      emit({ phase: 'idle', message: m.conflicts.length ? `Synced · ${m.conflicts.length} item${m.conflicts.length > 1 ? 's' : ''} changed on two devices, this device's version kept` : 'Synced' });
      return;
    }
  } catch (e) {
    if (e instanceof AuthRequired) return void emit({ phase: 'signed-out', message: 'Signed out of Microsoft: sign in to sync' });
    const msg = (e as Error).message || String(e);
    await saveState({ lastError: msg });
    emit({ phase: 'error', message: msg });
  }
}

async function dailyBackup(d: SyncData) {
  const s = status.state;
  if (!s.location || s.lastBackupDay === today()) return;
  try {
    await upload(s.location, `Backups/portfolio-${today()}.json`, asBlob(await encryptJson(dataKey!, ring!.keyId, d)));
    await saveState({ lastBackupDay: today() });
  } catch {
    /* a missed backup is retried on the next sync */
  }
}

/** Decrypts an encrypted backup file from OneDrive's Backups folder, for restoring. */
export async function readEncryptedBackup(file: File): Promise<SyncData> {
  if (!dataKey) throw new Error('Unlock sync on this device first.');
  return decryptJson<SyncData>(dataKey, JSON.parse(await file.text()) as Envelope, ring ?? undefined);
}

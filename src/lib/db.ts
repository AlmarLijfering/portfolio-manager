import Dexie, { type Table } from 'dexie';
import type { FxRate, Instrument, Price, Settings, Snapshot, Tx } from './types';
import { DEFAULT_SETTINGS } from './defaults';

interface KV {
  key: string;
  value: unknown;
}

class PortfolioDB extends Dexie {
  settings!: Table<Settings, string>;
  instruments!: Table<Instrument, string>;
  transactions!: Table<Tx, string>;
  prices!: Table<Price, string>;
  fx!: Table<FxRate, string>;
  kv!: Table<KV, string>;
  constructor(name = 'portfolio-manager') {
    super(name);
    this.version(1).stores({
      settings: 'id',
      instruments: 'id',
      transactions: 'id, date, instrumentId, type',
      prices: 'id, instrumentId, date',
      fx: 'id, date',
      kv: 'key'
    });
  }
}

export const db = new PortfolioDB();

export async function getSettings(): Promise<Settings> {
  const s = await db.settings.get('main');
  return { ...DEFAULT_SETTINGS, ...s, id: 'main' };
}
export async function saveSettings(patch: Partial<Settings>) {
  const cur = await getSettings();
  await db.settings.put({ ...cur, ...patch, id: 'main' });
}

export async function snapshot(): Promise<Snapshot> {
  const [settings, instruments, transactions, prices, fx] = await Promise.all([getSettings(), db.instruments.toArray(), db.transactions.toArray(), db.prices.toArray(), db.fx.toArray()]);
  return { app: 'portfolio-manager', version: 1, savedAt: new Date().toISOString(), settings, instruments, transactions, prices, fx };
}

/** Replaces everything with a snapshot (restore a backup, or a fresh workbook import). */
export async function replaceAll(s: Omit<Snapshot, 'app' | 'version' | 'savedAt'>) {
  await db.transaction('rw', [db.settings, db.instruments, db.transactions, db.prices, db.fx], async () => {
    await Promise.all([db.settings.clear(), db.instruments.clear(), db.transactions.clear(), db.prices.clear(), db.fx.clear()]);
    await db.settings.put({ ...DEFAULT_SETTINGS, ...s.settings, id: 'main' });
    await db.instruments.bulkPut(s.instruments);
    await db.transactions.bulkPut(s.transactions);
    await db.prices.bulkPut(s.prices);
    await db.fx.bulkPut(s.fx);
  });
}

export function isSnapshot(x: any): x is Snapshot {
  return x && x.app === 'portfolio-manager' && Array.isArray(x.transactions) && Array.isArray(x.instruments) && x.settings;
}

/** Device-only preferences (not part of backups): the price helper address lives here too. */
export const local = {
  get: (k: string) => {
    try {
      return localStorage.getItem('pm.' + k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v == null) localStorage.removeItem('pm.' + k);
      else localStorage.setItem('pm.' + k, v);
    } catch {}
  }
};

export async function getKV<T>(key: string): Promise<T | undefined> {
  return (await db.kv.get(key))?.value as T | undefined;
}
export async function setKV(key: string, value: unknown) {
  await db.kv.put({ key, value });
}

/**
 * Local edits: every change to the portfolio tables bumps a counter and tells listeners,
 * so sync can run a few seconds after an edit. Writes made by sync itself are not counted.
 */
let quiet = 0;
let editSeq = 0;
const editListeners = new Set<() => void>();
export const onLocalEdit = (f: () => void) => {
  editListeners.add(f);
  return () => editListeners.delete(f);
};
export const localEditSeq = () => editSeq;
export async function withoutEditTracking<T>(f: () => Promise<T>): Promise<T> {
  quiet++;
  try {
    return await f();
  } finally {
    quiet--;
  }
}
function edited() {
  if (quiet) return;
  editSeq++;
  queueMicrotask(() => editListeners.forEach((l) => l()));
}
for (const t of [db.settings, db.instruments, db.transactions, db.prices, db.fx] as any[]) {
  t.hook('creating', edited);
  t.hook('updating', edited);
  t.hook('deleting', edited);
}

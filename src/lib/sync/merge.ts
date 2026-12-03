/**
 * Three-way merge of two copies of the portfolio against the copy both started from.
 *
 * Every record (an instrument, a transaction, a price, a rate, the settings) is compared on its own:
 * - changed on one side only → that side wins (edits, additions and deletions alike);
 * - changed on both sides to the same thing → no conflict;
 * - changed on both sides differently → this device wins, and it is counted as a conflict so the app can say so.
 * Nothing is merged inside a record, so a transaction is never half one version and half the other.
 */
import type { FxRate, Instrument, Price, Settings, Tx } from '../types';

export interface SyncData {
  settings: Settings;
  instruments: Instrument[];
  transactions: Tx[];
  prices: Price[];
  fx: FxRate[];
}
const TABLES = ['instruments', 'transactions', 'prices', 'fx'] as const;

/** JSON with sorted keys, so equal records compare equal whatever order their fields were written in. */
export function canon(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as any)[k]])) : x));
}

/** Fields that describe this device's last price refresh, not the portfolio: never a conflict. */
const settingsBody = (s: Settings) => {
  const { lastRefreshAt, lastRefreshLog, ...rest } = s;
  return rest;
};

export interface MergeResult {
  merged: SyncData;
  conflicts: string[];
  /** merged differs from local: write it to this device */
  localChanged: boolean;
  /** merged differs from remote: upload it */
  remoteChanged: boolean;
}

function mergeRows<T extends { id: string }>(base: T[], local: T[], remote: T[], label: string, conflicts: string[]): T[] {
  const B = new Map(base.map((r) => [r.id, canon(r)]));
  const L = new Map(local.map((r) => [r.id, r]));
  const R = new Map(remote.map((r) => [r.id, r]));
  const out: T[] = [];
  for (const id of new Set([...L.keys(), ...R.keys(), ...B.keys()])) {
    const b = B.get(id);
    const l = L.get(id);
    const r = R.get(id);
    const lc = l ? canon(l) : undefined;
    const rc = r ? canon(r) : undefined;
    const localEdited = lc !== b;
    const remoteEdited = rc !== b;
    let pick: T | undefined;
    if (!remoteEdited) pick = l;
    else if (!localEdited) pick = r;
    else {
      pick = l ?? r; // both changed: this device wins; a delete on one side loses to an edit on the other
      if (lc !== rc) conflicts.push(`${label} ${id}`);
    }
    if (pick) out.push(pick);
  }
  return out;
}

export function merge3(base: SyncData | null, local: SyncData, remote: SyncData): MergeResult {
  const conflicts: string[] = [];
  const b: SyncData = base ?? { settings: remote.settings, instruments: [], transactions: [], prices: [], fx: [] };
  const merged = { settings: local.settings } as SyncData;
  for (const t of TABLES) (merged as any)[t] = mergeRows<any>((b as any)[t], (local as any)[t], (remote as any)[t], t.replace(/s$/, ''), conflicts);

  const sb = canon(settingsBody(b.settings));
  const sl = canon(settingsBody(local.settings));
  const sr = canon(settingsBody(remote.settings));
  if (sl === sb && sr !== sb) merged.settings = { ...remote.settings, lastRefreshAt: local.settings.lastRefreshAt, lastRefreshLog: local.settings.lastRefreshLog };
  else if (sl !== sb && sr !== sb && sl !== sr) conflicts.push('settings');

  const same = (x: SyncData, y: SyncData) => canon(settingsBody(x.settings)) === canon(settingsBody(y.settings)) && TABLES.every((t) => sameSet((x as any)[t], (y as any)[t]));
  return { merged, conflicts, localChanged: !same(merged, local), remoteChanged: !same(merged, remote) };
}

function sameSet<T extends { id: string }>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  const m = new Map(a.map((r) => [r.id, canon(r)]));
  return b.every((r) => m.get(r.id) === canon(r));
}

/**
 * Three-way merge of two copies of the portfolio against the copy both started from.
 *
 * Every record (an instrument, a transaction, a price, a rate, the settings) is compared on its own:
 * - changed on one side only → that side wins (edits, additions and deletions alike);
 * - changed on both sides to the same thing → no conflict;
 * - changed on both sides differently → this device's version is used for now and the pair is reported,
 *   so the app can ask which one to keep.
 * Automatic prices and rates never ask: the better source wins (typed over pasted over fetched).
 * Settings are compared field by field; other records are never half one version and half the other.
 */
import { SOURCE_RANK, type FxRate, type Instrument, type Price, type Settings, type Tx } from '../types';

export interface SyncData {
  settings: Settings;
  instruments: Instrument[];
  transactions: Tx[];
  prices: Price[];
  fx: FxRate[];
}
export const TABLES = ['instruments', 'transactions', 'prices', 'fx'] as const;

/** One record changed differently on two devices. An absent side means it was deleted there. */
export interface Conflict {
  table: (typeof TABLES)[number] | 'settings';
  id: string;
  mine?: any;
  theirs?: any;
}

/** JSON with sorted keys, so equal records compare equal whatever order their fields were written in. */
export function canon(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as any)[k]])) : x));
}

/** Fields that describe this device's last price refresh, not the portfolio: never a conflict. */
export const settingsBody = (s: Settings) => {
  const { lastRefreshAt, lastRefreshLog, ...rest } = s;
  return rest;
};

export interface MergeResult {
  merged: SyncData;
  conflicts: Conflict[];
  /** merged differs from local: write it to this device */
  localChanged: boolean;
  /** merged differs from remote: upload it */
  remoteChanged: boolean;
}

/** For prices and rates: which side wins by itself, or null when both were typed by hand and a person should choose. */
function automatic(table: string, l: any, r: any): 'l' | 'r' | null {
  if (table !== 'prices' && table !== 'fx') return null;
  if (!l || !r) return l ? 'l' : 'r';
  const rank = (x: any) => (table === 'prices' ? SOURCE_RANK[x.source as Price['source']] ?? 0 : x.source === 'manual' ? 6 : 3);
  if (rank(l) !== rank(r)) return rank(l) > rank(r) ? 'l' : 'r';
  return rank(l) >= SOURCE_RANK.paste ? null : 'l';
}

function mergeRows<T extends { id: string }>(table: Conflict['table'], base: T[], local: T[], remote: T[], conflicts: Conflict[]): T[] {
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
    let pick: T | undefined;
    if (rc === b) pick = l;
    else if (lc === b || lc === rc) pick = r;
    else {
      const auto = automatic(table, l, r);
      pick = auto ? (auto === 'l' ? l : r) : l ?? r; // a delete on one side loses to an edit on the other
      if (!auto) conflicts.push({ table, id, mine: l, theirs: r });
    }
    if (pick) out.push(pick);
  }
  return out;
}

/** Display choices that are not worth a question. */
const QUIET_SETTINGS = ['reportCcy'];

function mergeSettings(base: Settings, local: Settings, remote: Settings, conflicts: Conflict[]): Settings {
  const b = settingsBody(base) as any;
  const l = settingsBody(local) as any;
  const r = settingsBody(remote) as any;
  const merged: any = { ...local };
  const theirs: any = {};
  for (const k of new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(r)])) {
    const [bc, lc, rc] = [canon(b[k]), canon(l[k]), canon(r[k])];
    if (rc === bc || rc === lc) continue;
    if (lc === bc) {
      if (r[k] === undefined) delete merged[k];
      else merged[k] = r[k];
    } else if (!QUIET_SETTINGS.includes(k)) theirs[k] = r[k];
  }
  if (Object.keys(theirs).length) conflicts.push({ table: 'settings', id: 'main', mine: Object.fromEntries(Object.keys(theirs).map((k) => [k, l[k]])), theirs });
  return merged;
}

export function merge3(base: SyncData | null, local: SyncData, remote: SyncData): MergeResult {
  const conflicts: Conflict[] = [];
  const b: SyncData = base ?? { settings: remote.settings, instruments: [], transactions: [], prices: [], fx: [] };
  const merged = { settings: mergeSettings(b.settings, local.settings, remote.settings, conflicts) } as SyncData;
  for (const t of TABLES) (merged as any)[t] = mergeRows<any>(t, (b as any)[t], (local as any)[t], (remote as any)[t], conflicts);
  const same = (x: SyncData, y: SyncData) => canon(settingsBody(x.settings)) === canon(settingsBody(y.settings)) && TABLES.every((t) => sameSet((x as any)[t], (y as any)[t]));
  return { merged, conflicts, localChanged: !same(merged, local), remoteChanged: !same(merged, remote) };
}

/** How many records differ from the copy of the last sync: the changes still waiting to go out. */
export function countChanges(base: SyncData, local: SyncData): number {
  let n = canon(settingsBody(base.settings)) === canon(settingsBody(local.settings)) ? 0 : 1;
  for (const t of TABLES) {
    const B = new Map((base as any)[t].map((r: any) => [r.id, canon(r)]));
    for (const r of (local as any)[t]) {
      if (B.get(r.id) !== canon(r)) n++;
      B.delete(r.id);
    }
    n += B.size;
  }
  return n;
}

function sameSet<T extends { id: string }>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  const m = new Map(a.map((r) => [r.id, canon(r)]));
  return b.every((r) => m.get(r.id) === canon(r));
}

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { merge3, type SyncData } from '../src/lib/sync/merge';
import { DEFAULT_SETTINGS } from '../src/lib/defaults';
import type { Tx } from '../src/lib/types';

// ---------- an in-memory OneDrive with ETags and conditional writes ----------
const drive = new Map<string, { body: string; eTag: string }>();
let n = 0;
let beforeUpload: (() => void) | null = null;
vi.mock('../src/lib/sync/graph', () => {
  class PreconditionFailed extends Error {}
  class AuthRequired extends Error {}
  return {
    PreconditionFailed,
    AuthRequired,
    knownAccount: () => ({ username: 'me@example.com' }),
    createPortfolioFolder: async () => ({ driveId: 'd', folderId: 'f', name: 'Portfolio Manager', owner: 'me' }),
    findPortfolioIn: async (l: any) => (drive.has('Data/keyring.json') ? l : null),
    download: async (_l: unknown, path: string) => {
      const x = drive.get(path);
      return x ? { meta: { eTag: x.eTag, lastModifiedDateTime: new Date().toISOString() }, body: new TextEncoder().encode(x.body).buffer } : null;
    },
    upload: async (_l: unknown, path: string, blob: Blob, ifMatch?: string | null) => {
      if (beforeUpload) {
        const f = beforeUpload;
        beforeUpload = null;
        f();
      }
      const cur = drive.get(path);
      if (ifMatch === null && cur) throw new PreconditionFailed();
      if (ifMatch && cur?.eTag !== ifMatch) throw new PreconditionFailed();
      const x = { body: await blob.text(), eTag: `e${++n}` };
      drive.set(path, x);
      return { eTag: x.eTag };
    }
  };
});

const tx = (id: string, amount: number): Tx => ({ id, date: '2026-01-05', type: 'Savings', currency: 'RON', amount });
const data = (txs: Tx[]): SyncData => ({ settings: { ...DEFAULT_SETTINGS }, instruments: [], transactions: txs, prices: [], fx: [] });

describe('three-way merge', () => {
  it('keeps edits from both sides', () => {
    const base = data([tx('a', 1), tx('b', 2)]);
    const local = data([tx('a', 10), tx('b', 2), tx('c', 3)]);
    const remote = data([tx('a', 1), tx('d', 4)]); // b deleted elsewhere, d added
    const m = merge3(base, local, remote);
    expect(m.merged.transactions.map((t) => `${t.id}${t.amount}`).sort()).toEqual(['a10', 'c3', 'd4']);
    expect(m.conflicts).toEqual([]);
    expect(m.localChanged && m.remoteChanged).toBe(true);
  });
  it('this device wins a real conflict and reports it; an edit beats a delete', () => {
    const base = data([tx('a', 1), tx('b', 2)]);
    const m = merge3(base, data([tx('a', 5)]), data([tx('a', 7), tx('b', 9)]));
    expect(m.merged.transactions.find((t) => t.id === 'a')!.amount).toBe(5);
    expect(m.merged.transactions.find((t) => t.id === 'b')!.amount).toBe(9);
    expect(m.conflicts).toEqual(['transaction a', 'transaction b']);
  });
  it('a price refresh on one device is not a settings conflict', () => {
    const base = data([]);
    const local = { ...data([]), settings: { ...DEFAULT_SETTINGS, lastRefreshAt: 'x' } };
    const remote = { ...data([]), settings: { ...DEFAULT_SETTINGS, staleDays: 10, lastRefreshAt: 'y' } };
    const m = merge3(base, local, remote);
    expect(m.conflicts).toEqual([]);
    expect(m.merged.settings.staleDays).toBe(10);
    expect(m.merged.settings.lastRefreshAt).toBe('x');
  });
});

describe('sync against OneDrive', () => {
  let S: typeof import('../src/lib/sync/sync');
  let D: typeof import('../src/lib/db');
  let C: typeof import('../src/lib/sync/crypto');
  beforeAll(async () => {
    D = await import('../src/lib/db');
    S = await import('../src/lib/sync/sync');
    C = await import('../src/lib/sync/crypto');
    await D.db.transactions.bulkPut([tx('a', 1)]);
  });

  /** What another device would do: read, change, encrypt and save the file. */
  async function otherDeviceSaves(change: (d: SyncData) => void) {
    const ring = JSON.parse(drive.get(S.KEYRING_PATH)!.body);
    const key = await C.unlock(ring, 'correct horse battery');
    const cur = drive.get(S.SNAPSHOT_PATH)!;
    const d = await C.decryptJson<SyncData>(key, JSON.parse(cur.body), ring);
    change(d);
    drive.set(S.SNAPSHOT_PATH, { body: JSON.stringify(await C.encryptJson(key, ring.keyId, d)), eTag: `e${++n}` });
  }
  const remoteTx = async () => {
    const ring = JSON.parse(drive.get(S.KEYRING_PATH)!.body);
    const key = await C.unlock(ring, 'correct horse battery');
    const d = await C.decryptJson<SyncData>(key, JSON.parse(drive.get(S.SNAPSHOT_PATH)!.body), ring);
    return d.transactions.map((t) => `${t.id}${t.amount}`).sort();
  };

  it('creates the encrypted file; nothing readable is stored', async () => {
    const r = await S.createRemote('correct horse battery');
    expect(r.recovery).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){5}$/);
    expect(drive.get(S.SNAPSHOT_PATH)!.body).not.toContain('Savings');
    expect(await remoteTx()).toEqual(['a1']);
  });

  it('merges an edit here with one saved meanwhile on another device', async () => {
    await otherDeviceSaves((d) => d.transactions.push(tx('b', 2)));
    await D.db.transactions.put(tx('c', 3));
    await S.syncNow();
    expect(S.status.phase).toBe('idle');
    expect(await remoteTx()).toEqual(['a1', 'b2', 'c3']);
    expect((await D.db.transactions.toArray()).map((t) => t.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('retries when another device saves between download and upload (412), losing nothing', async () => {
    await D.db.transactions.put(tx('e', 5));
    let other: Promise<void> | null = null;
    beforeUpload = () => {
      // the other device's save lands just before ours: our If-Match is now stale
      const cur = drive.get(S.SNAPSHOT_PATH)!;
      drive.set(S.SNAPSHOT_PATH, { ...cur, eTag: 'pending' });
      other = otherDeviceSaves((d) => d.transactions.push(tx('f', 6)));
    };
    await S.syncNow();
    await other;
    await S.syncNow();
    expect(await remoteTx()).toEqual(['a1', 'b2', 'c3', 'e5', 'f6']);
    expect((await D.db.transactions.toArray()).map((t) => t.id).sort()).toEqual(['a', 'b', 'c', 'e', 'f']);
  });

  it('propagates a delete made on this device', async () => {
    await D.db.transactions.delete('b');
    await S.syncNow();
    expect(await remoteTx()).toEqual(['a1', 'c3', 'e5', 'f6']);
  });

  it('writes one encrypted backup a day', () => {
    expect([...drive.keys()].some((k) => /^Backups\/portfolio-\d{4}-\d{2}-\d{2}\.json$/.test(k))).toBe(true);
  });

  it('a second Microsoft account opens the folder shared with it and gets the same data', async () => {
    await S.disconnect();
    await D.db.transactions.clear();
    await S.connectDevice('correct horse battery', { driveId: 'd', folderId: 'f', name: 'Portfolio Manager', owner: 'shared' });
    expect((await D.db.transactions.toArray()).map((t) => t.id).sort()).toEqual(['a', 'c', 'e', 'f']);
    expect(S.status.state.location?.owner).toBe('shared');
    await D.db.transactions.put(tx('g', 7));
    await S.syncNow();
    expect(await remoteTx()).toEqual(['a1', 'c3', 'e5', 'f6', 'g7']);
  });
});

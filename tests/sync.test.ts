import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { countChanges, merge3, type SyncData } from '../src/lib/sync/merge';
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
    getMeta: async (_l: unknown, path: string) => {
      const x = drive.get(path);
      return x ? { eTag: x.eTag, lastModifiedDateTime: new Date().toISOString() } : null;
    },
    listChildren: async (_l: unknown, dir: string) => [...drive.keys()].filter((k) => k.startsWith(dir + '/')).map((k) => ({ id: k, name: k.slice(dir.length + 1) })),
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
    expect(m.conflicts).toMatchObject([{ table: 'transactions', id: 'a', mine: { amount: 5 }, theirs: { amount: 7 } }, { table: 'transactions', id: 'b', mine: undefined, theirs: { amount: 9 } }]);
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

describe('what asks and what does not', () => {
  const price = (close: number, source: any) => ({ id: 'X|2026-01-05', instrumentId: 'X', date: '2026-01-05', close, source });
  const withPrice = (x: any): SyncData => ({ ...data([]), prices: x ? [x] : [] });
  it('two automatic prices never ask; a typed price beats an automatic one from either side', () => {
    expect(merge3(withPrice(null), withPrice(price(1, 'yahoo')), withPrice(price(2, 'yahoo'))).conflicts).toEqual([]);
    for (const [l, r] of [[price(1, 'yahoo'), price(2, 'manual')], [price(2, 'manual'), price(1, 'yahoo')]]) {
      const m = merge3(withPrice(null), withPrice(l), withPrice(r));
      expect(m.conflicts).toEqual([]);
      expect(m.merged.prices[0].close).toBe(2);
    }
    expect(merge3(withPrice(null), withPrice(price(1, 'manual')), withPrice(price(2, 'manual'))).conflicts).toHaveLength(1);
  });
  it('different settings changed on two devices are both kept; the same one asks', () => {
    const st = (x: any): SyncData => ({ ...data([]), settings: { ...DEFAULT_SETTINGS, ...x } });
    const m = merge3(st({ staleDays: 5, driftBand: 0.05 }), st({ staleDays: 9, driftBand: 0.05, reportCcy: 'RON' }), st({ staleDays: 5, driftBand: 0.1 }));
    expect(m.conflicts).toEqual([]);
    expect(m.merged.settings).toMatchObject({ staleDays: 9, driftBand: 0.1, reportCcy: 'RON' });
    expect(merge3(st({ staleDays: 5 }), st({ staleDays: 9 }), st({ staleDays: 7 })).conflicts).toEqual([{ table: 'settings', id: 'main', mine: { staleDays: 9 }, theirs: { staleDays: 7 } }]);
  });
  it('counts edits, additions and deletions as waiting changes', () => {
    expect(countChanges(data([tx('a', 1), tx('b', 2)]), data([tx('a', 5), tx('c', 3)]))).toBe(3);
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

  it('counts waiting changes, and an idle check does not upload', async () => {
    await D.db.transactions.put(tx('h', 8));
    expect(await S.refreshPending()).toBe(1);
    await S.syncNow();
    expect(S.status.pending).toBe(0);
    const before = drive.get(S.SNAPSHOT_PATH)!.eTag;
    await S.syncNow();
    expect(drive.get(S.SNAPSHOT_PATH)!.eTag).toBe(before);
    expect(S.status.phase).toBe('idle');
  });

  it('asks about a transaction changed on two devices; "keep theirs" reaches OneDrive', async () => {
    await otherDeviceSaves((d) => (d.transactions.find((t) => t.id === 'h')!.amount = 80));
    await D.db.transactions.put(tx('h', 88));
    await S.syncNow();
    expect(S.status.state.conflicts).toMatchObject([{ id: 'h', mine: { amount: 88 }, theirs: { amount: 80 } }]);
    expect(await remoteTx()).toContain('h88');
    await S.syncNow(); // the question stays until it is answered
    expect(S.status.state.conflicts).toHaveLength(1);
    await S.resolveConflict(S.status.state.conflicts![0], 'theirs');
    await S.syncNow();
    expect(S.status.state.conflicts).toBeUndefined();
    expect(await remoteTx()).toContain('h80');
  });

  it('"keep mine" restores a delete that lost to an edit elsewhere', async () => {
    await otherDeviceSaves((d) => (d.transactions.find((t) => t.id === 'h')!.amount = 81));
    await D.db.transactions.delete('h');
    await S.syncNow();
    expect(await remoteTx()).toContain('h81');
    await S.resolveConflict(S.status.state.conflicts![0], 'mine');
    await S.syncNow();
    expect((await remoteTx()).some((x) => x.startsWith('h'))).toBe(false);
  });

  it('restores a OneDrive backup everywhere and keeps a copy of what it replaced', async () => {
    await D.db.transactions.put(tx('j', 10));
    await S.syncNow();
    const name = (await S.listBackups())[0].name;
    const before = await remoteTx();
    await S.restoreRemoteBackup(name);
    expect(await remoteTx()).not.toEqual(before);
    const copy = (await S.listBackups()).find((b) => b.name.startsWith('before-restore-'))!;
    await S.restoreRemoteBackup(copy.name);
    expect(await remoteTx()).toEqual(before);
  });

  it('saves the Excel report once per change, and a failure does not break sync', async () => {
    let made = 0;
    S.setPublisher(async () => (made++, new Blob(['x'], { type: 'a/b' })));
    await S.syncNow();
    await S.syncNow();
    expect(made).toBe(1);
    expect(drive.has('Reports/Portfolio Report.xlsx')).toBe(true);
    S.setPublisher(async () => {
      throw new Error('file is open');
    });
    await D.db.transactions.put(tx('i', 9));
    await S.syncNow();
    expect(S.status.phase).toBe('idle');
    expect(S.status.state.reportError).toBe('file is open');
    S.setPublisher(null);
  });

  it('erasing this device leaves OneDrive alone, even with a sync running and edits after it', async () => {
    const before = await remoteTx();
    await D.db.transactions.put(tx('a', 1));
    const sync = S.syncNow();
    await S.eraseDevice();
    await sync;
    expect(await D.db.transactions.count()).toBe(0);
    expect(await D.db.settings.count()).toBe(0);
    await S.syncNow();
    expect(S.status.phase).toBe('not-set-up');
    expect(await remoteTx()).toEqual(before);
  });
});

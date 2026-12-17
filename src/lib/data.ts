import { db, isSnapshot, replaceAll, snapshot, getSettings } from './db';
import { importWorkbook, type ImportResult } from './import/workbook';
import { download, today } from './util';

/** Reads a workbook file. Nothing is saved until applyWorkbook. */
export async function readWorkbookFile(f: File): Promise<ImportResult> {
  return importWorkbook(await f.arrayBuffer());
}

/**
 * Setup, instruments and transactions are replaced by the workbook's. Prices and rates are merged:
 * the workbook's are added, and prices you typed, pasted or fetched since stay.
 * Asset classes, price sources and targets you changed in the app are kept for instruments that still exist.
 */
export async function applyWorkbook(r: ImportResult) {
  const [cur, curInst, prices, fx] = await Promise.all([getSettings(), db.instruments.toArray(), db.prices.toArray(), db.fx.toArray()]);
  const fresh = curInst.length === 0;
  const keepInst = new Map(curInst.map((i) => [i.id, i]));
  const instruments = r.instruments.map((i) => {
    const k = keepInst.get(i.id);
    return k ? { ...i, assetClass: k.assetClass, provider: k.provider, symbol: k.symbol, notes: k.notes, archived: k.archived, importHelp: k.importHelp } : i;
  });
  const pm = new Map(prices.map((p) => [p.id, p]));
  for (const p of r.prices) {
    const c = pm.get(p.id);
    if (!c || c.source === 'workbook' || c.source === 'yahoo' || c.source === 'zf') pm.set(p.id, p);
  }
  const fm = new Map(fx.map((x) => [x.id, x]));
  for (const x of r.fx) if (!fm.has(x.id) || fm.get(x.id)!.source !== 'manual') fm.set(x.id, x);
  await replaceAll({
    settings: fresh ? r.settings : { ...cur, ...r.settings, reportCcy: cur.reportCcy, targets: cur.targets, driftBand: cur.driftBand, lastRefreshAt: cur.lastRefreshAt, lastRefreshLog: cur.lastRefreshLog },
    instruments,
    transactions: [...r.transactions, ...(await db.transactions.toArray()).filter((t) => !t.importRef)],
    prices: [...pm.values()],
    fx: [...fm.values()]
  });
}

export async function downloadBackup() {
  const s = await snapshot();
  download(`portfolio-backup-${today()}.json`, JSON.stringify(s), 'application/json');
}

export async function restoreBackup(f: File) {
  const x = JSON.parse(await f.text());
  if (!isSnapshot(x)) throw new Error('This is not a Portfolio Manager backup file');
  await replaceAll(x);
  return x;
}

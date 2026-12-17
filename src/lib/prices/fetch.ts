/**
 * Refreshing prices and exchange rates.
 *
 * - EUR/RON comes from the ECB data API, which browsers may call directly.
 * - ETF closes come from Yahoo Finance, and the BT ROTX NAV from ZF.ro's fund page. Neither lets a
 *   browser app read them directly, so they go through the price helper: a tiny Cloudflare Worker
 *   that only forwards GET requests to an allowlist of public quote pages (tools/price-helper).
 * - Without the helper, everything still works with pasted or typed prices.
 */
import { db, getSettings, saveSettings, local } from '../db';
import type { FxRate, Instrument, ISODate, Price } from '../types';
import { addDays, today } from '../util';
import { parseEcbCsv, parseYahooChart, parseZfFund, type Point } from './parse';

export const helperUrl = () => (local.get('helper') || '').replace(/\/+$/, '');

async function viaHelper(target: string): Promise<Response> {
  const h = helperUrl();
  if (!h) throw new Error('No price helper set up (Settings → Price helper)');
  return fetch(`${h}/?url=${encodeURIComponent(target)}`);
}

async function getText(url: string, allowDirect: boolean): Promise<string> {
  if (allowDirect) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.text();
    } catch {
      /* blocked by the browser: try the helper */
    }
  }
  const r = await viaHelper(url);
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  return r.text();
}

export async function fetchEcb(start: ISODate): Promise<Point[]> {
  const url = `https://data-api.ecb.europa.eu/service/data/EXR/D.RON.EUR.SP00.A?startPeriod=${start}&format=csvdata`;
  return parseEcbCsv(await getText(url, true));
}

export async function fetchYahoo(symbol: string, from: ISODate) {
  const p1 = Math.floor(new Date(from + 'T00:00:00Z').getTime() / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d&events=div`;
  return parseYahooChart(JSON.parse(await getText(url, false)));
}

export async function fetchZf(path: string): Promise<Point> {
  const url = `https://www.zf.ro/fonduri-mutuale/${path.replace(/^\/+/, '')}`;
  const p = parseZfFund(await getText(url, false));
  if (!p) throw new Error('ZF page did not show a VUAN (the page layout may have changed)');
  return p;
}

export interface RefreshLine {
  id: string;
  ok: boolean;
  text: string;
}

/** Refreshes FX and every instrument with an automatic source that is still held or was held in the last year. */
export async function refreshAll(onLine?: (l: RefreshLine) => void): Promise<RefreshLine[]> {
  const lines: RefreshLine[] = [];
  const say = (l: RefreshLine) => {
    lines.push(l);
    onLine?.(l);
  };
  const settings = await getSettings();

  // ---- FX ----
  try {
    // Every transaction converts at the rate of its own date, so the history must reach back to the
    // earliest of tracking start and the first transaction. Fill that gap once, then only new days.
    const first = (await db.fx.orderBy('date').first())?.date;
    const last = (await db.fx.orderBy('date').last())?.date;
    const firstTx = (await db.transactions.orderBy('date').first())?.date;
    const need = addDays([settings.trackingStart, firstTx].filter(Boolean).sort()[0] as string, -10);
    const start = !first || first > need ? need : addDays(last!, -7);
    const pts = await fetchEcb(start);
    const rows: FxRate[] = [];
    for (const p of pts) {
      const cur = await db.fx.get(p.date);
      if (cur?.source === 'manual') continue; // your own rate wins
      rows.push({ id: p.date, date: p.date, rate: p.close, source: 'ecb' });
    }
    await db.fx.bulkPut(rows);
    say({ id: 'EUR/RON', ok: true, text: pts.length ? `ECB rates to ${pts[pts.length - 1].date}` : 'ECB: no new rates' });
  } catch (e) {
    say({ id: 'EUR/RON', ok: false, text: `ECB: ${(e as Error).message}` });
  }

  // ---- instruments ----
  const instruments = (await db.instruments.toArray()).filter((i) => !i.archived && (i.provider === 'yahoo' || i.provider === 'zf') && i.symbol);
  const noHelper = !helperUrl();
  for (const i of instruments) {
    if (noHelper) {
      say({ id: i.id, ok: false, text: 'Needs the price helper, or paste prices on the Prices page' });
      continue;
    }
    try {
      const last = (await db.prices.where('instrumentId').equals(i.id).sortBy('date')).filter((p) => p.source !== 'trade').pop()?.date;
      if (i.provider === 'yahoo') {
        const from = last ? addDays(last, -7) : settings.trackingStart;
        const r = await fetchYahoo(i.symbol!, from);
        if (r.currency && r.currency !== i.currency) throw new Error(`Yahoo quotes ${i.symbol} in ${r.currency}, the instrument is set to ${i.currency}`);
        const n = await store(i, r.points, 'yahoo');
        say({ id: i.id, ok: true, text: r.points.length ? `${n} closes, latest ${r.points[r.points.length - 1].date}` : 'no new closes' });
      } else {
        const p = await fetchZf(i.symbol!);
        await store(i, [p], 'zf');
        say({ id: i.id, ok: true, text: `NAV ${p.close} on ${p.date} (ZF.ro)` });
      }
    } catch (e) {
      say({ id: i.id, ok: false, text: (e as Error).message });
    }
  }
  await saveSettings({ lastRefreshAt: new Date().toISOString(), lastRefreshLog: lines.map((l) => `${l.ok ? '✓' : '✗'} ${l.id}: ${l.text}`) });
  return lines;
}

/** Saves points without overwriting manual, pasted or workbook prices for the same day. */
export async function store(i: Instrument, points: Point[], source: Price['source']): Promise<number> {
  const keep = new Set(['manual', 'paste', 'workbook']);
  const rows: Price[] = [];
  for (const p of points) {
    if (p.date > today()) continue;
    const id = `${i.id}|${p.date}`;
    const cur = await db.prices.get(id);
    if (cur && keep.has(cur.source) && !keep.has(source)) continue;
    rows.push({ id, instrumentId: i.id, date: p.date, close: p.close, source });
  }
  await db.prices.bulkPut(rows);
  return rows.length;
}

/** Refresh at most every few hours when the app opens. */
export function refreshDue(lastAt?: string): boolean {
  if (!lastAt) return true;
  return Date.now() - new Date(lastAt).getTime() > 4 * 3600 * 1000;
}

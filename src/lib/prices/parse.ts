/** Parsers for every price source. Pure functions, unit-tested; the network code lives in fetch.ts. */
import type { ISODate } from '../types';
import { parseDate, parseNum } from '../util';

export interface Point {
  date: ISODate;
  close: number;
}

/**
 * Pasted or typed price history. Accepts what you copy from a web table or a spreadsheet:
 * one row per line, a date and a number in any order, separated by tabs, semicolons, commas or spaces.
 * Romanian formats work: "02.12.2026  67,4150". Header and blank lines are ignored.
 * When a row has several numbers (e.g. "Data | VUAN | VAN total"), the first number after the date is taken,
 * unless `column` says which number to use (1 = first).
 */
export function parsePasted(text: string, column = 1): { points: Point[]; skipped: number } {
  const points: Point[] = [];
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    // a date with a month name has spaces and maybe a comma in it: write it as 2026-12-17 before splitting
    const line = raw.trim().replace(/^"?([A-Za-z]{3,9}\.? \d{1,2},? \d{4}|\d{1,2}[ /-][A-Za-z]{3,9}[ /-]\d{4})"?/, (m, d) => parseDate(d) ?? m);
    if (!line) continue;
    // split on tabs/semicolons/pipes first; fall back to runs of spaces
    let cells = line.split(/\t|;|\|/).map((c) => c.trim()).filter(Boolean);
    if (cells.length < 2) cells = line.split(/\s{1,}/).filter(Boolean);
    // "2026-12-02,67.415" (CSV with dot decimals)
    if (cells.length < 2 && /^\d{4}-\d{2}-\d{2},/.test(line)) cells = line.split(',');
    // comma-separated files: "02.12.2026,67.4150" or with quotes "02.12.2026","67,4150"
    else if (cells.length < 2 && line.includes(',')) cells = splitCsv(line).map((c) => c.trim()).filter(Boolean);
    let date: ISODate | null = null;
    const nums: number[] = [];
    for (const c of cells) {
      if (!date) {
        const d = parseDate(c);
        if (d) {
          date = d;
          continue;
        }
      }
      if (date) {
        const n = parseNum(c);
        if (n != null) nums.push(n);
      }
    }
    const close = nums[column - 1];
    if (date && close != null && close > 0) points.push({ date, close });
    else if (/\d/.test(line)) skipped++;
  }
  // one value per day: the last line wins
  const m = new Map(points.map((p) => [p.date, p]));
  return { points: [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), skipped };
}

/** ECB SDMX CSV ("format=csvdata"): TIME_PERIOD and OBS_VALUE columns. */
export function parseEcbCsv(csv: string): Point[] {
  const lines = csv.trim().split(/\r?\n/);
  const head = splitCsv(lines[0]);
  const di = head.indexOf('TIME_PERIOD');
  const vi = head.indexOf('OBS_VALUE');
  if (di < 0 || vi < 0) throw new Error('The ECB answer has no TIME_PERIOD / OBS_VALUE columns');
  const out: Point[] = [];
  for (const l of lines.slice(1)) {
    const c = splitCsv(l);
    const d = parseDate(c[di]);
    const v = Number(c[vi]);
    if (d && v > 0) out.push({ date: d, close: v });
  }
  return out;
}
export function splitCsv(line: string, delim = ','): string[] {
  const out: string[] = [];
  let cur = '',
    q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === delim && !q) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Yahoo Finance chart API (v8): daily closes and the listing currency. */
export function parseYahooChart(json: any): { currency: string; points: Point[] } {
  const r = json?.chart?.result?.[0];
  if (!r) throw new Error(json?.chart?.error?.description || 'No data in the Yahoo answer');
  const ts: number[] = r.timestamp ?? [];
  const closes: Array<number | null> = r.indicators?.quote?.[0]?.close ?? [];
  const offset = Number(r.meta?.gmtoffset ?? 0);
  let currency = String(r.meta?.currency ?? '');
  // London quotes some listings in pence
  let factor = 1;
  if (currency === 'GBp' || currency === 'GBX') {
    currency = 'GBP';
    factor = 0.01;
  }
  const points: Point[] = [];
  ts.forEach((t, i) => {
    const c = closes[i];
    if (c == null || !(c > 0)) return;
    const d = new Date((t + offset) * 1000);
    points.push({ date: d.toISOString().slice(0, 10), close: Math.round(c * factor * 1e6) / 1e6 });
  });
  const m = new Map(points.map((p) => [p.date, p]));
  return { currency, points: [...m.values()] };
}

/**
 * ZF.ro fund page: "67,4150 lei … Valoarea unității de fond VUAN din data de 2026-12-02".
 * Works on the raw HTML; tags are stripped first so the layout can change without breaking it.
 */
export function parseZfFund(html: string): Point | null {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ');
  const m = /VUAN\s+din\s+data\s+de\s+(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})/i.exec(text);
  if (!m) return null;
  const date = parseDate(m[1]);
  if (!date) return null;
  const num = /(\d{1,6}(?:[.,]\d{1,6})?)\s*(?:lei|RON)\b/gi;
  // the value is shown just before the date line; take the nearest one before it, else the first one after
  const before = text.slice(Math.max(0, m.index - 600), m.index);
  let last: string | null = null;
  for (const x of before.matchAll(num)) last = x[1];
  if (!last) {
    const after = num.exec(text.slice(m.index, m.index + 400));
    last = after?.[1] ?? null;
  }
  const close = last ? parseNum(last) : null;
  return close && close > 0 ? { date, close } : null;
}

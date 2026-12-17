/**
 * One file with prices of several funds. Two layouts are read:
 *  - a list: one row per price, with a fund, a date and a price column (any order, extra columns are ignored)
 *  - a grid: a date column and one column per fund
 * Nothing is saved here: the result goes through planPoints, so the user sees it first.
 */
import type { ISODate, Instrument } from '../types';
import { parseDate, parseNum, today } from '../util';
import { splitCsv, type Point } from './parse';

export interface FundRows {
  /** The name as written in the file. */
  name: string;
  /** The instrument it belongs to, when recognised. */
  id?: string;
  points: Point[];
  currency?: string;
}
export interface ManyResult {
  funds: FundRows[];
  rows: number;
  problems: Array<{ line: number; why: string }>;
  /** Set when the file as a whole could not be read. */
  error?: string;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const HEAD = {
  fund: /^(instrument( id)?|id|ticker|symbol|simbol|isin|fund( id| name)?|fonds?|security|name|naam|nume)$/,
  date: /^(date|data|datum|day|dag|zi)$/,
  price: /^(price|close|closing price|course|curs|koers|prijs|rate|quote|nav|vuan|value|valoare( titlu)?|pret|last)\b/,
  currency: /^(currency|ccy|valuta|moneda|munt)$/
};

/** Finds the instrument by ID, ISIN, price symbol, name, or the ID without its exchange (EGLN for EGLN.UK). Unclear = none. */
export function matchFund(name: string, instruments: Instrument[]): string | undefined {
  const n = norm(name);
  if (!n) return undefined;
  const tests: Array<(i: Instrument) => boolean> = [
    (i) => norm(i.id) === n,
    (i) => !!i.isin && norm(i.isin) === n,
    (i) => i.provider === 'yahoo' && !!i.symbol && norm(i.symbol) === n,
    (i) => norm(i.name) === n,
    (i) => norm(i.id).replace(/\.[a-z]+$/, '') === n
  ];
  for (const t of tests) {
    const hit = instruments.filter(t);
    if (hit.length === 1) return hit[0].id;
    if (hit.length > 1) return undefined;
  }
  return undefined;
}

function toCells(text: string): Array<{ cells: string[]; line: number }> {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const first = lines.find((l) => l.trim()) ?? '';
  const delim = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
  return lines.map((l, i) => ({ cells: splitCsv(l, delim).map((c) => c.trim()), line: i + 1 })).filter((r) => r.cells.some(Boolean));
}

export function parseMany(text: string, instruments: Instrument[]): ManyResult {
  const out: ManyResult = { funds: [], rows: 0, problems: [] };
  const rows = toCells(text);
  const fail = (error: string): ManyResult => ({ ...out, error });
  if (!rows.length) return fail('The file is empty.');

  // the header can be below a title line: look for it in the first rows
  const h = rows.slice(0, 10).findIndex((r) => r.cells.some((c) => HEAD.date.test(norm(c))));
  let fundCol = -1;
  let dateCol = -1;
  let priceCol = -1;
  let ccyCol = -1;
  let width = 0;
  let body = rows;
  let grid: Array<{ col: number; name: string }> = [];
  if (h >= 0) {
    const head = rows[h].cells.map(norm);
    fundCol = head.findIndex((c) => HEAD.fund.test(c));
    dateCol = head.findIndex((c) => HEAD.date.test(c));
    priceCol = head.findIndex((c) => HEAD.price.test(c));
    ccyCol = head.findIndex((c) => HEAD.currency.test(c));
    body = rows.slice(h + 1);
    width = head.length;
    if (fundCol < 0) {
      const named = rows[h].cells.map((name, col) => ({ name, col })).filter((c) => c.name && c.col !== dateCol);
      if (!named.some((c) => matchFund(c.name, instruments))) return fail('No column says which fund a price belongs to. For a file with one fund, use Import file next to that fund.');
      grid = named;
    } else if (priceCol < 0) return fail('No price column found. Name it Price, Close or NAV in the first row.');
  } else {
    // no header: recognise the columns from the first row that has a date
    const r = rows.find((x) => x.cells.some((c) => parseDate(c)));
    if (!r) return fail('No dates found. The file needs the columns Fund, Date and Price.');
    const unclear = 'The columns are not clear. Put a first row above them with Fund, Date and Price.';
    dateCol = r.cells.findIndex((c) => !!parseDate(c));
    fundCol = r.cells.findIndex((c, i) => i !== dateCol && !!matchFund(c, instruments));
    if (fundCol < 0) fundCol = r.cells.findIndex((c, i) => i !== dateCol && /[a-z]{2}/i.test(c));
    const nums = r.cells.map((c, i) => ({ c, i })).filter((x) => x.i !== dateCol && x.i !== fundCol && /^[\d.,\s]+$/.test(x.c));
    // more than one number: guessing could save the wrong one
    if (fundCol < 0 || nums.length !== 1) return fail(unclear);
    priceCol = nums[0].i;
    width = r.cells.length;
  }

  const byName = new Map<string, { name: string; currency?: string; map: Map<ISODate, number> }>();
  const now = today();
  const add = (name: string, date: ISODate, close: number, currency?: string) => {
    const key = norm(name);
    let f = byName.get(key);
    if (!f) byName.set(key, (f = { name, currency, map: new Map() }));
    f.map.set(date, close); // the same day twice: the last row wins
    if (currency && f.currency && !f.currency.split('/').includes(currency)) f.currency += `/${currency}`;
    else f.currency = f.currency ?? currency;
    out.rows++;
  };
  for (const { cells, line } of body) {
    const bad = (why: string) => out.problems.push({ line, why });
    if (cells.slice(width).some(Boolean)) {
      bad('more columns than the first row (a decimal comma in a file separated by commas?)');
      continue;
    }
    const rawDate = cells[dateCol] ?? '';
    const date = parseDate(rawDate);
    if (!date) {
      // a repeated header is not a mistake
      if (!HEAD.date.test(norm(rawDate))) bad(rawDate ? `"${rawDate.slice(0, 30)}" is not a date` : 'no date');
      continue;
    }
    if (date > now) {
      bad(`${date} is in the future`);
      continue;
    }
    if (grid.length) {
      for (const g of grid) {
        const c = cells[g.col];
        if (!c) continue;
        const v = parseNum(c);
        if (v != null && v > 0) add(g.name, date, v);
        else bad(`"${c.slice(0, 30)}" is not a price (${g.name})`);
      }
      continue;
    }
    const name = cells[fundCol];
    const raw = cells[priceCol];
    const close = raw ? parseNum(raw) : null;
    if (!name) bad('no fund');
    else if (close == null || close <= 0) bad(raw ? `"${raw.slice(0, 30)}" is not a price` : `no price for ${name}`);
    else add(name, date, close, (ccyCol >= 0 && cells[ccyCol]?.toUpperCase()) || undefined);
  }
  out.funds = [...byName.values()].map(({ map, ...f }) => ({
    ...f,
    id: matchFund(f.name, instruments),
    points: [...map].map(([date, close]) => ({ date, close })).sort((a, b) => (a.date < b.date ? -1 : 1))
  }));
  return out.funds.length ? out : fail('No prices found in this file.');
}

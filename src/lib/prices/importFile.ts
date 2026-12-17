/**
 * Price history from a file (CSV, TXT or Excel), e.g. the BT Index Romania ROTX NAV history saved from
 * BT's site, until an automatic source is available. Nothing is ever deleted: new dates are added, and
 * dates that already have a price are left alone unless the user ticks "overwrite".
 */
import type ExcelJS from 'exceljs';
import { db } from '../db';
import type { ISODate, Instrument, Price } from '../types';
import { isoDate, today } from '../util';
import { parsePasted, type Point } from './parse';

/** The file as tab-separated text, one line per row, ready for parsePasted. */
export async function fileToText(file: File): Promise<string> {
  if (/\.xls$/i.test(file.name)) throw new Error('Old .xls files cannot be read: open it in Excel and save it as .xlsx or .csv.');
  if (!/\.(xlsx|xlsm)$/i.test(file.name)) return file.text();
  const mod: any = await import('exceljs');
  const wb: ExcelJS.Workbook = new (mod.default ?? mod).Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const lines: string[] = [];
  wb.eachSheet((ws) =>
    ws.eachRow((row) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (c) => {
        let v: any = c.value;
        if (v && typeof v === 'object' && 'result' in v) v = v.result; // formula
        if (v && typeof v === 'object' && 'richText' in v) v = v.richText.map((t: any) => t.text).join('');
        if (v instanceof Date) v = isoDate(new Date(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()));
        cells.push(v == null ? '' : String(v));
      });
      lines.push(cells.join('\t'));
    })
  );
  return lines.join('\n');
}

export interface ImportPlan {
  points: Point[];
  skipped: number;
  added: Point[];
  same: number;
  differ: Array<Point & { was: number; wasSource: Price['source'] }>;
}

export async function planImport(instrumentId: string, text: string, column = 1): Promise<ImportPlan> {
  const { points, skipped } = parsePasted(text, column);
  return planPoints(instrumentId, points, skipped);
}

/** Compares prices from a file with what is stored. Saves nothing. */
export async function planPoints(instrumentId: string, points: Point[], skipped = 0): Promise<ImportPlan> {
  const valid = points.filter((p) => p.date <= today());
  const cur = await db.prices.where('instrumentId').equals(instrumentId).toArray();
  const byDate = new Map<ISODate, Price>(cur.map((p) => [p.date, p]));
  const plan: ImportPlan = { points: valid, skipped: skipped + points.length - valid.length, added: [], same: 0, differ: [] };
  for (const p of valid) {
    const c = byDate.get(p.date);
    if (!c) plan.added.push(p);
    else if (Math.abs(c.close - p.close) < 1e-9) plan.same++;
    else plan.differ.push({ ...p, was: c.close, wasSource: c.source });
  }
  return plan;
}

/** Saves the plan: always the new dates, and the differing ones only when `overwrite` is set. Returns rows written. */
export async function applyImport(i: Instrument, plan: ImportPlan, overwrite: boolean): Promise<number> {
  return (await applyImports([{ id: i.id, plan }], overwrite)).written;
}

/** Saves one or more funds at once, all or nothing, with a way back. */
export async function applyImports(items: Array<{ id: string; plan: ImportPlan }>, overwrite: boolean): Promise<{ written: number; undo: () => Promise<void> }> {
  const rows: Price[] = items.flatMap(({ id, plan }) =>
    (overwrite ? [...plan.added, ...plan.differ] : plan.added).map((p) => ({ id: `${id}|${p.date}`, instrumentId: id, date: p.date, close: p.close, source: 'paste' as const }))
  );
  const ids = rows.map((r) => r.id);
  const before = await db.transaction('rw', db.prices, async () => {
    const old = (await db.prices.bulkGet(ids)).filter((x): x is Price => !!x);
    await db.prices.bulkPut(rows);
    return old;
  });
  return {
    written: rows.length,
    undo: () =>
      db.transaction('rw', db.prices, async () => {
        const had = new Set(before.map((b) => b.id));
        await db.prices.bulkDelete(ids.filter((x) => !had.has(x)));
        await db.prices.bulkPut(before);
      })
  };
}

/**
 * Reads the Portfolio Manager workbook (Setup, Instruments, Transactions, Prices, FX) into app data.
 * Works in the browser and in Node (tests). Only typed inputs are read; the workbook's calculated
 * columns are recalculated by the app.
 */
import type ExcelJS from 'exceljs';
import type { Ccy, FxRate, Instrument, InstrumentKind, Price, Settings, Tx, TxType } from '../types';
import { TX_TYPES } from '../types';
import { parseDate, parseNum } from '../util';
import { DEFAULT_SETTINGS, guessInstrumentDefaults } from '../defaults';

export interface ImportResult {
  settings: Settings;
  instruments: Instrument[];
  transactions: Tx[];
  prices: Price[];
  fx: FxRate[];
  warnings: string[];
}

async function loadExcel(): Promise<typeof ExcelJS> {
  const mod: any = await import('exceljs');
  return (mod.default ?? mod) as typeof ExcelJS;
}

function val(v: unknown): unknown {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as any;
    if ('result' in o) return val(o.result);
    if ('formula' in o || 'sharedFormula' in o) return null;
    if (Array.isArray(o.richText)) return o.richText.map((r: any) => r.text).join('');
    if ('text' in o) return String(o.text);
    return null;
  }
  return v;
}
const s = (v: unknown) => (v == null ? '' : String(v).trim());
const ccy = (v: unknown): Ccy | null => (s(v).toUpperCase() === 'EUR' ? 'EUR' : s(v).toUpperCase() === 'RON' ? 'RON' : null);

/** Finds the header row (within the first 10 rows) that contains all the given titles. Returns column numbers by title. */
function headerMap(ws: ExcelJS.Worksheet, titles: string[]): { row: number; col: Record<string, number> } | null {
  for (let r = 1; r <= 10; r++) {
    const col: Record<string, number> = {};
    ws.getRow(r).eachCell((c, n) => {
      const t = s(val(c.value)).toLowerCase();
      if (t && !(t in col)) col[t] = n;
    });
    if (titles.every((t) => t.toLowerCase() in col)) return { row: r, col };
  }
  return null;
}

export async function importWorkbook(data: ArrayBuffer): Promise<ImportResult> {
  const Excel = await loadExcel();
  const wb = new Excel.Workbook();
  await wb.xlsx.load(data as any);
  const warnings: string[] = [];
  const sheet = (name: string) => wb.worksheets.find((w) => w.name.toLowerCase() === name.toLowerCase());

  // ---- Setup: label in A, value in B ----
  const settings: Settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  const setup = sheet('Setup');
  if (setup) {
    setup.eachRow((row) => {
      const label = s(val(row.getCell(1).value)).toLowerCase();
      const v = val(row.getCell(2).value);
      if (label.startsWith('tracking start')) settings.trackingStart = parseDate(v) ?? settings.trackingStart;
      else if (label.startsWith('opening eur cash')) settings.openingCash.EUR = parseNum(v) ?? 0;
      else if (label.startsWith('opening ron cash')) settings.openingCash.RON = parseNum(v) ?? 0;
      else if (label.startsWith('warn after stale')) settings.staleDays = parseNum(v) ?? settings.staleDays;
      else if (label.startsWith('eur target per month')) settings.savingsPlan.EUR = parseNum(v) ?? 0;
      else if (label.startsWith('ron target per month')) settings.savingsPlan.RON = parseNum(v) ?? 0;
      else if (label.startsWith('first target month')) settings.savingsPlan.firstMonth = parseDate(v) ?? undefined;
      else if (label.startsWith('last target month')) settings.savingsPlan.lastMonth = parseDate(v) ?? undefined;
    });
  } else warnings.push('No Setup sheet: tracking start and opening cash need to be entered in Settings.');

  // ---- Instruments ----
  const instruments: Instrument[] = [];
  const ins = sheet('Instruments');
  const ih = ins && headerMap(ins, ['Instrument ID', 'Name', 'Kind', 'Price currency']);
  if (ins && ih) {
    for (let r = ih.row + 1; r <= ins.rowCount; r++) {
      const row = ins.getRow(r);
      const g = (t: string) => val(row.getCell(ih.col[t.toLowerCase()] ?? 999).value);
      const id = s(g('Instrument ID'));
      if (!id) continue;
      const kindRaw = s(g('Kind'));
      const kind = (['ETF', 'Fund', 'Stock', 'Bond'].includes(kindRaw) ? kindRaw : 'Other') as InstrumentKind;
      const cur = ccy(g('Price currency'));
      if (!cur) {
        warnings.push(`Instrument ${id}: price currency "${s(g('Price currency'))}" is not EUR or RON; skipped.`);
        continue;
      }
      const start = parseDate(g('Coupon accrual start'));
      const mat = parseDate(g('Maturity date'));
      const cpn = parseNum(g('Annual coupon'));
      const inst: Instrument = {
        id,
        name: s(g('Name')) || id,
        kind,
        currency: cur,
        isin: s(g('ISIN / listing')) || undefined,
        ...guessInstrumentDefaults(id, kind, s(g('Name')))
      };
      if (kind === 'Bond') inst.bond = { accrualStart: start ?? undefined, maturity: mat ?? undefined, coupon: cpn ?? undefined };
      instruments.push(inst);
    }
  } else warnings.push('No Instruments sheet found.');
  const known = new Set(instruments.map((i) => i.id));

  // ---- Transactions ----
  const transactions: Tx[] = [];
  const tws = sheet('Transactions');
  const th = tws && headerMap(tws, ['Date', 'Type', 'Cash currency', 'Amount settled']);
  if (tws && th) {
    for (let r = th.row + 1; r <= tws.rowCount; r++) {
      const row = tws.getRow(r);
      const g = (t: string) => val(row.getCell(th.col[t.toLowerCase()] ?? 999).value);
      const date = parseDate(g('Date'));
      const typeRaw = s(g('Type'));
      if (!date && !typeRaw) continue;
      const type = TX_TYPES.find((t) => t.toLowerCase() === typeRaw.toLowerCase());
      const cur = ccy(g('Cash currency'));
      if (!date || !type || !cur) {
        warnings.push(`Transactions row ${r}: ${!date ? 'no valid date' : !type ? `unknown type "${typeRaw}"` : 'cash currency must be EUR or RON'}; skipped.`);
        continue;
      }
      const amount = parseNum(g('Amount settled')) ?? 0;
      if (type === 'Savings' && !amount) continue; // a month without savings
      const instrumentId = s(g('Instrument ID')) || undefined;
      if (instrumentId && !known.has(instrumentId)) warnings.push(`Transactions row ${r}: instrument ${instrumentId} is not on Instruments.`);
      transactions.push({
        id: `wb-${r}`,
        date,
        type,
        instrumentId,
        currency: cur,
        quantity: parseNum(g('Quantity / face')) ?? undefined,
        amount: Math.abs(amount),
        fxAmountIn: parseNum(g('FX amount in')) ?? undefined,
        fxOverride: parseNum(g('FX override')) ?? undefined,
        memo: s(g('Memo')) || undefined,
        importRef: `Transactions!${r}`
      });
    }
  } else warnings.push('No Transactions sheet found.');

  // ---- Prices: manual table in A:C (Instrument ID, Date, Close / NAV) plus the public ETF closes block ----
  const prices: Price[] = [];
  const pws = sheet('Prices');
  if (pws) {
    const ph = headerMap(pws, ['Instrument ID', 'Date', 'Close / NAV']);
    if (ph) {
      const [ci, cd, cc] = [ph.col['instrument id'], ph.col['date'], ph.col['close / nav']];
      for (let r = ph.row + 1; r <= pws.rowCount; r++) {
        const row = pws.getRow(r);
        const id = s(val(row.getCell(ci).value));
        const d = parseDate(val(row.getCell(cd).value));
        const c = parseNum(val(row.getCell(cc).value));
        if (id && d && c && c > 0) prices.push({ id: `${id}|${d}`, instrumentId: id, date: d, close: c, source: 'workbook' });
      }
      // public series: a row above the headers names the instrument above each "Date" column (EGLN.UK | XLON:EGLN …)
      const idRow = pws.getRow(ph.row - 1);
      const hdr = pws.getRow(ph.row);
      for (let c = cc + 1; c <= pws.columnCount; c++) {
        if (s(val(hdr.getCell(c).value)).toLowerCase() !== 'date') continue;
        const id = s(val(idRow.getCell(c).value));
        if (!known.has(id)) continue;
        for (let r = ph.row + 1; r <= pws.rowCount; r++) {
          const row = pws.getRow(r);
          const d = parseDate(val(row.getCell(c).value));
          const v = parseNum(val(row.getCell(c + 1).value));
          if (d && v && v > 0) prices.push({ id: `${id}|${d}`, instrumentId: id, date: d, close: v, source: 'workbook' });
        }
      }
    }
  }

  // ---- FX: local history in A:B, optional public refresh in F:G ----
  const fxMap = new Map<string, FxRate>();
  const fws = sheet('FX');
  if (fws) {
    const fh = headerMap(fws, ['Date', 'RON per EUR']);
    if (fh) {
      for (const [cd, local] of [
        [6, false],
        [1, true]
      ] as Array<[number, boolean]>) {
        for (let r = fh.row + 1; r <= fws.rowCount; r++) {
          const row = fws.getRow(r);
          const d = parseDate(val(row.getCell(cd).value));
          const v = parseNum(val(row.getCell(cd + 1).value));
          if (d && v && v > 3 && v < 10) fxMap.set(d, { id: d, date: d, rate: v, source: local ? 'workbook' : 'ecb' });
        }
      }
    }
  }

  // de-duplicate prices: workbook rows win over the public block on the same day
  const pm = new Map<string, Price>();
  for (const p of prices) if (!pm.has(p.id) || p.source === 'workbook') pm.set(p.id, p);

  return { settings, instruments, transactions, prices: [...pm.values()], fx: [...fxMap.values()], warnings };
}

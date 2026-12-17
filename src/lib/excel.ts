/** Excel exports, built in the browser with ExcelJS as structured Tables so PivotTables and Power Query can use them. */
import type ExcelJS from 'exceljs';
import type { Portfolio } from './calc/engine';
import type { Ccy, Instrument, Tx } from './types';
import { download, today } from './util';
import { allocation, incomeByYear } from './calc/analytics';
import { keyPeriods } from '../pages/Performance';

async function Excel(): Promise<typeof ExcelJS> {
  const m: any = await import('exceljs');
  return m.default ?? m;
}

function table(wb: ExcelJS.Workbook, sheet: string, name: string, columns: Array<{ name: string; fmt?: string; width?: number }>, rows: unknown[][]) {
  const ws = wb.addWorksheet(sheet);
  ws.addTable({
    name,
    ref: 'A1',
    headerRow: true,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: columns.map((c) => ({ name: c.name, filterButton: true })),
    rows: rows.length ? rows : [columns.map(() => null)]
  });
  columns.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.width ?? Math.max(12, c.name.length + 2);
    if (c.fmt) col.numFmt = c.fmt;
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return ws;
}
const D = (s: string) => new Date(s + 'T00:00:00Z');
const M = '#,##0.00';

function txRows(p: Portfolio, txs: Tx[], ccy: Ccy) {
  return txs.map((t) => {
    const r = p.txRate(t);
    return [D(t.date), t.type, t.instrumentId ?? null, t.currency, t.quantity ?? null, t.amount, t.fxAmountIn ?? null, t.fxOverride ?? null, r, p.conv(t.amount, t.currency, ccy, r), t.memo ?? null];
  });
}
const txCols = (ccy: Ccy) => [
  { name: 'Date', fmt: 'yyyy-mm-dd' },
  { name: 'Type' },
  { name: 'Instrument ID', width: 14 },
  { name: 'Cash currency' },
  { name: 'Quantity / face', fmt: '#,##0.####' },
  { name: 'Amount settled', fmt: M },
  { name: 'FX amount in', fmt: M },
  { name: 'FX override', fmt: '0.0000' },
  { name: 'Rate used', fmt: '0.0000' },
  { name: `Amount ${ccy}`, fmt: M },
  { name: 'Memo', width: 40 }
];

export async function exportTransactions(p: Portfolio, txs: Tx[], ccy: Ccy) {
  const X = await Excel();
  const wb = new X.Workbook();
  table(wb, 'Transactions', 'tblTransactions', txCols(ccy), txRows(p, [...txs].sort((a, b) => (a.date < b.date ? -1 : 1)), ccy));
  download(`Portfolio transactions ${today()}.xlsx`, await wb.xlsx.writeBuffer(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/** Example file for importing prices of several funds: each fund with its latest stored price, so it can be imported as it is. */
export async function importTemplate(p: Portfolio, funds: Instrument[]): Promise<ArrayBuffer> {
  const X = await Excel();
  const wb = new X.Workbook();
  table(
    wb,
    'Prices',
    'ImportPrices',
    [{ name: 'Fund', width: 16 }, { name: 'Date', fmt: 'yyyy-mm-dd', width: 14 }, { name: 'Price', fmt: '#,##0.0000', width: 14 }, { name: 'Currency', width: 12 }],
    funds.map((i) => {
      const q = p.priceOn(i.id, today());
      return [i.id, q ? D(q.date) : null, q?.close ?? null, i.currency];
    })
  );
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
export async function downloadImportTemplate(p: Portfolio, funds: Instrument[]) {
  download('price-import-template.xlsx', await importTemplate(p, funds), XLSX);
}

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function exportEverything(p: Portfolio, ccy: Ccy) {
  download(`Portfolio report ${today()}.xlsx`, await buildReport(p, ccy), XLSX);
}

export async function buildReport(p: Portfolio, ccy: Ccy): Promise<ArrayBuffer> {
  const X = await Excel();
  const wb = new X.Workbook();
  const d = today();
  const v = p.valuation(d, ccy);
  const costs = p.costs(d);
  table(
    wb,
    'Holdings',
    'tblHoldings',
    [{ name: 'Instrument ID', width: 14 }, { name: 'Name', width: 36 }, { name: 'Asset class', width: 18 }, { name: 'Currency' }, { name: 'Units / face', fmt: '#,##0.####' }, { name: 'Price', fmt: '#,##0.0000' }, { name: 'Price date', fmt: 'yyyy-mm-dd' }, { name: 'Accrued', fmt: M }, { name: `Value ${ccy}`, fmt: M }, { name: `Cost ${ccy}`, fmt: M }, { name: `Unrealised ${ccy}`, fmt: M }, { name: `Income ${ccy}`, fmt: M }, { name: 'Weight', fmt: '0.0%' }],
    v.holdings.map((h) => {
      const c = costs.get(h.instrument.id);
      return [h.instrument.id, h.instrument.name, h.instrument.assetClass, h.instrument.currency, h.units, h.quote?.close ?? null, h.quote ? D(h.quote.date) : null, h.accrued, h.value, c?.cost[ccy] ?? 0, (h.value ?? 0) - (c?.cost[ccy] ?? 0), c?.income[ccy] ?? 0, v.total ? (h.value ?? 0) / v.total : 0];
    })
  );
  table(
    wb,
    'Periods',
    'tblPeriods',
    [{ name: 'Period', width: 18 }, { name: 'First day', fmt: 'yyyy-mm-dd' }, { name: 'Last day', fmt: 'yyyy-mm-dd' }, { name: 'Opening', fmt: M }, { name: 'Money added', fmt: M }, { name: 'Closing', fmt: M }, { name: 'Gain', fmt: M }, { name: 'TWR', fmt: '0.00%' }, { name: 'MWR', fmt: '0.00%' }],
    keyPeriods(p, ccy, d).map((r) => [r.name, D(r.first), D(r.last), r.opening, r.netAdded, r.closing, r.gain, r.twr, r.mwr])
  );
  table(
    wb,
    'Allocation',
    'tblAllocation',
    [{ name: 'Asset class', width: 20 }, { name: `Value ${ccy}`, fmt: M }, { name: 'Weight', fmt: '0.0%' }, { name: 'Target', fmt: '0.0%' }, { name: 'Drift', fmt: '0.0%' }],
    allocation(v, 'class', p.settings.targets).map((s) => [s.key, s.value, s.weight, s.target ?? null, s.drift ?? null])
  );
  table(
    wb,
    'Income',
    'tblIncome',
    [{ name: 'Year' }, { name: 'Instrument', width: 16 }, { name: `Income ${ccy}`, fmt: M }],
    incomeByYear(p, ccy).flatMap((y) => [...y.byInstrument].map(([k, val]) => [Number(y.year), k, val]))
  );
  table(wb, 'Transactions', 'tblTransactions', txCols(ccy), txRows(p, p.txs, ccy));
  table(
    wb,
    'Prices',
    'tblPrices',
    [{ name: 'Instrument ID', width: 14 }, { name: 'Date', fmt: 'yyyy-mm-dd' }, { name: 'Close / NAV', fmt: '#,##0.0000' }, { name: 'Source' }],
    p.instruments.flatMap((i) => p.priceSeries(i.id).filter((x) => x.date >= p.start).map((x) => [i.id, D(x.date), x.close, x.source]))
  );
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

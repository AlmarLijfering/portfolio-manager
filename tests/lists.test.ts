import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { importWorkbook } from '../src/lib/import/workbook';
import { Portfolio } from '../src/lib/calc/engine';
import { incomeByYear, savingsPlan } from '../src/lib/calc/analytics';
import { drillRows, type DrillQuery } from '../src/lib/calc/drill';
import { planBulk } from '../src/lib/bulk';
import { monthEnd, sum } from '../src/lib/util';
import type { Tx } from '../src/lib/types';

const FILE = decodeURIComponent(process.env.WORKBOOK ?? new URL('../Portfolio Manager.xlsx', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));

describe.skipIf(!existsSync(FILE))('a clicked figure shows transactions that add up to it', () => {
  const load = async () => {
    const b = readFileSync(FILE);
    return new Portfolio(await importWorkbook(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), { tradePrices: false });
  };
  it('money put in, trades, income and savings, per period, in both currencies', async () => {
    const p = await load();
    for (const ccy of ['EUR', 'RON'] as const) {
      const total = (q: Omit<DrillQuery, 'title'>) => sum(drillRows(p, { title: '', ...q }, ccy).map((r) => r.amount));
      for (const [first, last] of [[p.start, '2026-12-03'], ['2026-01-01', '2026-12-03'], ['2026-05-01', '2026-05-31']]) {
        expect(total({ kind: 'external', first, last })).toBeCloseTo(p.period(first, last, ccy).netAdded, 4);
        for (const i of p.instruments) {
          const r = p.instrumentPeriod(i.id, first, last, ccy);
          expect(total({ kind: 'trades', id: i.id, first, last })).toBeCloseTo(r.bought - r.sold, 4);
          expect(total({ kind: 'income', id: i.id, first, last })).toBeCloseTo(r.income, 4);
        }
      }
      const years = incomeByYear(p, ccy);
      expect(years.length).toBeGreaterThan(0);
      for (const y of years) {
        const span = { first: `${y.year}-01-01`, last: `${y.year}-12-31` };
        expect(total({ kind: 'received', ...span })).toBeCloseTo(y.total, 4);
        for (const [source, v] of y.byInstrument) expect(total({ kind: 'received', source, ...span })).toBeCloseTo(v, 4);
      }
    }
    for (const m of savingsPlan(p, '2026-12-03'))
      for (const c of ['EUR', 'RON'] as const) expect(sum(drillRows(p, { title: '', kind: 'savings', currency: c, first: m.month, last: monthEnd(m.month) }, 'EUR').map((r) => r.amount))).toBeCloseTo(m.actual[c], 4);
  });
});

describe('changing several transactions at once', () => {
  const buy: Tx = { id: '1', date: '2026-01-05', type: 'Buy', currency: 'RON', amount: 100, quantity: 2, instrumentId: 'A', memo: 'x' };
  const save: Tx = { id: '2', date: '2026-01-05', type: 'Savings', currency: 'RON', amount: 50 };
  const fx: Tx = { id: '3', date: '2026-01-05', type: 'FX', currency: 'RON', amount: 50, fxAmountIn: 10 };
  it('changes what fits, skips what would become invalid, and keeps the originals for Undo', () => {
    const r = planBulk([buy, save, fx], { instrumentId: 'B' });
    expect(r.after).toEqual([{ ...buy, instrumentId: 'B' }]);
    expect(r.before).toEqual([buy]);
    expect(sum([...r.skipped.values()])).toBe(2);
  });
  it('never makes a trade without units or instrument, and drops what a type does not use', () => {
    expect(planBulk([save], { type: 'Buy' }).after).toEqual([]);
    expect(planBulk([buy], { type: 'Dividend' }).after[0]).not.toHaveProperty('quantity');
    expect(planBulk([fx], { type: 'Savings' }).after).toEqual([]);
  });
  it('an empty memo or rate removes it; an unchanged row is left out', () => {
    expect(planBulk([{ ...buy, fxOverride: 5 }], { memo: '', fxOverride: null }).after[0]).toEqual({ id: '1', date: '2026-01-05', type: 'Buy', currency: 'RON', amount: 100, quantity: 2, instrumentId: 'A' });
    expect(planBulk([buy], { memo: 'x' }).after).toEqual([]);
  });
});

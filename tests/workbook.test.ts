import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { importWorkbook } from '../src/lib/import/workbook';
import { Portfolio } from '../src/lib/calc/engine';

// The workbook sits next to the app; set WORKBOOK to test another copy.
const FILE = process.env.WORKBOOK ?? new URL('../Portfolio Manager.xlsx', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const has = existsSync(decodeURIComponent(FILE));

describe.skipIf(!has)('Portfolio Manager.xlsx reproduces the workbook', async () => {
  const load = async () => {
    const b = readFileSync(decodeURIComponent(FILE));
    const r = await importWorkbook(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    return { r, p: new Portfolio(r, { tradePrices: false }) };
  };
  // the body of a skipped describe still runs when tests are collected: only read the file when it is there
  const ready = has ? load() : (null as never);

  it('reads every input', async () => {
    const { r } = await ready;
    expect(r.settings.trackingStart).toBe('2024-12-01');
    expect(r.settings.openingCash).toEqual({ EUR: 5420, RON: 230850 });
    expect(r.instruments.map((i) => i.id)).toEqual(['EGLN.UK', 'IBCH.DE', 'IUSE.UK', 'EUDF.DE', 'ROTX.RO', 'ST0001', 'ST0003']);
    expect(r.transactions.length).toBeGreaterThan(100);
    expect(r.prices.filter((p) => p.instrumentId === 'ROTX.RO').length).toBeGreaterThan(5000);
    expect(r.fx.length).toBeGreaterThan(400);
  });

  it('matches Portfolio Overview on 3 Dec 2026', async () => {
    const { p } = await ready;
    const v = p.valuation('2026-12-03', 'EUR');
    expect(v.fx?.date).toBe('2026-11-09');
    expect(v.total).toBeCloseTo(76966.87, 1);
    expect(v.cash.RON).toBeCloseTo(1500, 2);
    expect(v.reserved.RON).toBeCloseTo(1500, 2);
    const h = Object.fromEntries(v.holdings.map((x) => [x.instrument.id, x]));
    expect(h['ROTX.RO'].units).toBeCloseTo(1406.8737, 3);
    expect(h['ST0001'].accrued).toBeCloseTo(7813.42, 1);
    expect(h['ST0003'].accrued).toBeCloseTo(454.47, 1);
    expect(p.valuation('2026-12-03', 'RON').total).toBeCloseTo(411233.96, 0);
  });

  it('matches the Report key periods', async () => {
    const { p } = await ready;
    const all = p.period('2024-12-01', '2026-12-03', 'EUR');
    expect(all.netAdded).toBeCloseTo(62902.7, 1);
    expect(all.gain).toBeCloseTo(14064.16, 1);
    const ytd = p.period('2026-01-01', '2026-12-03', 'EUR');
    expect(ytd.opening).toBeCloseTo(66834.69, 1);
    expect(ytd.gain).toBeCloseTo(5063.25, 1);
    const prev = p.period('2025-01-01', '2025-12-31', 'EUR');
    expect(prev.gain).toBeCloseTo(8867.58, 1);
    expect(prev.savings).toBeCloseTo(6034.14, 1);
    const nov = p.period('2026-11-01', '2026-11-30', 'EUR');
    expect(nov.gain).toBeCloseTo(-1828.36, 1);
    expect(ytd.twr).not.toBeNull();
  });

  it('matches the Fund Overview for the gold ETF', async () => {
    const { p } = await ready;
    const y25 = p.instrumentPeriod('EGLN.UK', '2025-01-01', '2025-12-31', 'EUR');
    expect(y25.profit).toBeCloseTo(1851.88, 1);
    const y26 = p.instrumentPeriod('EGLN.UK', '2026-01-01', '2026-12-03', 'EUR');
    expect(y26.profit).toBeCloseTo(-852.97, 1);
  });
});

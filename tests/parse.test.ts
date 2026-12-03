import { describe, it, expect } from 'vitest';
import { parsePasted, parseEcbCsv, parseYahooChart, parseZfFund } from '../src/lib/prices/parse';
import { parseNum, parseDate } from '../src/lib/util';
import { Portfolio, xirr } from '../src/lib/calc/engine';
import { DEFAULT_SETTINGS } from '../src/lib/defaults';

describe('number and date parsing', () => {
  it('reads Romanian and English numbers', () => {
    expect(parseNum('67,4150')).toBe(67.415);
    expect(parseNum('67,415')).toBe(67.415);
    expect(parseNum('1.234,56')).toBe(1234.56);
    expect(parseNum('1,234.56')).toBe(1234.56);
    expect(parseNum('−50 lei')).toBe(-50);
  });
  it('reads day-first dates', () => {
    expect(parseDate('02.12.2026')).toBe('2026-12-02');
    expect(parseDate('2/12/2026')).toBe('2026-12-02');
    expect(parseDate('2026-12-02')).toBe('2026-12-02');
    expect(parseDate(46358)).toBe('2026-12-02');
  });
});

describe('pasted prices', () => {
  it('takes a table copied from the BT fund page', () => {
    const text = `Data\tValoare titlu\tActiv net\n02.12.2026\t67,4150\t2.520.093.700,12\n01.12.2026\t67,0110\t2.510.000.000,00\n\n`;
    const r = parsePasted(text);
    expect(r.points).toEqual([
      { date: '2026-12-01', close: 67.011 },
      { date: '2026-12-02', close: 67.415 }
    ]);
    expect(r.skipped).toBe(0);
  });
  it('takes CSV and space-separated rows, and counts lines it cannot read', () => {
    const r = parsePasted('2026-11-30,66.9\n2026-11-29 66.5\nhello 12\n');
    expect(r.points.map((p) => p.close)).toEqual([66.5, 66.9]);
    expect(r.skipped).toBe(1);
  });
});

describe('source parsers', () => {
  it('reads the ECB CSV', () => {
    const csv = 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE\nEXR.D.RON.EUR.SP00.A,D,RON,EUR,SP00,A,2026-12-01,5.2414\nEXR.D.RON.EUR.SP00.A,D,RON,EUR,SP00,A,2026-12-02,5.2421';
    expect(parseEcbCsv(csv)).toEqual([
      { date: '2026-12-01', close: 5.2414 },
      { date: '2026-12-02', close: 5.2421 }
    ]);
  });
  it('reads a Yahoo chart answer', () => {
    const j = { chart: { result: [{ meta: { currency: 'EUR', gmtoffset: 0 }, timestamp: [1796198400, 1796284800], indicators: { quote: [{ close: [151.4, null] }] } }] } };
    const r = parseYahooChart(j);
    expect(r.currency).toBe('EUR');
    expect(r.points).toEqual([{ date: '2026-12-02', close: 151.4 }]);
  });
  it('reads the VUAN from a ZF fund page', () => {
    const html = `<div class="fund"><span class="val">67,4150</span> <span>lei</span></div><p>Valoarea unității de fond VUAN din data de 2026-12-02</p><p>Valoare active: 2522.0937 mil.</p>`;
    expect(parseZfFund(html)).toEqual({ date: '2026-12-02', close: 67.415 });
    expect(parseZfFund('<p>nothing here</p>')).toBeNull();
  });
});

describe('engine', () => {
  const base = { ...DEFAULT_SETTINGS, trackingStart: '2026-01-01', openingCash: { EUR: 0, RON: 0 } };
  it('computes XIRR', () => {
    expect(xirr([{ t: 0, v: -100 }, { t: 1, v: 110 }])!).toBeCloseTo(0.1, 6);
  });
  it('uses the NAV implied by a fund buy when nothing is published', () => {
    const p = new Portfolio({
      settings: base,
      instruments: [{ id: 'F', name: 'Fund', kind: 'Fund', assetClass: 'Equity', currency: 'RON', provider: 'manual' }],
      transactions: [
        { id: '1', date: '2026-01-02', type: 'Savings', currency: 'RON', amount: 1000 },
        { id: '2', date: '2026-01-05', type: 'Buy', instrumentId: 'F', currency: 'RON', quantity: 10, amount: 600 }
      ],
      prices: [],
      fx: [{ id: '2026-01-01', date: '2026-01-01', rate: 5, source: 'ecb' }]
    });
    const v = p.valuation('2026-01-10', 'RON');
    expect(v.total).toBeCloseTo(1000, 6);
    expect(v.holdings[0].quote?.source).toBe('trade');
    expect(p.period('2026-01-01', '2026-01-10', 'RON').gain).toBeCloseTo(0, 6);
  });
  it('time-weighted return ignores the timing of new money', () => {
    const p = new Portfolio({
      settings: base,
      instruments: [{ id: 'E', name: 'ETF', kind: 'ETF', assetClass: 'Equity', currency: 'EUR', provider: 'manual' }],
      transactions: [
        { id: '1', date: '2026-01-01', type: 'Savings', currency: 'EUR', amount: 100 },
        { id: '2', date: '2026-01-01', type: 'Buy', instrumentId: 'E', currency: 'EUR', quantity: 1, amount: 100 },
        { id: '3', date: '2026-02-01', type: 'Savings', currency: 'EUR', amount: 200 },
        { id: '4', date: '2026-02-01', type: 'Buy', instrumentId: 'E', currency: 'EUR', quantity: 1, amount: 200 }
      ],
      prices: [
        { id: 'a', instrumentId: 'E', date: '2026-01-01', close: 100, source: 'manual' },
        { id: 'b', instrumentId: 'E', date: '2026-01-31', close: 200, source: 'manual' },
        { id: 'c', instrumentId: 'E', date: '2026-02-01', close: 200, source: 'manual' },
        { id: 'd', instrumentId: 'E', date: '2026-02-28', close: 100, source: 'manual' }
      ],
      fx: [{ id: 'x', date: '2025-12-31', rate: 5, source: 'ecb' }]
    });
    const r = p.period('2026-01-01', '2026-02-28', 'EUR');
    // +100% then −50%: time-weighted 0%, while the money lost 100 of 300
    expect(r.twr!).toBeCloseTo(0, 6);
    expect(r.gain).toBeCloseTo(-100, 6);
    expect(r.mwr!).toBeLessThan(0);
  });
  it('accrues a bond coupon and resets on the anniversary', () => {
    const p = new Portfolio({ settings: base, instruments: [], transactions: [], prices: [], fx: [] });
    const b = { id: 'B', name: 'B', kind: 'Bond' as const, assetClass: 'Government bonds', currency: 'RON' as const, provider: 'par' as const, bond: { accrualStart: '2024-12-07', maturity: '2026-12-07', coupon: 0.079 } };
    expect(100000 * p.accruedPerFace(b, '2026-12-03')).toBeCloseTo(7813.42, 1);
    expect(100000 * p.accruedPerFace(b, '2025-12-07')).toBeCloseTo(0, 6);
    expect(100000 * p.accruedPerFace(b, '2026-12-07')).toBeCloseTo(7900, 6);
  });
});

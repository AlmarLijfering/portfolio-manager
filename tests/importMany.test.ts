import 'fake-indexeddb/auto';
import { beforeEach, describe, it, expect } from 'vitest';
import { db } from '../src/lib/db';
import { applyImports, fileToText, planPoints } from '../src/lib/prices/importFile';
import { parseMany } from '../src/lib/prices/importMany';
import { parsePasted } from '../src/lib/prices/parse';
import { fill, firstVersion, GENERAL_TEMPLATE, helpFor, helpParts, safeUrl } from '../src/lib/prices/help';
import { importTemplate } from '../src/lib/excel';
import { Portfolio } from '../src/lib/calc/engine';
import { DEFAULT_SETTINGS } from '../src/lib/defaults';
import type { Instrument } from '../src/lib/types';

const ROTX: Instrument = { id: 'ROTX.RO', name: 'BT Index Romania ROTX', kind: 'Fund', currency: 'RON', assetClass: 'Romanian equity', provider: 'zf', isin: 'ROFDIN000119' };
const GOLD: Instrument = { id: 'EGLN.UK', name: 'iShares Physical Gold ETC', kind: 'ETF', currency: 'EUR', assetClass: 'Gold', provider: 'yahoo', symbol: 'EGLN.L', isin: 'IE00B4ND3602' };
const NEW: Instrument = { id: 'XYZ', name: 'New fund', kind: 'Fund', currency: 'RON', assetClass: 'Equity', provider: 'manual' };
const ALL = [ROTX, GOLD, NEW];
const brief = (text: string) => {
  const r = parseMany(text, ALL);
  return { error: r.error, funds: r.funds.map((f) => [f.id ?? `?${f.name}`, f.points.map((p) => `${p.date}=${p.close}`).join(' ')]), problems: r.problems };
};

describe('one file with several funds', () => {
  it('reads fund, date and price in any order, by ID, ISIN, name or symbol', () => {
    const r = brief('Koers;Datum;Fonds;Opmerking\n67,4150;02.12.2026;ROTX.RO;x\n66,9;2026-12-01;ROFDIN000119;\n70.10;3/12/2026;egln.l;\n70,2;04.12.2026;iShares Physical Gold ETC;\n');
    expect(r.problems).toEqual([]);
    expect(r.funds).toEqual([
      ['ROTX.RO', '2026-12-02=67.415'],
      ['ROTX.RO', '2026-12-01=66.9'],
      ['EGLN.UK', '2026-12-03=70.1'],
      ['EGLN.UK', '2026-12-04=70.2']
    ]);
  });
  it('reads a grid with one column per fund, and files without a header', () => {
    expect(brief('Date,ROTX.RO,EGLN,Other\n2026-12-01,66.9,70.1,5\n2026-12-02,,70.2,\n').funds).toEqual([
      ['ROTX.RO', '2026-12-01=66.9'],
      ['EGLN.UK', '2026-12-01=70.1 2026-12-02=70.2'],
      ['?Other', '2026-12-01=5']
    ]);
    expect(brief('ROTX.RO;01.12.2026;66,9\nEGLN.UK;01.12.2026;70,1').funds.length).toBe(2);
  });
  it('never guesses: unclear files and lines are reported, not saved', () => {
    expect(brief('Data;Valoare titlu\n01.12.2026;66,9').error).toMatch(/Import file next to that fund/);
    expect(brief('Fund,Date\nROTX.RO,2026-12-01').error).toMatch(/price column/);
    expect(brief('ROTX.RO,2026-12-01,66,9').error).toMatch(/not clear/);
    expect(brief('hello').error).toMatch(/No dates/);
    expect(brief('').error).toMatch(/empty/);
    // a decimal comma in a comma-separated file would otherwise become 67
    const r = brief('Fund,Date,Price\nROTX.RO,2026-12-01,67,4150\nROTX.RO,soon,1\nROTX.RO,2099-01-01,1\nROTX.RO,2026-12-02,abc\nROTX.RO,2026-12-03,"67,5"\n');
    expect(r.funds).toEqual([['ROTX.RO', '2026-12-03=67.5']]);
    expect(r.problems.map((x) => x.line)).toEqual([2, 3, 4, 5]);
  });
  it("can read back the app's own template", async () => {
    const p = new Portfolio({ settings: DEFAULT_SETTINGS, instruments: ALL, transactions: [], prices: [{ id: 'ROTX.RO|2026-12-01', instrumentId: 'ROTX.RO', date: '2026-12-01', close: 66.9, source: 'paste' }, { id: 'EGLN.UK|2026-12-02', instrumentId: 'EGLN.UK', date: '2026-12-02', close: 70.1234, source: 'yahoo' }], fx: [] } as any, { tradePrices: false });
    const r = parseMany(await fileToText(new File([await importTemplate(p, [ROTX, GOLD])], 't.xlsx')), ALL);
    expect(r.problems).toEqual([]);
    expect(r.funds.map((f) => [f.id, f.currency, f.points[0]])).toEqual([
      ['ROTX.RO', 'RON', { date: '2026-12-01', close: 66.9 }],
      ['EGLN.UK', 'EUR', { date: '2026-12-02', close: 70.1234 }]
    ]);
  });
});

describe('saving and undoing an import', () => {
  beforeEach(() => db.prices.clear());
  it('undo puts everything back as it was', async () => {
    const old = [
      { id: 'ROTX.RO|2026-12-01', instrumentId: 'ROTX.RO', date: '2026-12-01', close: 60, source: 'zf' as const },
      { id: 'EGLN.UK|2026-12-01', instrumentId: 'EGLN.UK', date: '2026-12-01', close: 70, source: 'yahoo' as const }
    ];
    await db.prices.bulkPut(old);
    const items = [
      { id: 'ROTX.RO', plan: await planPoints('ROTX.RO', [{ date: '2026-12-01', close: 66 }, { date: '2026-12-02', close: 67 }]) },
      { id: 'EGLN.UK', plan: await planPoints('EGLN.UK', [{ date: '2026-12-01', close: 71 }, { date: '2026-12-02', close: 72 }]) }
    ];
    expect((await applyImports(items, false)).written).toBe(2);
    expect((await db.prices.get('ROTX.RO|2026-12-01'))!.close).toBe(60);
    await db.prices.clear();
    await db.prices.bulkPut(old);
    const r = await applyImports(items, true);
    expect(r.written).toBe(4);
    expect((await db.prices.get('EGLN.UK|2026-12-01'))!.close).toBe(71);
    await r.undo();
    expect((await db.prices.toArray()).sort((a, b) => (a.id < b.id ? 1 : -1))).toEqual(old);
  });
});

describe('help text per fund', () => {
  it('own text wins, then the first version, then the general template', () => {
    expect(firstVersion(ROTX).url).toContain('btassetmanagement.ro');
    expect(firstVersion(GOLD)).toMatchObject({ url: 'https://finance.yahoo.com/quote/EGLN.L/history', column: 4 });
    expect(firstVersion(NEW).steps).toBe(fill(GENERAL_TEMPLATE, NEW));
    expect(firstVersion(NEW).steps).not.toMatch(/[{}]/);
    expect(helpFor(NEW, { importTemplate: 'Get {name}' }).steps).toBe('Get New fund');
    expect(helpFor({ ...ROTX, importHelp: { steps: 'mine' } }).steps).toBe('mine');
  });
  it('makes links only of web addresses', () => {
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl('https://')).toBeUndefined();
    expect(helpParts('Open **this**: https://a.ro/x. Then go')).toEqual([{ text: 'Open ' }, { text: 'this', bold: true }, { text: ': ' }, { text: 'https://a.ro/x', href: 'https://a.ro/x' }, { text: '. Then go' }]);
  });
  it("reads Yahoo's table: month names, Close is the 4th number, dividend lines are skipped", () => {
    const r = parsePasted('Date\tOpen\tHigh\tLow\tClose\tAdj Close\tVolume\nDec 16, 2026\t33.16\t33.33\t32.49\t32.52\t32.52\t322,523\nDec 15, 2026\t0.25 Dividend\nDec 14, 2026 33.49 33.58 32.99 33.15 33.15 666,184\n16 Nov 2026\t1\t2\t3\t30.03', 4);
    expect(r.points).toEqual([
      { date: '2026-11-16', close: 30.03 },
      { date: '2026-12-14', close: 33.15 },
      { date: '2026-12-16', close: 32.52 }
    ]);
  });
});

import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { db } from '../src/lib/db';
import { planImport, applyImport, fileToText } from '../src/lib/prices/importFile';
import { parsePasted } from '../src/lib/prices/parse';
import type { Instrument } from '../src/lib/types';

const ROTX = { id: 'ROTX.RO', name: 'BT Index Romania ROTX', kind: 'Fund', currency: 'RON', assetClass: 'Romanian equity', provider: 'zf' } as Instrument;
const FILE = 'Data;Valoare titlu\n01.12.2026;67,0110\n02.12.2026;67,4150\n03.12.2026;67,9000\n';

describe('price import from a file', () => {
  it('reads comma-separated files too', () => {
    expect(parsePasted('"02.12.2026","67,4150"\n03.12.2026,67.9').points).toEqual([
      { date: '2026-12-02', close: 67.415 },
      { date: '2026-12-03', close: 67.9 }
    ]);
  });

  it('adds missing dates, keeps existing ones unless asked, never deletes', async () => {
    await db.prices.bulkPut([
      { id: 'ROTX.RO|2026-12-01', instrumentId: 'ROTX.RO', date: '2026-12-01', close: 67.011, source: 'workbook' },
      { id: 'ROTX.RO|2026-12-02', instrumentId: 'ROTX.RO', date: '2026-12-02', close: 66, source: 'workbook' },
      { id: 'ROTX.RO|2026-11-30', instrumentId: 'ROTX.RO', date: '2026-11-30', close: 66.5, source: 'workbook' }
    ]);
    const plan = await planImport('ROTX.RO', FILE);
    expect(plan.added.map((x) => x.date)).toEqual(['2026-12-03']);
    expect(plan.same).toBe(1);
    expect(plan.differ.map((x) => [x.date, x.was, x.close])).toEqual([['2026-12-02', 66, 67.415]]);

    expect(await applyImport(ROTX, plan, false)).toBe(1);
    expect((await db.prices.get('ROTX.RO|2026-12-02'))!.close).toBe(66);
    expect(await db.prices.count()).toBe(4);

    expect(await applyImport(ROTX, await planImport('ROTX.RO', FILE), true)).toBe(1);
    expect((await db.prices.get('ROTX.RO|2026-12-02'))!.close).toBe(67.415);
    expect((await db.prices.get('ROTX.RO|2026-11-30'))!.close).toBe(66.5);
    expect(await db.prices.count()).toBe(4);
  });

  it("reads BT's own Excel export (ISO dates as text, NAV first, text columns after it)", async () => {
    const mod: any = await import('exceljs');
    const wb = new (mod.default ?? mod).Workbook();
    const ws = wb.addWorksheet('Worksheet');
    ws.addRow(['Data', 'Valoare titlu', 'Numar Investitori', 'Numar de unitati in circulatie']);
    ws.addRow(['2026-12-15', 66.893, '122,798', '41,963,799.86']);
    ws.addRow(['2026-12-14', 66.791, '122,590', '41,943,463.62']);
    ws.addRow(['2006-01-03', 10, 5, 300210]);
    const text = await fileToText(new File([await wb.xlsx.writeBuffer()], 'download.xlsx'));
    expect(parsePasted(text).points).toEqual([
      { date: '2006-01-03', close: 10 },
      { date: '2026-12-14', close: 66.791 },
      { date: '2026-12-15', close: 66.893 }
    ]);
  });
});

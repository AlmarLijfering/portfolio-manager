import { NEEDS_INSTRUMENT, NEEDS_QTY, type ISODate, type Tx, type TxType } from './types';

export interface BulkChanges {
  type?: TxType;
  instrumentId?: string;
  date?: ISODate;
  /** null = go back to the ECB rate */
  fxOverride?: number | null;
  /** empty = remove */
  memo?: string;
}

const takesInstrument = (t: TxType) => NEEDS_INSTRUMENT.includes(t) || t === 'Fee' || t === 'Tax';

/** Applies the same change to several transactions; rows it would make invalid are left alone, with the reason. */
export function planBulk(txs: Tx[], c: BulkChanges): { before: Tx[]; after: Tx[]; skipped: Map<string, number> } {
  const before: Tx[] = [];
  const after: Tx[] = [];
  const skipped = new Map<string, number>();
  for (const t of txs) {
    const n: Tx = { ...t };
    const skip = (why: string) => skipped.set(why, (skipped.get(why) ?? 0) + 1);
    if (c.type && c.type !== t.type) {
      if (c.type === 'FX' || t.type === 'FX') {
        skip('currency exchanges have two amounts, so change them one by one');
        continue;
      }
      n.type = c.type;
      if (!NEEDS_QTY.includes(c.type)) delete n.quantity;
      if (!takesInstrument(c.type)) delete n.instrumentId;
    }
    if (c.instrumentId) {
      if (!takesInstrument(n.type)) {
        skip(`${n.type} has no instrument`);
        continue;
      }
      n.instrumentId = c.instrumentId;
    }
    if (c.type || c.instrumentId) {
      if (NEEDS_INSTRUMENT.includes(n.type) && !n.instrumentId) {
        skip(`${n.type} needs an instrument`);
        continue;
      }
      if (NEEDS_QTY.includes(n.type) && !n.quantity) {
        skip(`${n.type} needs a number of units`);
        continue;
      }
    }
    if (c.date) n.date = c.date;
    if (c.fxOverride !== undefined) {
      if (c.fxOverride) n.fxOverride = c.fxOverride;
      else delete n.fxOverride;
    }
    if (c.memo !== undefined) {
      if (c.memo.trim()) n.memo = c.memo.trim();
      else delete n.memo;
    }
    if (JSON.stringify(n) === JSON.stringify(t)) continue;
    before.push(t);
    after.push(n);
  }
  return { before, after, skipped };
}

/** The transactions behind a figure, with the same rules and signs the figure itself uses, so the list always adds up to it. */
import type { Portfolio } from './engine';
import { EXTERNAL, INCOME, type Ccy, type ISODate, type Tx } from '../types';

export interface DrillQuery {
  title: string;
  first: ISODate;
  last: ISODate;
  /**
   * external: money put in or taken out · trades: bought − sold · income: income less fees and tax of instruments
   * received: coupons, dividends and interest by source · savings: Savings rows in their own currency · all: everything
   */
  kind: 'external' | 'trades' | 'income' | 'received' | 'savings' | 'all';
  /** One instrument only. */
  id?: string;
  /** received: the source as listed on Income & events. */
  source?: string;
  /** savings: the currency saved. */
  currency?: Ccy;
}
export interface DrillRow {
  t?: Tx;
  date: ISODate;
  label: string;
  amount: number;
}

/** What a transaction does to the cash balance, in `ccy`. */
export function cashEffect(p: Portfolio, t: Tx, ccy: Ccy): number {
  const rate = p.txRate(t);
  const v = p.conv(t.amount, t.currency, ccy, rate) ?? 0;
  switch (t.type) {
    case 'Buy':
    case 'Withdrawal':
    case 'Fee':
    case 'Tax':
      return -v;
    case 'FX':
      return (p.conv(t.fxAmountIn ?? 0, t.currency === 'EUR' ? 'RON' : 'EUR', ccy, rate) ?? 0) - v;
    case 'Opening holding':
    case 'Set aside':
    case 'Release reserve':
      return 0;
    default:
      return v;
  }
}

export const incomeSource = (t: Tx) => t.instrumentId ?? (t.type === 'Interest' ? 'Cash interest' : 'Other');

export function drillRows(p: Portfolio, q: DrillQuery, ccy: Ccy): DrillRow[] {
  const out: DrillRow[] = [];
  if (q.kind === 'external' && p.start >= q.first && p.start <= q.last) {
    const rate = p.fxOn(p.start)?.rate ?? null;
    for (const c of ['EUR', 'RON'] as Ccy[]) {
      const v = p.settings.openingCash[c];
      if (v) out.push({ date: p.start, label: `Opening ${c} cash`, amount: p.conv(v, c, ccy, rate) ?? 0 });
    }
  }
  for (const t of p.txs) {
    // the savings plan also counts months before the tracking start
    if (t.date < q.first || t.date > q.last || (t.date < p.start && q.kind !== 'savings')) continue;
    if (q.id && t.instrumentId !== q.id) continue;
    const v = p.conv(t.amount, t.currency, ccy, p.txRate(t)) ?? 0;
    let amount: number | null = null;
    if (q.kind === 'external' && EXTERNAL.includes(t.type)) amount = t.type === 'Withdrawal' ? -v : v;
    else if (q.kind === 'trades' && t.instrumentId) amount = t.type === 'Buy' || t.type === 'Opening holding' ? v : t.type === 'Sell' || t.type === 'Redemption' ? -v : null;
    else if (q.kind === 'income' && t.instrumentId) amount = INCOME.includes(t.type) ? v : t.type === 'Fee' || t.type === 'Tax' ? -v : null;
    else if (q.kind === 'received' && INCOME.includes(t.type) && (!q.source || incomeSource(t) === q.source)) amount = v;
    else if (q.kind === 'savings' && t.type === 'Savings' && t.currency === q.currency) amount = t.amount;
    else if (q.kind === 'all') amount = cashEffect(p, t, ccy);
    if (amount != null) out.push({ t, date: t.date, label: t.type, amount });
  }
  return out.reverse();
}

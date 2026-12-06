import type { Ccy, ISODate, Instrument, Target } from '../types';
import { INCOME } from '../types';
import { addDays, addMonths, addYears, daysBetween, monthEnd, monthStart, sum, today } from '../util';
import type { Portfolio, Valuation } from './engine';

// ---------- allocation ----------
export interface Slice {
  key: string;
  value: number;
  weight: number;
  target?: number;
  drift?: number;
}

/** The simple split used on the Overview: ETFs, Gold, Bonds, Index funds and Cash. */
export const TYPE_GROUPS = ['ETFs', 'Gold', 'Bonds', 'Index funds', 'Cash'] as const;
export const TYPE_COLOURS: Record<string, string> = { ETFs: '#3c6e91', Gold: '#b8860b', Bonds: '#c8921a', 'Index funds': '#7a3b5e', Cash: '#9aa6a0', Other: '#8a7b6a' };
export function typeGroup(i: Instrument): string {
  if (i.assetClass === 'Gold' || /gold/i.test(i.name)) return 'Gold';
  if (i.kind === 'Bond' || /bond/i.test(i.assetClass)) return 'Bonds';
  if (i.kind === 'Fund') return 'Index funds';
  if (i.kind === 'ETF' || i.kind === 'Stock') return 'ETFs';
  return 'Other';
}

export type AllocBy = 'type' | 'class' | 'instrument' | 'currency';
export function allocation(v: Valuation, by: AllocBy, targets: Target[] = []): Slice[] {
  const m = new Map<string, number>();
  const add = (k: string, x: number) => m.set(k, (m.get(k) ?? 0) + x);
  for (const h of v.holdings) {
    const k = by === 'type' ? typeGroup(h.instrument) : by === 'class' ? h.instrument.assetClass : by === 'instrument' ? h.instrument.id : h.instrument.currency;
    add(k, h.value ?? 0);
  }
  if (Math.abs(v.cashValue) > 0.005) {
    if (by === 'currency') {
      const r = v.fx?.rate ?? 1;
      const conv = (x: number, c: Ccy) => (c === v.ccy ? x : c === 'EUR' ? x * r : x / r);
      add('EUR', conv(v.cash.EUR, 'EUR'));
      add('RON', conv(v.cash.RON, 'RON'));
    } else add('Cash', v.cashValue);
  }
  const total = v.total || 1;
  const tmap = new Map(targets.map((t) => [t.assetClass, t.weight]));
  const keys = new Set([...m.keys(), ...(by === 'class' ? tmap.keys() : [])]);
  return [...keys]
    .map((k) => {
      const value = m.get(k) ?? 0;
      const weight = value / total;
      const target = by === 'class' && targets.length ? tmap.get(k) ?? 0 : undefined;
      return { key: k, value, weight, target, drift: target == null ? undefined : weight - target };
    })
    .sort((a, b) => b.value - a.value);
}

/**
 * Splits new money over asset classes so the portfolio moves toward the target weights without selling:
 * the most underweight classes are topped up first, and anything left over follows the targets.
 */
export function splitNewMoney(slices: Slice[], total: number, amount: number): Array<{ key: string; amount: number; after: number }> {
  const withT = slices.filter((s) => (s.target ?? 0) > 0);
  if (!withT.length || amount <= 0) return [];
  const newTotal = total + amount;
  const gaps = withT.map((s) => ({ key: s.key, gap: Math.max(0, s.target! * newTotal - s.value), s }));
  const gapSum = sum(gaps.map((g) => g.gap));
  const tSum = sum(withT.map((s) => s.target!));
  return gaps.map((g) => {
    const a = gapSum >= amount ? (amount * g.gap) / gapSum : g.gap + ((amount - gapSum) * g.s.target!) / tSum;
    return { key: g.key, amount: a, after: (g.s.value + a) / newTotal };
  });
}

// ---------- events ----------
export interface Event {
  date: ISODate;
  kind: 'coupon' | 'maturity' | 'savings';
  instrumentId?: string;
  title: string;
  amount: number;
  ccy: Ccy;
  /** already recorded in the ledger */
  done?: boolean;
}

/** Bond coupons and maturities, and the monthly savings targets, from `from` for `months` months. */
export function upcoming(p: Portfolio, from: ISODate, months = 12): Event[] {
  const until = addMonths(from, months);
  const out: Event[] = [];
  const units = p.positions(from).units;
  for (const i of p.instruments) {
    const b = i.bond;
    const face = units.get(i.id) ?? 0;
    if (i.kind !== 'Bond' || !b?.accrualStart || !b.maturity || !b.coupon || face <= 0) continue;
    for (let n = 1; ; n++) {
      const d = addYears(b.accrualStart, n);
      if (d > b.maturity || d > until) break;
      if (d < from) continue;
      const paid = p.txs.some((t) => t.type === 'Coupon' && t.instrumentId === i.id && Math.abs(daysBetween(t.date, d)) <= 10);
      out.push({ date: d, kind: 'coupon', instrumentId: i.id, title: `${i.name} coupon`, amount: face * b.coupon, ccy: i.currency, done: paid });
    }
    if (b.maturity >= from && b.maturity <= until) out.push({ date: b.maturity, kind: 'maturity', instrumentId: i.id, title: `${i.name} matures: principal back`, amount: face, ccy: i.currency });
  }
  const sp = p.settings.savingsPlan;
  if (sp.firstMonth && (sp.EUR || sp.RON)) {
    for (let d = monthStart(addMonths(from, 1)); d <= until; d = addMonths(d, 1)) {
      if (d < monthStart(sp.firstMonth) || (sp.lastMonth && d > monthEnd(sp.lastMonth))) continue;
      for (const c of ['EUR', 'RON'] as Ccy[]) if (sp[c]) out.push({ date: d, kind: 'savings', title: `Savings target (${c})`, amount: sp[c], ccy: c });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

// ---------- savings plan ----------
export interface PlanMonth {
  month: ISODate; // first of month
  target: Record<Ccy, number>;
  actual: Record<Ccy, number>;
}
export function savingsPlan(p: Portfolio, upTo: ISODate = today()): PlanMonth[] {
  const sp = p.settings.savingsPlan;
  if (!sp.firstMonth) return [];
  const out: PlanMonth[] = [];
  for (let m = monthStart(sp.firstMonth); m <= upTo && (!sp.lastMonth || m <= monthEnd(sp.lastMonth)); m = addMonths(m, 1)) {
    const end = monthEnd(m);
    const actual = { EUR: 0, RON: 0 };
    for (const t of p.txs) if (t.type === 'Savings' && t.date >= m && t.date <= end) actual[t.currency] += t.amount;
    out.push({ month: m, target: { EUR: sp.EUR, RON: sp.RON }, actual });
  }
  return out;
}

// ---------- income ----------
export function incomeByYear(p: Portfolio, ccy: Ccy) {
  const rows = new Map<string, { year: string; byInstrument: Map<string, number>; total: number }>();
  for (const t of p.txs) {
    if (!INCOME.includes(t.type) || t.date < p.start) continue;
    const y = t.date.slice(0, 4);
    let r = rows.get(y);
    if (!r) rows.set(y, (r = { year: y, byInstrument: new Map(), total: 0 }));
    const v = p.conv(t.amount, t.currency, ccy, p.txRate(t)) ?? 0;
    const k = t.instrumentId ?? (t.type === 'Interest' ? 'Cash interest' : 'Other');
    r.byInstrument.set(k, (r.byInstrument.get(k) ?? 0) + v);
    r.total += v;
  }
  return [...rows.values()].sort((a, b) => (a.year < b.year ? -1 : 1));
}

// ---------- history for charts ----------
export function history(p: Portfolio, ccy: Ccy, first: ISODate, last: ISODate, step: 'week' | 'month') {
  const pts: Array<{ date: ISODate; value: number; invested: number }> = [];
  let d = step === 'month' ? monthEnd(first) : first;
  let added = 0;
  let prev = addDays(first, -1);
  added = sum(p.externalFlows(p.start, prev, ccy).map((f) => f.amount));
  const push = (x: ISODate) => {
    added += sum(p.externalFlows(addDays(prev, 1), x, ccy).map((f) => f.amount));
    prev = x;
    pts.push({ date: x, value: p.valuation(x, ccy).total, invested: added });
  };
  while (d < last) {
    push(d);
    d = step === 'month' ? monthEnd(addMonths(monthStart(d), 1)) : addDays(d, 7);
  }
  push(last);
  return pts;
}

// ---------- data health ----------
export interface Health {
  level: 'bad' | 'warn';
  text: string;
  to?: string;
}
export function health(p: Portfolio, v: Valuation): Health[] {
  const out: Health[] = [];
  const fx = p.latestFx();
  if (!fx) out.push({ level: 'bad', text: 'No EUR/RON rates loaded', to: '/prices' });
  else if (daysBetween(fx.date, v.date) > 5) out.push({ level: 'warn', text: `Latest EUR/RON rate is from ${fx.date} (${daysBetween(fx.date, v.date)} days old)`, to: '/prices' });
  for (const h of v.holdings) {
    if (!h.quote) out.push({ level: 'bad', text: `${h.instrument.id}: no price, so it is left out of the total`, to: '/prices' });
    else if (h.stale) out.push({ level: 'warn', text: `${h.instrument.id}: latest price is from ${h.quote.date}`, to: '/prices' });
    else if (h.quote.source === 'trade') out.push({ level: 'warn', text: `${h.instrument.id}: valued at the NAV of your last trade (${h.quote.date}); add the published NAV`, to: '/prices' });
    const b = h.instrument.bond;
    if (h.instrument.kind === 'Bond' && (!b?.accrualStart || !b?.maturity || !b?.coupon)) out.push({ level: 'warn', text: `${h.instrument.id}: bond terms incomplete, carried at par without accrued interest`, to: '/instruments' });
    if (h.instrument.kind === 'Bond' && b?.maturity && b.maturity < v.date) out.push({ level: 'bad', text: `${h.instrument.id} matured on ${b.maturity}: record the Redemption and final Coupon`, to: '/transactions' });
  }
  for (const c of ['EUR', 'RON'] as Ccy[]) {
    if (v.cash[c] < -0.005) out.push({ level: 'bad', text: `${c} cash is negative: a deposit or FX row is probably missing`, to: '/transactions' });
    if (v.reserved[c] > v.cash[c] + 0.005) out.push({ level: 'warn', text: `Reserved ${c} is more than the ${c} cash held`, to: '/transactions' });
  }
  return out;
}

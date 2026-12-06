/**
 * The portfolio model. Pure functions over the stored data, no I/O.
 *
 * Rules follow the Portfolio Manager workbook:
 * - Every amount converts with the ECB RON-per-EUR rate on or before its date, unless the row has an FX override.
 * - Holdings are valued with the latest close or NAV on or before the valuation date.
 * - Bonds are carried at par plus coupon accrued since the last anniversary (actual/365), when their terms are complete.
 * - Opening cash and opening holdings are the initial capital, added on the tracking start date.
 * - Gain for a period = closing wealth − opening wealth − net money added in the period.
 */
import type { Ccy, FxRate, Instrument, ISODate, Price, Settings, Tx } from '../types';
import { EXTERNAL, INCOME, SOURCE_RANK } from '../types';
import { addDays, addYears, daysBetween, sum } from '../util';

export interface Data {
  settings: Settings;
  instruments: Instrument[];
  transactions: Tx[];
  prices: Price[];
  fx: FxRate[];
}

export interface Quote {
  close: number;
  date: ISODate;
  source: Price['source'];
}

export interface HoldingValue {
  instrument: Instrument;
  units: number;
  quote: Quote | null;
  /** value in the instrument's own currency, accrued interest included */
  valueLocal: number | null;
  accrued: number;
  value: number | null; // in the requested currency
  stale: boolean;
}

export interface Valuation {
  date: ISODate;
  ccy: Ccy;
  fx: { rate: number; date: ISODate } | null;
  cash: Record<Ccy, number>;
  reserved: Record<Ccy, number>;
  cashValue: number;
  holdings: HoldingValue[];
  investedValue: number;
  total: number;
  /** false when a price or rate is missing, so the total is incomplete */
  complete: boolean;
  issues: string[];
}

export interface PeriodResult {
  first: ISODate;
  last: ISODate;
  opening: number;
  netAdded: number;
  savings: number;
  closing: number;
  change: number;
  gain: number;
  /** time-weighted return over the period (not annualised) */
  twr: number | null;
  /** money-weighted return (XIRR) over the period: annualised when the period is a year or longer */
  mwr: number | null;
  mwrAnnualised: boolean;
  complete: boolean;
}

export interface CostRow {
  instrumentId: string;
  units: number;
  /** remaining cost of the units still held, per currency */
  cost: Record<Ccy, number>;
  realised: Record<Ccy, number>;
  income: Record<Ccy, number>;
  bought: Record<Ccy, number>;
  sold: Record<Ccy, number>;
  firstBuy?: ISODate;
}

const zero = (): Record<Ccy, number> => ({ EUR: 0, RON: 0 });

/** Latest entry on or before date in a date-sorted array. */
function lastOnOrBefore<T extends { date: ISODate }>(xs: T[], date: ISODate): T | null {
  let lo = 0,
    hi = xs.length - 1,
    best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid].date <= date) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best >= 0 ? xs[best] : null;
}

export class Portfolio {
  readonly settings: Settings;
  readonly instruments: Instrument[];
  readonly byId: Map<string, Instrument>;
  readonly txs: Tx[];
  private fxs: FxRate[];
  private priceIdx = new Map<string, Price[]>();

  /**
   * `tradePrices`: a fund buy or sell in the fund's own currency reveals the NAV it was dealt at
   * (amount ÷ units). It is used as a price for that day only when no published NAV exists, which
   * keeps funds like BT Index Romania ROTX valued even when the NAV feed is unavailable.
   */
  constructor(d: Data, opts: { tradePrices?: boolean } = {}) {
    this.settings = d.settings;
    this.instruments = d.instruments;
    this.byId = new Map(d.instruments.map((i) => [i.id, i]));
    this.txs = [...d.transactions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    this.fxs = [...d.fx].filter((r) => r.rate > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
    const implied: Price[] = [];
    if (opts.tradePrices !== false)
      for (const t of this.txs) {
        const i = t.instrumentId ? this.byId.get(t.instrumentId) : undefined;
        if (i?.kind === 'Fund' && (t.type === 'Buy' || t.type === 'Sell') && t.currency === i.currency && t.quantity && t.amount)
          implied.push({ id: `${i.id}|${t.date}`, instrumentId: i.id, date: t.date, close: t.amount / t.quantity, source: 'trade' });
      }
    // one price per instrument and day: the highest-ranked source wins
    const best = new Map<string, Price>();
    for (const p of [...implied, ...d.prices]) {
      if (!(p.close > 0)) continue;
      const k = p.instrumentId + '|' + p.date;
      const cur = best.get(k);
      if (!cur || SOURCE_RANK[p.source] > SOURCE_RANK[cur.source]) best.set(k, p);
    }
    for (const p of best.values()) {
      const arr = this.priceIdx.get(p.instrumentId) ?? [];
      arr.push(p);
      this.priceIdx.set(p.instrumentId, arr);
    }
    for (const arr of this.priceIdx.values()) arr.sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  get start(): ISODate {
    return this.settings.trackingStart;
  }

  // ---------- rates and prices ----------
  fxOn(date: ISODate): { rate: number; date: ISODate } | null {
    const r = lastOnOrBefore(this.fxs, date);
    return r ? { rate: r.rate, date: r.date } : null;
  }
  /** Every stored EUR/RON rate, oldest first. */
  fxSeries(): FxRate[] {
    return this.fxs;
  }
  latestFx() {
    return this.fxs.length ? this.fxs[this.fxs.length - 1] : null;
  }
  /** Rate used to translate a transaction: its override, else the ECB rate on or before its date. */
  txRate(t: Tx): number | null {
    return t.fxOverride && t.fxOverride > 0 ? t.fxOverride : this.fxOn(t.date)?.rate ?? null;
  }
  priceOn(instrumentId: string, date: ISODate): Quote | null {
    const p = lastOnOrBefore(this.priceIdx.get(instrumentId) ?? [], date);
    return p ? { close: p.close, date: p.date, source: p.source } : null;
  }
  priceSeries(instrumentId: string): Price[] {
    return this.priceIdx.get(instrumentId) ?? [];
  }
  conv(v: number, from: Ccy, to: Ccy, rate: number | null): number | null {
    if (from === to) return v;
    if (!rate) return null;
    return from === 'EUR' ? v * rate : v / rate;
  }

  // ---------- positions ----------
  /** Units per instrument and cash per currency after everything dated on or before `date`. */
  positions(date: ISODate) {
    const units = new Map<string, number>();
    const cash = { ...this.settings.openingCash } as Record<Ccy, number>;
    const reserved = zero();
    if (date < this.start) return { units, cash: zero(), reserved };
    for (const t of this.txs) {
      if (t.date > date) break;
      if (t.date < this.start) continue;
      const q = t.quantity ?? 0;
      const add = (id: string | undefined, n: number) => id && units.set(id, (units.get(id) ?? 0) + n);
      switch (t.type) {
        case 'Savings':
        case 'Deposit':
        case 'Dividend':
        case 'Coupon':
        case 'Interest':
          cash[t.currency] += t.amount;
          break;
        case 'Withdrawal':
        case 'Fee':
        case 'Tax':
          cash[t.currency] -= t.amount;
          break;
        case 'Buy':
          cash[t.currency] -= t.amount;
          add(t.instrumentId, q);
          break;
        case 'Opening holding':
          add(t.instrumentId, q);
          break;
        case 'Sell':
        case 'Redemption':
          cash[t.currency] += t.amount;
          add(t.instrumentId, -q);
          break;
        case 'FX': {
          cash[t.currency] -= t.amount;
          const other: Ccy = t.currency === 'EUR' ? 'RON' : 'EUR';
          cash[other] += t.fxAmountIn ?? 0;
          break;
        }
        case 'Set aside':
          reserved[t.currency] += t.amount;
          break;
        case 'Release reserve':
          reserved[t.currency] -= t.amount;
          break;
      }
    }
    for (const [k, v] of units) if (Math.abs(v) < 1e-9) units.delete(k);
    return { units, cash, reserved };
  }

  /** Coupon accrued on a bond on `date`, per unit of face (fraction of face). */
  accruedPerFace(i: Instrument, date: ISODate): number {
    const b = i.bond;
    if (!b?.accrualStart || !b.maturity || !b.coupon || date < b.accrualStart) return 0;
    const end = date > b.maturity ? b.maturity : date;
    let anniv = b.accrualStart;
    let n = 1;
    while (addYears(b.accrualStart, n) <= end && addYears(b.accrualStart, n) < b.maturity) anniv = addYears(b.accrualStart, n++);
    return (b.coupon * daysBetween(anniv, end)) / 365;
  }

  isStale(q: Quote | null, date: ISODate): boolean {
    return !!q && daysBetween(q.date, date) > this.settings.staleDays;
  }

  valuation(date: ISODate, ccy: Ccy): Valuation {
    const { units, cash, reserved } = this.positions(date);
    const fx = this.fxOn(date);
    const issues: string[] = [];
    let complete = true;
    const rate = fx?.rate ?? null;
    const needFx = cash.EUR !== 0 || [...units.keys()].some((id) => this.byId.get(id)?.currency !== ccy);
    if (!fx && needFx && date >= this.start) {
      complete = false;
      issues.push('No EUR/RON rate on or before this date');
    }
    const holdings: HoldingValue[] = [];
    for (const [id, u] of units) {
      const inst = this.byId.get(id);
      if (!inst) {
        issues.push(`Unknown instrument ${id}`);
        complete = false;
        continue;
      }
      let q: Quote | null;
      let accrued = 0;
      if (inst.kind === 'Bond' && (inst.provider === 'par' || !this.priceIdx.has(id))) {
        q = { close: 1, date, source: 'manual' };
        accrued = u * this.accruedPerFace(inst, date);
      } else q = this.priceOn(id, date);
      if (!q) {
        complete = false;
        issues.push(`No price for ${id} on or before ${date}`);
      }
      const valueLocal = q ? u * q.close + accrued : null;
      const value = valueLocal == null ? null : this.conv(valueLocal, inst.currency, ccy, rate);
      if (value == null && valueLocal != null) complete = false;
      const stale = inst.kind !== 'Bond' && this.isStale(q, date);
      if (stale) issues.push(`${id} price is ${daysBetween(q!.date, date)} days old`);
      if (u < -1e-9) issues.push(`${id} has negative units`);
      holdings.push({ instrument: inst, units: u, quote: q, valueLocal, accrued, value, stale });
    }
    for (const c of ['EUR', 'RON'] as Ccy[]) if (cash[c] < -0.005) issues.push(`${c} cash is negative (${cash[c].toFixed(2)})`);
    const cashValue = (this.conv(cash.EUR, 'EUR', ccy, rate) ?? 0) + (this.conv(cash.RON, 'RON', ccy, rate) ?? 0);
    const investedValue = sum(holdings.map((h) => h.value ?? 0));
    return { date, ccy, fx, cash, reserved, cashValue, holdings, investedValue, total: cashValue + investedValue, complete, issues };
  }

  /** Money that entered or left from outside, in `ccy`, dated first..last inclusive. The opening cash counts on the tracking start. */
  externalFlows(first: ISODate, last: ISODate, ccy: Ccy): Array<{ date: ISODate; amount: number; savings: boolean }> {
    const out: Array<{ date: ISODate; amount: number; savings: boolean }> = [];
    if (this.start >= first && this.start <= last) {
      const r = this.fxOn(this.start)?.rate ?? null;
      const v = (this.conv(this.settings.openingCash.EUR, 'EUR', ccy, r) ?? 0) + (this.conv(this.settings.openingCash.RON, 'RON', ccy, r) ?? 0);
      if (v) out.push({ date: this.start, amount: v, savings: false });
    }
    for (const t of this.txs) {
      if (t.date < first || t.date < this.start) continue;
      if (t.date > last) break;
      if (!EXTERNAL.includes(t.type)) continue;
      const v = this.conv(t.amount, t.currency, ccy, this.txRate(t)) ?? 0;
      out.push({ date: t.date, amount: t.type === 'Withdrawal' ? -v : v, savings: t.type === 'Savings' });
    }
    return out;
  }

  period(first: ISODate, last: ISODate, ccy: Ccy): PeriodResult {
    const openV = this.valuation(addDays(first, -1), ccy);
    const closeV = this.valuation(last, ccy);
    const flows = this.externalFlows(first, last, ccy);
    const netAdded = sum(flows.map((f) => f.amount));
    const savings = sum(flows.filter((f) => f.savings).map((f) => f.amount));
    const opening = openV.total;
    const closing = closeV.total;
    return {
      first,
      last,
      opening,
      netAdded,
      savings,
      closing,
      change: closing - opening,
      gain: closing - opening - netAdded,
      twr: this.twr(first, last, ccy, flows, opening, closing),
      ...this.mwr(first, last, flows, opening, closing),
      complete: openV.complete && closeV.complete
    };
  }

  /** Time-weighted return: the portfolio is revalued the day before each external flow, which is assumed at the start of its day. */
  private twr(first: ISODate, last: ISODate, ccy: Ccy, flows: Array<{ date: ISODate; amount: number }>, opening: number, closing: number): number | null {
    const byDay = new Map<ISODate, number>();
    for (const f of flows) byDay.set(f.date, (byDay.get(f.date) ?? 0) + f.amount);
    let growth = 1;
    let start = opening;
    for (const d of [...byDay.keys()].sort()) {
      const before = d === first ? opening : this.valuation(addDays(d, -1), ccy).total;
      if (start > 0) growth *= before / start;
      start = before + byDay.get(d)!;
    }
    if (start > 0) growth *= closing / start;
    else if (growth === 1) return null;
    return growth - 1;
  }

  private mwr(first: ISODate, last: ISODate, flows: Array<{ date: ISODate; amount: number }>, opening: number, closing: number) {
    const cf: Array<{ t: number; v: number }> = [];
    if (opening) cf.push({ t: 0, v: -opening });
    for (const f of flows) cf.push({ t: daysBetween(first, f.date) / 365, v: -f.amount });
    const T = (daysBetween(first, last) + 1) / 365;
    cf.push({ t: T, v: closing });
    const r = xirr(cf);
    if (r == null) return { mwr: null, mwrAnnualised: false };
    if (T >= 1) return { mwr: r, mwrAnnualised: true };
    return { mwr: Math.pow(1 + r, T) - 1, mwrAnnualised: false };
  }

  // ---------- cost basis, realised gains and income per instrument ----------
  /** Average-cost basis, kept in both currencies at each transaction's own rate. */
  costs(upTo: ISODate, from?: ISODate): Map<string, CostRow> {
    const rows = new Map<string, CostRow>();
    const row = (id: string) => {
      let r = rows.get(id);
      if (!r) rows.set(id, (r = { instrumentId: id, units: 0, cost: zero(), realised: zero(), income: zero(), bought: zero(), sold: zero() }));
      return r;
    };
    for (const t of this.txs) {
      if (t.date > upTo) break;
      if (t.date < this.start || !t.instrumentId) continue;
      const inPeriod = !from || t.date >= from;
      const rate = this.txRate(t);
      const both = (v: number) => ({ EUR: this.conv(v, t.currency, 'EUR', rate) ?? 0, RON: this.conv(v, t.currency, 'RON', rate) ?? 0 });
      const r = row(t.instrumentId);
      const q = t.quantity ?? 0;
      if (t.type === 'Buy' || t.type === 'Opening holding') {
        const v = both(t.amount);
        r.units += q;
        r.cost.EUR += v.EUR;
        r.cost.RON += v.RON;
        if (inPeriod) {
          r.bought.EUR += v.EUR;
          r.bought.RON += v.RON;
        }
        r.firstBuy ??= t.date;
      } else if (t.type === 'Sell' || t.type === 'Redemption') {
        const v = both(t.amount);
        const share = r.units > 0 ? Math.min(1, q / r.units) : 0;
        for (const c of ['EUR', 'RON'] as Ccy[]) {
          const removed = r.cost[c] * share;
          r.cost[c] -= removed;
          if (inPeriod) {
            r.realised[c] += v[c] - removed;
            r.sold[c] += v[c];
          }
        }
        r.units -= q;
      } else if (INCOME.includes(t.type) || t.type === 'Fee' || t.type === 'Tax') {
        if (!inPeriod) continue;
        const v = both(t.amount);
        const s = INCOME.includes(t.type) ? 1 : -1;
        r.income.EUR += s * v.EUR;
        r.income.RON += s * v.RON;
      }
    }
    return rows;
  }

  /** Profit of one instrument over a period, as in the workbook's Fund Overview: end value − start value − (bought − sold) + income. */
  instrumentPeriod(id: string, first: ISODate, last: ISODate, ccy: Ccy) {
    const hv = (d: ISODate) => this.valuation(d, ccy).holdings.find((h) => h.instrument.id === id)?.value ?? 0;
    const startV = hv(addDays(first, -1));
    const endV = hv(last);
    const c = this.costs(last, first).get(id);
    const bought = c?.bought[ccy] ?? 0;
    const sold = c?.sold[ccy] ?? 0;
    const income = c?.income[ccy] ?? 0;
    const profit = endV - startV - (bought - sold) + income;
    const base = startV + bought;
    return { startV, endV, bought, sold, income, profit, pct: base > 0 ? profit / base : null };
  }
}

/** Solve Σ v·(1+r)^(−t) = 0. Returns null when there is no sign change. */
export function xirr(cf: Array<{ t: number; v: number }>): number | null {
  if (!cf.some((c) => c.v > 0) || !cf.some((c) => c.v < 0)) return null;
  const f = (r: number) => sum(cf.map((c) => c.v / Math.pow(1 + r, c.t)));
  let lo = -0.9999,
    hi = 10;
  let flo = f(lo),
    fhi = f(hi);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.abs(fm) < 1e-9) return mid;
    if (fm * flo < 0) {
      hi = mid;
      fhi = fm;
    } else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

/** ISO date "YYYY-MM-DD" */
export type ISODate = string;
/** The app works in two reporting currencies, as the workbook does. */
export type Ccy = 'EUR' | 'RON';
export const CCYS: Ccy[] = ['EUR', 'RON'];

export type InstrumentKind = 'ETF' | 'Fund' | 'Stock' | 'Bond' | 'Other';

/** Where prices for an instrument come from. Manual and pasted prices always win over automatic ones. */
export type QuoteProvider = 'yahoo' | 'zf' | 'manual' | 'par';

export interface BondTerms {
  /** First day interest accrues (issue / settlement date). */
  accrualStart?: ISODate;
  maturity?: ISODate;
  /** Annual coupon rate as a fraction, e.g. 0.079 */
  coupon?: number;
}

/** How to get a price file for one fund: shown when importing, edited under Settings → Import help. */
export interface ImportHelp {
  url?: string;
  /** One step per line; **bold** and web addresses work, "Note:" lines go below the steps. */
  steps: string;
  /** Which number after the date is the price (1 = first). */
  column?: number;
}

export interface Instrument {
  id: string; // the workbook's Instrument ID, e.g. IBCH.DE, ROTX.RO, ST0001
  name: string;
  kind: InstrumentKind;
  /** Asset class used for allocation and targets, e.g. "Global equity", "Gold". */
  assetClass: string;
  /** Currency the price is quoted in. */
  currency: Ccy;
  isin?: string;
  provider: QuoteProvider;
  /** Symbol for the provider: Yahoo ticker (IUSE.L) or the ZF fund page slug. */
  symbol?: string;
  bond?: BondTerms;
  archived?: boolean;
  notes?: string;
  /** The user's own import help; absent = the app's first version. */
  importHelp?: ImportHelp;
}

export type TxType =
  | 'Savings' // new money from salary into the portfolio
  | 'Deposit' // other money in
  | 'Withdrawal' // money leaving the portfolio
  | 'Opening holding' // units already held when tracking starts (counts as initial capital)
  | 'Buy'
  | 'Sell'
  | 'Dividend'
  | 'Coupon'
  | 'Interest'
  | 'Fee'
  | 'Tax'
  | 'FX' // currency exchange inside the portfolio
  | 'Set aside' // earmark tracked cash for a future buy
  | 'Release reserve'
  | 'Redemption'; // bond principal repaid

export const TX_TYPES: TxType[] = ['Savings', 'Deposit', 'Withdrawal', 'Opening holding', 'Buy', 'Sell', 'Dividend', 'Coupon', 'Interest', 'Fee', 'Tax', 'FX', 'Set aside', 'Release reserve', 'Redemption'];
export const NEEDS_INSTRUMENT: TxType[] = ['Opening holding', 'Buy', 'Sell', 'Dividend', 'Coupon', 'Redemption'];
export const NEEDS_QTY: TxType[] = ['Opening holding', 'Buy', 'Sell', 'Redemption'];
/** Money that enters or leaves the portfolio from outside: the "net added" in performance. */
export const EXTERNAL: TxType[] = ['Savings', 'Deposit', 'Withdrawal', 'Opening holding'];
export const INCOME: TxType[] = ['Dividend', 'Coupon', 'Interest'];

export interface Tx {
  id: string;
  date: ISODate;
  type: TxType;
  instrumentId?: string;
  /** Currency of the cash that moved. */
  currency: Ccy;
  /** Units (or bond face) bought, sold, redeemed or held. */
  quantity?: number;
  /** Cash actually debited or credited, fees included, always positive. */
  amount: number;
  /** FX only: amount received in the other currency. */
  fxAmountIn?: number;
  /** Locks the RON-per-EUR rate for this row instead of the ECB rate on the date. */
  fxOverride?: number;
  memo?: string;
  /** Workbook row it came from, so re-importing does not duplicate it. */
  importRef?: string;
}

export type PriceSource = 'manual' | 'paste' | 'workbook' | 'yahoo' | 'zf' | 'trade';
/** Higher wins when two sources give a price for the same instrument and day. */
export const SOURCE_RANK: Record<PriceSource, number> = { manual: 6, paste: 5, workbook: 4, zf: 3, yahoo: 3, trade: 1 };

export interface Price {
  id: string; // `${instrumentId}|${date}`
  instrumentId: string;
  date: ISODate;
  close: number;
  source: PriceSource;
}

export interface FxRate {
  id: string; // date
  date: ISODate;
  /** RON per 1 EUR */
  rate: number;
  source: 'ecb' | 'workbook' | 'manual';
}

export interface Target {
  assetClass: string;
  /** fraction 0..1 */
  weight: number;
}

export interface Settings {
  id: 'main';
  trackingStart: ISODate;
  openingCash: Record<Ccy, number>;
  reportCcy: Ccy;
  staleDays: number;
  savingsPlan: { EUR: number; RON: number; firstMonth?: ISODate; lastMonth?: ISODate };
  targets: Target[];
  /** Band around the target before a holding counts as off-target, as a fraction (0.05 = 5 points). */
  driftBand: number;
  /** Address of the price helper (Cloudflare Worker), stored per device too. */
  priceHelperUrl?: string;
  /** Save a readable Excel report to OneDrive after a sync. On unless set to false. */
  excelReport?: boolean;
  /** The user's own general import help, for funds without a text of their own. */
  importTemplate?: string;
  lastRefreshAt?: string;
  lastRefreshLog?: string[];
}

export interface Snapshot {
  app: 'portfolio-manager';
  version: 1;
  savedAt: string;
  settings: Settings;
  instruments: Instrument[];
  transactions: Tx[];
  prices: Price[];
  fx: FxRate[];
}

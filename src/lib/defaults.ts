import type { Instrument, InstrumentKind, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  trackingStart: '2024-12-01',
  openingCash: { EUR: 0, RON: 0 },
  reportCcy: 'EUR',
  staleDays: 31,
  savingsPlan: { EUR: 0, RON: 0 },
  targets: [],
  driftBand: 0.05
};

/** Known listings: asset class and where to fetch prices. Anything else gets a sensible guess the user can change. */
const KNOWN: Record<string, Pick<Instrument, 'assetClass' | 'provider' | 'symbol'>> = {
  'EGLN.UK': { assetClass: 'Gold', provider: 'yahoo', symbol: 'EGLN.L' },
  'IBCH.DE': { assetClass: 'Global equity', provider: 'yahoo', symbol: 'IBCH.DE' },
  'IUSE.UK': { assetClass: 'US equity', provider: 'yahoo', symbol: 'IUSE.L' },
  'EUDF.DE': { assetClass: 'Thematic equity', provider: 'yahoo', symbol: 'EUDF.DE' },
  'ROTX.RO': { assetClass: 'Romanian equity', provider: 'zf', symbol: 'fonduri-de-actiuni/bt-index-romania-rotx-4613395-fond' }
};

export function guessInstrumentDefaults(id: string, kind: InstrumentKind, name = ''): Pick<Instrument, 'assetClass' | 'provider' | 'symbol'> {
  if (KNOWN[id]) return { ...KNOWN[id] };
  if (kind === 'Bond') return { assetClass: 'Government bonds', provider: 'par' };
  if (/gold/i.test(name)) return { assetClass: 'Gold', provider: 'yahoo', symbol: yahooSymbol(id) };
  if (kind === 'Fund') return { assetClass: 'Equity', provider: 'manual' };
  return { assetClass: 'Equity', provider: 'yahoo', symbol: yahooSymbol(id) };
}

/** Workbook IDs use .UK for London; Yahoo uses .L. Xetra stays .DE. */
export function yahooSymbol(id: string): string {
  return id.replace(/\.UK$/i, '.L');
}

export const ASSET_CLASSES = ['Global equity', 'US equity', 'European equity', 'Romanian equity', 'Emerging markets equity', 'Thematic equity', 'Equity', 'Government bonds', 'Corporate bonds', 'Gold', 'Real estate', 'Cash', 'Other'];

/** Colours for allocation charts, stable per asset class. */
export const CLASS_COLOURS: Record<string, string> = {
  'Global equity': '#2f6b4f',
  'US equity': '#3c6e91',
  'European equity': '#5b8fb0',
  'Romanian equity': '#7a3b5e',
  'Emerging markets equity': '#a0607f',
  'Thematic equity': '#7fb89a',
  Equity: '#4f7f69',
  'Government bonds': '#c8921a',
  'Corporate bonds': '#ddb562',
  Gold: '#b8860b',
  'Real estate': '#8a7b6a',
  Cash: '#9aa6a0',
  Other: '#6d7a85'
};
const SPARE = ['#2f6b4f', '#3c6e91', '#7a3b5e', '#c8921a', '#7fb89a', '#5b8fb0', '#a0607f', '#8a7b6a'];
export function classColour(c: string, i = 0): string {
  return CLASS_COLOURS[c] ?? SPARE[i % SPARE.length];
}

const FUND_COLOURS = ['#3c6e91', '#c8921a', '#2f6b4f', '#8a4f9e', '#b5523b', '#4a8c8c', '#6b5e4a', '#d16d9e'];
/** One colour per instrument, the same on every chart that compares funds. */
export function fundColour(instruments: Instrument[], id: string): string {
  return FUND_COLOURS[Math.max(0, instruments.findIndex((i) => i.id === id)) % FUND_COLOURS.length];
}

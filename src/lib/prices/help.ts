/**
 * "How do I get the price file for this fund?": the help shown when you import prices for one fund.
 * Own text (Settings → Import help) wins; otherwise the first version below; otherwise the general template.
 */
import type { ImportHelp, Instrument, Settings } from '../types';

/** BT's fund page (its "Istoric valoare titlu" button saves the whole NAV history as Excel). */
export const ROTX_PAGE = 'https://www.btassetmanagement.ro/bt-index-romania-rotx';
export const yahooPage = (symbol: string) => `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/history`;

/** For funds without a help text of their own. {name}, {id}, {isin} and {currency} are filled in per fund. */
export const GENERAL_TEMPLATE = `Open the page of {name} on the website of the fund manager, or search for {isin}.
Look for **Historical prices**, **NAV history** or **Performance** and choose the longest period.
Download it as Excel (.xlsx) or CSV. Is there no download button? Copy the table into an empty Excel file and save that.
Check that the prices are in {currency} and that it is the price per unit, not the total assets of the fund.
Choose the file below. Do the values look wrong? Change the number column: 1 is the first number after the date.`;

const yahooSteps = (note: string) => `Normally you do not need this: with the price helper on, **Refresh now** gets these prices from Yahoo.
Open the source page above and choose the period at the top of the table.
Select the rows of the table with your mouse and copy them.
Paste them into an empty Excel file, save it and choose it below. Or close this window and use **Paste history**, without a file.
Keep the number column at 4: the numbers are Open, High, Low, **Close**. Leave out the row of today while the market is open.${note}`;

const ROTX_STEPS = `Open the source page above.
Go to **Performanță** (menu on the left) and scroll to the end of that section.
Press **Istoric valoare titlu**. Your browser saves an Excel file, usually called download.xlsx. Not **Istoric activ net**: that is the total assets of the fund.
Choose that file below and keep the number column at 1 (Valoare titlu).`;

/** Issuer pages, looked up on 17 Dec 2026. */
const ISSUER: Record<string, string> = {
  'EGLN.UK': '\nNote: the fund manager publishes the official value in USD, so do not import that one: https://www.ishares.com/uk/individual/en/products/258441/ishares-physical-gold-etc',
  'IBCH.DE': '\nNote: page of the fund manager, where this ETF is called IWDE: https://www.ishares.com/uk/individual/en/products/251891/ishares-msci-world-eur-hedged-ucits-etf',
  'IUSE.UK': '\nNote: page of the fund manager: https://www.ishares.com/uk/individual/en/products/251903/IUSE',
  'EUDF.DE': '\nNote: page of the fund manager, where this ETF is called WDEF: https://www.wisdomtree.eu/en-gb/etfs/thematic/wdef---wisdomtree-europe-defence-ucits-etf---eur-acc'
};

export const isRotx = (i?: Instrument) => !!i && (i.id === 'ROTX.RO' || /BT Index Romania/i.test(i.name));

type Tpl = Pick<Settings, 'importTemplate'>;

/** The app's own text for a fund, before any change by the user. */
export function firstVersion(i: Instrument, settings?: Tpl): ImportHelp {
  if (isRotx(i)) return { url: ROTX_PAGE, steps: ROTX_STEPS, column: 1 };
  if (i.provider === 'yahoo' && i.symbol) return { url: yahooPage(i.symbol), steps: yahooSteps(ISSUER[i.id] ?? ''), column: 4 };
  return { url: i.provider === 'zf' && i.symbol ? `https://www.zf.ro/fonduri-mutuale/${i.symbol}` : undefined, steps: fill(settings?.importTemplate ?? GENERAL_TEMPLATE, i), column: 1 };
}

export const helpFor = (i: Instrument, settings?: Tpl): ImportHelp => i.importHelp ?? firstVersion(i, settings);

export function fill(text: string, i: Instrument): string {
  const v: Record<string, string> = { name: i.name, id: i.id, isin: i.isin || i.id, currency: i.currency };
  return text.replace(/\{(name|id|isin|currency)\}/g, (_, k) => v[k]);
}

/** Only web addresses become links: help text syncs between devices, so anything else stays text. */
export const safeUrl = (u?: string): string | undefined => {
  const t = u?.trim();
  if (!t || !/^https?:\/\/[^\s]+$/i.test(t)) return undefined;
  try {
    new URL(t);
    return t;
  } catch {
    return undefined;
  }
};

export type HelpPart = { text: string; bold?: boolean; href?: string };
/** One line of help: **bold** and web addresses. */
export function helpParts(line: string): HelpPart[] {
  return line
    .split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]*[^\s).,;])/)
    .filter(Boolean)
    .map((s) => (/^\*\*[^*]+\*\*$/.test(s) ? { text: s.slice(2, -2), bold: true } : safeUrl(s) ? { text: s, href: s } : { text: s }));
}

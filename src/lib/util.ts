import type { ISODate } from './types';

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// ---------- numbers ----------
const nf = new Map<string, Intl.NumberFormat>();
function fmt(min: number, max: number) {
  const k = `${min}-${max}`;
  let f = nf.get(k);
  if (!f) nf.set(k, (f = new Intl.NumberFormat('en-GB', { minimumFractionDigits: min, maximumFractionDigits: max })));
  return f;
}
export function fmtMoney(v: number, opts: { sign?: boolean; compact?: boolean; dp?: number } = {}): string {
  if (!Number.isFinite(v)) return '–';
  const dp = opts.dp ?? (opts.compact ? 0 : 2);
  const s = fmt(dp, dp).format(Math.abs(v));
  const neg = v < 0 && Number(s.replace(/,/g, '')) !== 0;
  return `${neg ? '−' : opts.sign && v > 0 ? '+' : ''}${s}`;
}
export function fmtQty(v: number): string {
  return fmt(0, 4).format(v);
}
export function fmtPct(v: number | null | undefined, opts: { sign?: boolean; dp?: number } = {}): string {
  if (v == null || !Number.isFinite(v)) return '–';
  const s = fmt(opts.dp ?? 1, opts.dp ?? 1).format(Math.abs(v * 100));
  return `${v < 0 ? '−' : opts.sign && v > 0 ? '+' : ''}${s}%`;
}
/** Parse typed or pasted numbers: "1.234,56", "1,234.56", "67,4150", "-50", "50 lei". */
export function parseNum(input: unknown): number | null {
  if (typeof input === 'number') return Number.isFinite(input) ? input : null;
  let s = String(input ?? '').trim().replace(/−/g, '-').replace(/[^\d,.\-+]/g, '');
  if (!s || !/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  // A lone comma is always the decimal mark: Romanian NAVs look like "67,4150" or "67,415".
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
export const round = (v: number, dp = 2) => Math.round(v * 10 ** dp) / 10 ** dp;
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ---------- dates ----------
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date): ISODate => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = (): ISODate => isoDate(new Date());
export function parseISO(d: ISODate): Date {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(y, m - 1, dd);
}
export function addDays(d: ISODate, n: number): ISODate {
  const x = parseISO(d);
  x.setDate(x.getDate() + n);
  return isoDate(x);
}
export function addMonths(d: ISODate, n: number): ISODate {
  const x = parseISO(d);
  const day = x.getDate();
  x.setDate(1);
  x.setMonth(x.getMonth() + n);
  const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  x.setDate(Math.min(day, last));
  return isoDate(x);
}
export const addYears = (d: ISODate, n: number) => addMonths(d, 12 * n);
export const monthStart = (d: ISODate) => d.slice(0, 7) + '-01';
export function monthEnd(d: ISODate): ISODate {
  const [y, m] = d.split('-').map(Number);
  return `${d.slice(0, 7)}-${pad(new Date(y, m, 0).getDate())}`;
}
export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000);
}
export function fmtDate(d: ISODate | undefined, withYear = true): string {
  if (!d) return '–';
  const x = parseISO(d);
  return `${x.getDate()} ${MONTHS[x.getMonth()]}${withYear ? ' ' + x.getFullYear() : ''}`;
}
export const monthLabel = (d: ISODate) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** Accepts 2026-12-02, 02.12.2026, 02/12/2026, 2.12.26, Excel serials and Date objects. Day-first for slashes and dots. */
export function parseDate(v: unknown): ISODate | null {
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (+m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > 31) return null;
    return `${y}-${pad(+m[2])}-${pad(+m[1])}`;
  }
  // "Dec 17, 2026" (Yahoo) and "17 Dec 2026", "17/Dec/2026" (iShares)
  const us = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})\b/);
  const eu = us ? null : s.match(/^(\d{1,2})[ /-]([A-Za-z]{3,9})\.?[ /-](\d{4})\b/);
  const [mon, day, year] = us ? [us[1], us[2], us[3]] : eu ? [eu[2], eu[1], eu[3]] : ['', '', ''];
  const mi = mon ? MONTHS.findIndex((x) => mon.toLowerCase().startsWith(x.toLowerCase())) : -1;
  if (mi >= 0 && +day >= 1 && +day <= 31) return `${year}-${pad(mi + 1)}-${pad(+day)}`;
  return null;
}

export function cx(...xs: Array<string | false | null | undefined>) {
  return xs.filter(Boolean).join(' ');
}
export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

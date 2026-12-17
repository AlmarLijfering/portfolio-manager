// The side menu, set up per device: which pages, in what order, in which sections, with what
// names and icons, which ones go in the phone bar, and the page the app opens on.
import { useEffect, useState } from 'react';

export interface MenuItemDef {
  id: string;
  to: string;
  label: string;
  icon: string;
  desc: string;
  /** Where the page lives in the app, used to group the "add a page" list. */
  area: 'daily' | 'setup' | 'data' | 'device';
  fixed?: boolean; // cannot be removed (Settings, so the setup stays reachable)
}

export const MENU_ITEMS: MenuItemDef[] = [
  { id: 'overview', to: '/', label: 'Overview', icon: 'home', desc: 'Value, gain and what needs attention', area: 'daily' },
  { id: 'holdings', to: '/holdings', label: 'Holdings', icon: 'layers', desc: 'What you own, its cost and its gain', area: 'daily' },
  { id: 'transactions', to: '/transactions', label: 'Transactions', icon: 'list', desc: 'Search, filter and edit everything', area: 'daily' },
  { id: 'performance', to: '/performance', label: 'Performance', icon: 'forecast', desc: 'Returns per month and year, per fund', area: 'daily' },
  { id: 'allocation', to: '/allocation', label: 'Allocation', icon: 'pie', desc: 'Your mix against your targets', area: 'daily' },
  { id: 'income', to: '/income', label: 'Income & events', icon: 'calendar', desc: 'Coupons, maturities and the savings plan', area: 'daily' },
  { id: 'history', to: '/history', label: 'Price history', icon: 'chart', desc: 'Price charts with your buys and sells', area: 'daily' },
  { id: 'prices', to: '/prices', label: 'Prices & FX', icon: 'refresh', desc: 'Refresh, type or import prices', area: 'data' },
  { id: 'instruments', to: '/instruments', label: 'Instruments', icon: 'tag', desc: 'Funds, ETFs and bonds you follow', area: 'setup' },
  { id: 'start', to: '/settings/start', label: 'Starting point', icon: 'home', desc: 'Tracking start, opening cash, price warning', area: 'setup' },
  { id: 'savings', to: '/settings/savings', label: 'Savings plan', icon: 'coins', desc: 'What you plan to add each month', area: 'setup' },
  { id: 'import-help', to: '/settings/import-help', label: 'Import help', icon: 'upload', desc: 'Where to get the price file of each fund', area: 'setup' },
  { id: 'sync', to: '/settings/sync', label: 'OneDrive sync', icon: 'cloud', desc: 'Devices, who has access, backups, Excel report', area: 'setup' },
  { id: 'data', to: '/settings/data', label: 'Backup & export', icon: 'download', desc: 'Backup, restore, Excel, erase this device', area: 'data' },
  { id: 'helper', to: '/settings/helper', label: 'Price helper', icon: 'refresh', desc: 'Automatic ETF and fund prices', area: 'device' },
  { id: 'menu', to: '/settings/menu', label: 'Menu setup', icon: 'edit', desc: 'Pages, order, phone bar and start page', area: 'device' },
  { id: 'settings', to: '/settings', label: 'Settings', icon: 'settings', desc: 'Everything to set up, in one place', area: 'device', fixed: true }
];

/** Icons you can pick for a menu item. */
export const MENU_ICONS = ['home', 'layers', 'list', 'forecast', 'pie', 'calendar', 'chart', 'refresh', 'tag', 'coins', 'scale', 'cloud', 'download', 'upload', 'user', 'lock', 'edit', 'settings'];

export type MenuRow =
  | { kind: 'page'; id: string; label?: string; icon?: string }
  | { kind: 'section'; id: string; label?: string };

export interface MenuConfig {
  v: 1;
  rows: MenuRow[];
  start: string; // page id the app opens on
  bar: string[] | null; // pages in the phone bar (max 3); null = the standard ones
}

export const PHONE_BAR_MAX = 3;

const page = (id: string): MenuRow => ({ kind: 'page', id });
export const newSectionId = () => 's' + Math.random().toString(36).slice(2, 8);

export const DEFAULT_MENU: MenuConfig = {
  v: 1,
  rows: ['overview', 'holdings', 'transactions', 'performance', 'allocation', 'income'].map(page).concat([{ kind: 'section', id: 'lower' }, ...['history', 'prices', 'instruments', 'settings'].map(page)]),
  start: 'overview',
  bar: null
};

const KEY = 'pm.menu';
const EVENT = 'pm-menu';
const known = new Map(MENU_ITEMS.map((i) => [i.id, i]));

const STANDARD_BAR = ['overview', 'holdings', 'performance'];
export const defaultMenu = (): MenuConfig => JSON.parse(JSON.stringify(DEFAULT_MENU));

/** Saved setup, repaired: unknown or doubled pages dropped, Settings always present, start page valid. */
export function loadMenu(): MenuConfig {
  let raw: any = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {}
  const c: MenuConfig = raw?.v === 1 && Array.isArray(raw.rows) ? raw : defaultMenu();
  const seen = new Set<string>();
  const rows = (c.rows ?? []).filter((r) => {
    if (r.kind === 'section') return !!r.id && !seen.has('§' + r.id) && seen.add('§' + r.id);
    return known.has(r.id) && !seen.has(r.id) && !!seen.add(r.id);
  });
  if (!rows.some((r) => r.kind === 'page' && r.id === 'settings')) rows.push(page('settings'));
  const pages = rows.filter((r) => r.kind === 'page').map((r) => r.id);
  const start = pages.includes(c.start) ? c.start : pages.includes('overview') ? 'overview' : pages[0];
  const bar = c.bar ? c.bar.filter((id) => pages.includes(id) && id !== 'settings').slice(0, PHONE_BAR_MAX) : null;
  return { v: 1, rows, start, bar };
}

export function saveMenu(c: MenuConfig | null) {
  try {
    if (c) localStorage.setItem(KEY, JSON.stringify(c));
    else localStorage.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

export interface MenuEntry extends MenuItemDef {
  name: string; // label to show
}
export interface MenuGroup {
  id: string;
  label?: string; // section heading; none = just a line
  items: MenuEntry[];
}
export interface ResolvedMenu {
  groups: MenuGroup[];
  visible: MenuEntry[]; // all shown, in order
  start: MenuEntry;
  bar: MenuEntry[]; // phone bar
}

export function entryFor(r: Extract<MenuRow, { kind: 'page' }>): MenuEntry {
  const def = known.get(r.id)!;
  return { ...def, icon: r.icon || def.icon, name: r.label?.trim() || def.label };
}

export function resolveMenu(c: MenuConfig): ResolvedMenu {
  const groups: MenuGroup[] = [{ id: 'top', items: [] }];
  for (const r of c.rows) {
    if (r.kind === 'section') groups.push({ id: r.id, label: r.label?.trim() || undefined, items: [] });
    else groups[groups.length - 1].items.push(entryFor(r));
  }
  const visible = groups.flatMap((g) => g.items);
  const start = visible.find((e) => e.id === c.start) ?? visible[0];
  const free = visible.filter((e) => e.id !== 'settings');
  // standard: the usual three, topped up from the menu when one of them was taken out of it
  const std = [...free.filter((e) => STANDARD_BAR.includes(e.id)), ...free.filter((e) => !STANDARD_BAR.includes(e.id))].slice(0, PHONE_BAR_MAX).map((e) => e.id);
  const bar = visible.filter((e) => (c.bar ?? std).includes(e.id));
  return { groups: groups.filter((g) => g.items.length || g.label), visible, start, bar };
}

export function useMenu(): ResolvedMenu {
  const [c, setC] = useState(loadMenu);
  useEffect(() => {
    const h = () => setC(loadMenu());
    window.addEventListener(EVENT, h);
    window.addEventListener('storage', h);
    return () => {
      window.removeEventListener(EVENT, h);
      window.removeEventListener('storage', h);
    };
  }, []);
  return resolveMenu(c);
}

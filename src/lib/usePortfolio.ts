import { createContext, useContext, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSettings } from './db';
import { Portfolio } from './calc/engine';
import type { Ccy, Settings } from './types';

export interface Ctx {
  p: Portfolio;
  settings: Settings;
  ccy: Ccy;
  empty: boolean;
}

export function useLivePortfolio(): Ctx | undefined {
  const data = useLiveQuery(async () => {
    const [settings, instruments, transactions, prices, fx, started] = await Promise.all([getSettings(), db.instruments.toArray(), db.transactions.toArray(), db.prices.toArray(), db.fx.toArray(), db.settings.get('main')]);
    return { settings, instruments, transactions, prices, fx, started: !!started };
  }, []);
  return useMemo(() => {
    if (!data) return undefined;
    const p = new Portfolio(data);
    return { p, settings: data.settings, ccy: data.settings.reportCcy, empty: !data.started && data.instruments.length === 0 && data.transactions.length === 0 };
  }, [data]);
}

export const PortfolioCtx = createContext<Ctx>(null as any);
export const usePortfolio = () => useContext(PortfolioCtx);

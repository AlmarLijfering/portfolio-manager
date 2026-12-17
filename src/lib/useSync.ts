import { useEffect, useSyncExternalStore } from 'react';
import { local, onLocalEdit } from './db';
import { initSync, refreshPending, setPublisher, status, subscribe, syncNow } from './sync/sync';

export function useSyncStatus() {
  useSyncExternalStore(subscribe, () => status.version);
  return status;
}

/** How often to look for changes from other devices while the app is open (minutes, 0 = only on open and return). Per device. */
export const CHECK_OPTIONS: Array<[number, string]> = [[0, 'Only when I open or return to the app'], [1, 'Every minute'], [5, 'Every 5 minutes'], [15, 'Every 15 minutes'], [30, 'Every 30 minutes']];
export function checkEvery(): number {
  const v = Number(local.get('checkEvery') ?? '5');
  return CHECK_OPTIONS.some(([n]) => n === v) ? v : 5;
}
export const setCheckEvery = (n: number) => local.set('checkEvery', String(n));

/** Sync when the app opens, every few minutes while it is open, when it comes back to the foreground or online, and a few seconds after each edit. */
export function useAutoSync() {
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      if (status.state.location && (status.phase === 'idle' || status.phase === 'error' || status.phase === 'offline')) void syncNow();
    };
    // loaded only when a report is due: the Excel library is large
    setPublisher(async () => (await import('./publish')).reportBlob());
    initSync().then(() => refreshPending()).then(go);
    let count: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(t);
      t = setTimeout(go, 4000);
      clearTimeout(count);
      count = setTimeout(() => void refreshPending(), 500);
    };
    const vis = () => document.visibilityState === 'visible' && go();
    const tick = setInterval(() => {
      const every = checkEvery();
      if (!every || document.visibilityState !== 'visible') return;
      const last = Date.parse(status.state.lastSyncAt ?? '') || 0;
      if (Date.now() - last >= every * 60_000 - 5_000) go();
    }, 30_000);
    const off = onLocalEdit(later);
    window.addEventListener('online', go);
    document.addEventListener('visibilitychange', vis);
    return () => {
      off();
      clearTimeout(t);
      clearTimeout(count);
      clearInterval(tick);
      window.removeEventListener('online', go);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
}

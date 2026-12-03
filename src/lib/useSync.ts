import { useEffect, useSyncExternalStore } from 'react';
import { onLocalEdit } from './db';
import { initSync, status, subscribe, syncNow } from './sync/sync';

export function useSyncStatus() {
  useSyncExternalStore(subscribe, () => status.version);
  return status;
}

/** Sync when the app opens, when it comes back to the foreground or online, and a few seconds after each edit. */
export function useAutoSync() {
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      if (status.state.location && (status.phase === 'idle' || status.phase === 'error' || status.phase === 'offline')) void syncNow();
    };
    initSync().then(go);
    const later = () => {
      clearTimeout(t);
      t = setTimeout(go, 4000);
    };
    const vis = () => document.visibilityState === 'visible' && go();
    const off = onLocalEdit(later);
    window.addEventListener('online', go);
    document.addEventListener('visibilitychange', vis);
    return () => {
      off();
      clearTimeout(t);
      window.removeEventListener('online', go);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
}

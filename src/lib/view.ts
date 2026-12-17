import { useState } from 'react';
import { local } from './db';

/**
 * How you last looked at a page (chosen funds, months or years, order), kept on this device.
 * `ok` guards against a saved value that no longer makes sense; `start` wins for this visit only.
 */
export function useViewPref<T>(key: string, initial: T, opts: { ok?: (v: T) => boolean; start?: T } = {}): [T, (v: T | ((old: T) => T)) => void] {
  const [v, setV] = useState<T>(() => {
    if (opts.start !== undefined) return opts.start;
    try {
      const saved = JSON.parse(local.get('view.' + key) ?? 'null');
      if (saved != null && typeof saved === typeof initial && Array.isArray(saved) === Array.isArray(initial) && (!opts.ok || opts.ok(saved))) return saved;
    } catch {}
    return initial;
  });
  const set = (x: T | ((old: T) => T)) => {
    const next = typeof x === 'function' ? (x as (old: T) => T)(v) : x;
    setV(next);
    local.set('view.' + key, JSON.stringify(next));
  };
  return [v, set];
}
export const oneOf =
  <T,>(...xs: T[]) =>
  (v: T) =>
    xs.includes(v);

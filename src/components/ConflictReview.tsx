import { useEffect, useState } from 'react';
import { resolveConflict } from '../lib/sync/sync';
import type { Conflict } from '../lib/sync/merge';
import { useSyncStatus } from '../lib/useSync';
import { Modal } from './ui';

const TABLE: Record<Conflict['table'], string> = { transactions: 'Transaction', instruments: 'Instrument', prices: 'Price', fx: 'EUR/RON rate', settings: 'Settings' };
const FIELD: Record<string, string> = {
  instrumentId: 'instrument', quantity: 'units', fxAmountIn: 'amount received', fxOverride: 'fixed rate', assetClass: 'asset class', openingCash: 'opening cash', trackingStart: 'tracking start',
  staleDays: 'price warning (days)', savingsPlan: 'savings plan', driftBand: 'target band', priceHelperUrl: 'price helper', excelReport: 'Excel report', kind: 'kind', importRef: 'workbook row'
};
const show = (v: any): string => (v == null || v === '' ? 'empty' : Array.isArray(v) ? v.map(show).join('; ') : typeof v === 'object' ? Object.values(v).map(show).join(' / ') : String(v));
const title = (c: Conflict) => {
  const r = c.mine ?? c.theirs ?? {};
  if (c.table === 'transactions') return [r.date, r.type, r.instrumentId, r.amount != null ? `${r.amount} ${r.currency}` : ''].filter(Boolean).join(' · ');
  if (c.table === 'prices') return `${r.instrumentId} · ${r.date}`;
  if (c.table === 'instruments') return r.name ?? c.id;
  return c.table === 'fx' ? c.id : '';
};
/** Only the fields that differ, so the choice is easy to see. */
function side(c: Conflict, which: 'mine' | 'theirs') {
  const me = c[which];
  const other = which === 'mine' ? c.theirs : c.mine;
  if (!me) return 'deleted';
  if (!other) return 'kept, with changes';
  const keys = [...new Set([...Object.keys(me), ...Object.keys(other)])].filter((k) => k !== 'importRef' && JSON.stringify(me[k]) !== JSON.stringify(other[k]));
  return keys.map((k) => `${FIELD[k] ?? k} ${show(me[k])}`).join(', ');
}

const OPEN = 'pm-review';
export const openConflicts = () => window.dispatchEvent(new Event(OPEN));

/** Shown after a sync when the same item was changed on two devices. */
export function ConflictReview() {
  const s = useSyncStatus();
  const list = s.state.conflicts ?? [];
  const key = list.map((c) => c.table + c.id).join('|');
  const [later, setLater] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const h = () => setLater(null);
    window.addEventListener(OPEN, h);
    return () => window.removeEventListener(OPEN, h);
  }, []);
  if (!list.length || later === key) return null;
  const settle = async (cs: Conflict[], keep: 'mine' | 'theirs') => {
    setBusy(true);
    try {
      for (const c of cs) await resolveConflict(c, keep);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Review overlapping changes"
      wide
      onClose={() => setLater(key)}
      footer={
        <>
          <button className="btn ghost" style={{ marginRight: 'auto' }} onClick={() => setLater(key)}>
            Decide later
          </button>
          {list.length > 1 ? (
            <button className="btn" disabled={busy} onClick={() => settle(list, 'theirs')}>
              Keep all theirs
            </button>
          ) : null}
          <button className="btn primary" disabled={busy} onClick={() => settle(list, 'mine')}>
            {list.length > 1 ? 'Keep all mine' : 'Keep mine'}
          </button>
        </>
      }
    >
      <p className="muted" style={{ marginBottom: 12 }}>
        {list.length === 1 ? 'This item was' : 'These items were'} changed here and on another device since the last sync. Choose which version to keep. Until you do, {list.length === 1 ? 'your version is' : 'your versions are'} used, or the edited one if the other side deleted it.
      </p>
      <div className="list">
        {list.map((c) => (
          <div className="list-row wrap" key={c.table + c.id}>
            <div className="grow" style={{ minWidth: 220 }}>
              <div className="title">{[TABLE[c.table], title(c)].filter(Boolean).join(': ')}</div>
              <div className="meta">Mine: {side(c, 'mine')}</div>
              <div className="meta">Theirs: {side(c, 'theirs')}</div>
            </div>
            <button className="btn sm" disabled={busy} onClick={() => settle([c], 'mine')}>
              Keep mine
            </button>
            <button className="btn sm" disabled={busy} onClick={() => settle([c], 'theirs')}>
              Keep theirs
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}

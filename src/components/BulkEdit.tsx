import { useMemo, useState, type ReactNode } from 'react';
import { db } from '../lib/db';
import { planBulk, type BulkChanges } from '../lib/bulk';
import { TX_TYPES, type Tx, type TxType } from '../lib/types';
import { usePortfolio } from '../lib/usePortfolio';
import { today } from '../lib/util';
import { Confirm, Icon, Modal, NumInput, useToast } from './ui';

const n = (x: number) => `${x} transaction${x === 1 ? '' : 's'}`;

function Toggle({ on, set, label, children }: { on: boolean; set: (v: boolean) => void; label: string; children: ReactNode }) {
  return (
    <div className="bulk-row">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> <b>{label}</b>
      </label>
      <fieldset disabled={!on} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, opacity: on ? 1 : 0.45 }}>
        {children}
      </fieldset>
    </div>
  );
}

/** Change or delete several transactions in one go. Everything can be undone from the message that follows. */
export function BulkEdit({ txs, onClose, onDone }: { txs: Tx[]; onClose: () => void; onDone: () => void }) {
  const { p } = usePortfolio();
  const toast = useToast();
  const [on, setOn] = useState({ type: false, inst: false, date: false, fx: false, memo: false });
  const [type, setType] = useState<TxType>(txs[0].type === 'FX' ? 'Savings' : txs[0].type);
  const [inst, setInst] = useState(txs.find((t) => t.instrumentId)?.instrumentId ?? p.instruments[0]?.id ?? '');
  const [date, setDate] = useState(today());
  const [fx, setFx] = useState<number | null>(null);
  const [memo, setMemo] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const flip = (k: keyof typeof on) => (v: boolean) => setOn((x) => ({ ...x, [k]: v }));

  const plan = useMemo(() => {
    const c: BulkChanges = {
      ...(on.type ? { type } : {}),
      ...(on.inst && inst ? { instrumentId: inst } : {}),
      ...(on.date && date ? { date } : {}),
      ...(on.fx ? { fxOverride: fx } : {}),
      ...(on.memo ? { memo } : {})
    };
    return planBulk(txs, c);
  }, [txs, on, type, inst, date, fx, memo]);

  const undo = (rows: Tx[]) => ({ label: 'Undo', run: () => void db.transactions.bulkPut(rows) });
  const apply = async () => {
    await db.transactions.bulkPut(plan.after);
    toast({ text: `${n(plan.after.length)} changed`, action: undo(plan.before) });
    onDone();
    onClose();
  };
  const removeAll = async () => {
    await db.transactions.bulkDelete(txs.map((t) => t.id));
    toast({ text: `${n(txs.length)} deleted`, action: undo(txs) });
    onDone();
    onClose();
  };

  return (
    <Modal
      title={`Edit ${n(txs.length)}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setConfirmDelete(true)}>
            <Icon name="trash" /> Delete
          </button>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!plan.after.length} onClick={apply}>
            {plan.after.length ? `Change ${plan.after.length}` : 'Nothing to change'}
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="tip">Tick what should become the same on all of them. Amounts are never touched.</p>
        <Toggle on={on.type} set={flip('type')} label="Type">
          <select className="input" value={type} onChange={(e) => setType(e.target.value as TxType)} aria-label="New type">
            {TX_TYPES.filter((t) => t !== 'FX').map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Toggle>
        <Toggle on={on.inst} set={flip('inst')} label="Instrument">
          <select className="input" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="New instrument">
            {p.instruments.map((i) => (
              <option key={i.id} value={i.id}>
                {i.id} · {i.name}
              </option>
            ))}
          </select>
        </Toggle>
        <Toggle on={on.date} set={flip('date')} label="Date">
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="New date" />
        </Toggle>
        <Toggle on={on.fx} set={flip('fx')} label="Fixed EUR/RON rate">
          <NumInput value={fx} onChange={setFx} placeholder="Empty = ECB rate of the day" ariaLabel="RON per EUR" />
        </Toggle>
        <Toggle on={on.memo} set={flip('memo')} label="Memo">
          <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Empty = remove the memo" aria-label="New memo" />
        </Toggle>
        {plan.skipped.size ? (
          <div className="notice">
            {[...plan.skipped].map(([why, k]) => (
              <div key={why}>
                {n(k)} will stay as {k === 1 ? 'it is' : 'they are'}: {why}.
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {confirmDelete ? (
        <Confirm title={`Delete ${n(txs.length)}?`} body="They are removed from the ledger and every figure is recalculated. You can undo this right afterwards." confirm="Delete" danger onClose={() => setConfirmDelete(false)} onYes={removeAll} />
      ) : null}
    </Modal>
  );
}

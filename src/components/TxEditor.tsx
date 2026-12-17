import { useMemo, useState } from 'react';
import { db } from '../lib/db';
import type { Ccy, Tx, TxType } from '../lib/types';
import { NEEDS_INSTRUMENT, NEEDS_QTY, TX_TYPES } from '../lib/types';
import { usePortfolio } from '../lib/usePortfolio';
import { fmtMoney, fmtQty, today, uid } from '../lib/util';
import { Confirm, Field, Icon, Modal, NumInput, useToast } from './ui';

export type TxDraft = Partial<Tx>;

const HELP: Record<TxType, string> = {
  Savings: 'New money from your income into the portfolio. Counts as money you put in.',
  Deposit: 'Other money added from outside (a gift, a transfer from savings). Counts as money you put in.',
  Withdrawal: 'Money that leaves the portfolio. Counts as money taken out.',
  'Opening holding': 'Units you already held on the tracking start. Enter units and their value on that date.',
  Buy: 'Cash actually debited, fees included. Cash currency may differ from the price currency.',
  Sell: 'Cash actually credited after fees.',
  Dividend: 'Net cash received.',
  Coupon: 'Net bond interest received.',
  Interest: 'Interest on cash.',
  Fee: 'A fee charged separately from a trade (custody, account).',
  Tax: 'Tax withheld or paid separately.',
  FX: 'Exchange between EUR and RON: enter what left and what arrived.',
  'Set aside': 'Earmark cash you already hold for a future buy (e.g. the next state bond). Total wealth does not change.',
  'Release reserve': 'Free reserved cash, usually right before the buy it was saved for.',
  Redemption: 'Bond principal repaid at maturity: face in Quantity, cash in Amount. Record the final coupon separately.'
};

export function TxEditor({ draft, onClose }: { draft: TxDraft; onClose: () => void }) {
  const { p } = usePortfolio();
  const toast = useToast();
  const [t, setT] = useState<TxDraft>(() => ({ date: today(), type: 'Buy', currency: 'RON', ...draft }));
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (patch: Partial<Tx>) => setT((x) => ({ ...x, ...patch }));
  const type = t.type as TxType;
  const inst = t.instrumentId ? p.byId.get(t.instrumentId) : undefined;
  const needsInst = NEEDS_INSTRUMENT.includes(type) || (type === 'Fee' && !!t.instrumentId);
  const needsQty = NEEDS_QTY.includes(type);
  const held = useMemo(() => (t.instrumentId && t.date ? p.positions(t.date).units.get(t.instrumentId) ?? 0 : 0), [t.instrumentId, t.date, p]);
  const instruments = p.instruments.filter((i) => !i.archived || i.id === t.instrumentId);

  const errors: string[] = [];
  if (!t.date) errors.push('Pick a date');
  if (NEEDS_INSTRUMENT.includes(type) && !t.instrumentId) errors.push('Pick the instrument');
  if (needsQty && !(t.quantity && t.quantity > 0)) errors.push(inst?.kind === 'Bond' ? 'Enter the face amount' : 'Enter the number of units');
  if (!(t.amount && t.amount > 0)) errors.push('Enter the amount');
  if (type === 'FX' && !(t.fxAmountIn && t.fxAmountIn > 0)) errors.push('Enter the amount received');
  if ((type === 'Sell' || type === 'Redemption') && t.quantity && t.quantity > held + 1e-6 && t.id == null) errors.push(`You hold ${fmtQty(held)} on that date`);

  const rate = t.fxOverride || p.fxOn(t.date || today())?.rate;
  const unitPrice = needsQty && t.quantity && t.amount ? t.amount / t.quantity : null;
  const unitPriceInInst = unitPrice != null && inst && rate ? (t.currency === inst.currency ? unitPrice : t.currency === 'RON' ? unitPrice / rate : unitPrice * rate) : null;

  const save = async (another = false) => {
    if (errors.length) return;
    const row: Tx = {
      id: t.id ?? uid(),
      date: t.date!,
      type,
      instrumentId: needsInst || t.instrumentId ? t.instrumentId || undefined : undefined,
      currency: (t.currency as Ccy) ?? 'RON',
      quantity: needsQty ? t.quantity : undefined,
      amount: Math.abs(t.amount!),
      fxAmountIn: type === 'FX' ? t.fxAmountIn : undefined,
      fxOverride: t.fxOverride || undefined,
      memo: t.memo?.trim() || undefined,
      importRef: t.importRef
    };
    if (!NEEDS_INSTRUMENT.includes(type) && type !== 'Fee' && type !== 'Tax') delete row.instrumentId;
    await db.transactions.put(row);
    toast(t.id ? 'Transaction updated' : 'Transaction added');
    if (another) setT({ date: row.date, type: row.type, currency: row.currency, instrumentId: row.instrumentId });
    else onClose();
  };

  return (
    <Modal
      title={t.id ? 'Edit transaction' : 'Add transaction'}
      onClose={onClose}
      footer={
        <>
          {t.id ? (
            <button className="btn danger" onClick={() => setConfirmDel(true)} style={{ marginRight: 'auto' }}>
              <Icon name="trash" /> Delete
            </button>
          ) : null}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {!t.id ? (
            <button className="btn" disabled={!!errors.length} onClick={() => save(true)}>
              Save and add another
            </button>
          ) : null}
          <button className="btn primary" disabled={!!errors.length} onClick={() => save()}>
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Type">
          <select className="input" value={type} onChange={(e) => set({ type: e.target.value as TxType })}>
            {TX_TYPES.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Date">
          <input className="input" type="date" value={t.date ?? ''} onChange={(e) => set({ date: e.target.value })} />
        </Field>
        <p className="tip full">{HELP[type]}</p>
        {needsInst || type === 'Fee' || type === 'Tax' ? (
          <Field label={NEEDS_INSTRUMENT.includes(type) ? 'Instrument' : 'Instrument (optional)'} className="full">
            <select
              className="input"
              value={t.instrumentId ?? ''}
              onChange={(e) => {
                const i = p.byId.get(e.target.value);
                set({ instrumentId: e.target.value || undefined, ...(i && !t.id ? { currency: i.kind === 'Bond' || i.kind === 'Fund' ? i.currency : t.currency } : {}) });
              }}
            >
              <option value="">{NEEDS_INSTRUMENT.includes(type) ? 'Choose…' : 'None'}</option>
              {instruments.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.id} · {i.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field label={type === 'FX' ? 'Currency that left' : 'Cash currency'}>
          <select className="input" value={t.currency} onChange={(e) => set({ currency: e.target.value as Ccy })}>
            <option>RON</option>
            <option>EUR</option>
          </select>
        </Field>
        <Field label={type === 'FX' ? 'Amount that left' : 'Amount settled'} help={type === 'Buy' ? 'Cash debited, fees included' : undefined}>
          <NumInput value={t.amount} onChange={(v) => set({ amount: v ?? undefined })} placeholder="0.00" />
        </Field>
        {needsQty ? (
          <Field label={inst?.kind === 'Bond' ? 'Face amount' : 'Units'} help={(type === 'Sell' || type === 'Redemption') && t.instrumentId ? `Held on that date: ${fmtQty(held)}` : undefined}>
            <NumInput value={t.quantity} onChange={(v) => set({ quantity: v ?? undefined })} placeholder="0" />
          </Field>
        ) : null}
        {type === 'FX' ? (
          <Field label={`Amount received in ${t.currency === 'EUR' ? 'RON' : 'EUR'}`}>
            <NumInput value={t.fxAmountIn} onChange={(v) => set({ fxAmountIn: v ?? undefined })} placeholder="0.00" />
          </Field>
        ) : null}
        <Field label="FX override (RON per EUR)" help={`Leave empty to use the ECB rate${rate && !t.fxOverride ? ` (${rate})` : ''}`}>
          <NumInput value={t.fxOverride} onChange={(v) => set({ fxOverride: v ?? undefined })} placeholder={rate ? String(rate) : ''} />
        </Field>
        <Field label="Memo" className="full">
          <input className="input" value={t.memo ?? ''} onChange={(e) => set({ memo: e.target.value })} placeholder="Order number, note…" />
        </Field>
      </div>
      {unitPrice != null && inst ? (
        <p className="notice info" style={{ marginTop: 16 }}>
          {inst.kind === 'Bond' ? 'Price per 1 of face' : 'Price per unit'}: <b>{fmtMoney(unitPrice, { dp: 4 })} {t.currency}</b>
          {unitPriceInInst != null && t.currency !== inst.currency ? (
            <>
              {' '}
              ≈ {fmtMoney(unitPriceInInst, { dp: 4 })} {inst.currency}
            </>
          ) : null}
          {(() => {
            const q = p.priceOn(inst.id, t.date || today());
            if (!q || unitPriceInInst == null || inst.kind === 'Bond') return null;
            const diff = unitPriceInInst / q.close - 1;
            return Math.abs(diff) > 0.05 ? <span> · differs {(diff * 100).toFixed(1)}% from the close of {q.date}: check units and amount</span> : null;
          })()}
        </p>
      ) : null}
      {errors.length && (t.amount || t.quantity) ? <p className="muted small" style={{ marginTop: 8 }}>{errors[0]}</p> : null}
      {confirmDel ? (
        <Confirm
          title="Delete this transaction?"
          body="It is removed from the ledger and every figure is recalculated. You can undo this right afterwards."
          confirm="Delete"
          danger
          onClose={() => setConfirmDel(false)}
          onYes={async () => {
            const before = await db.transactions.get(t.id!);
            await db.transactions.delete(t.id!);
            toast({ text: 'Transaction deleted', action: before ? { label: 'Undo', run: () => void db.transactions.put(before) } : undefined });
            onClose();
          }}
        />
      ) : null}
    </Modal>
  );
}

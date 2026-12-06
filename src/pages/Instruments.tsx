import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePortfolio } from '../lib/usePortfolio';
import { db } from '../lib/db';
import type { Instrument, InstrumentKind, QuoteProvider } from '../lib/types';
import { ASSET_CLASSES, classColour, guessInstrumentDefaults } from '../lib/defaults';
import { fmtDate, fmtMoney, fmtQty } from '../lib/util';
import { Field, Icon, Modal, Money, NumInput, PageHead, useToast } from '../components/ui';

const PROVIDERS: Array<[QuoteProvider, string]> = [
  ['yahoo', 'Yahoo Finance (ETFs, stocks)'],
  ['zf', 'ZF.ro fund page (Romanian funds)'],
  ['manual', 'Typed or pasted only'],
  ['par', 'Par value (bonds)']
];

export default function Instruments() {
  const { p } = usePortfolio();
  const [edit, setEdit] = useState<Partial<Instrument> | null>(null);
  const [txFor, setTxFor] = useState<Instrument | null>(null);
  const counts = new Map<string, number>();
  for (const t of p.txs) if (t.instrumentId) counts.set(t.instrumentId, (counts.get(t.instrumentId) ?? 0) + 1);
  return (
    <>
      <PageHead title="Instruments" sub="One entry per listing you trade, or per state-bond lot.">
        <button className="btn primary" onClick={() => setEdit({ kind: 'ETF', currency: 'EUR', provider: 'yahoo', assetClass: 'Global equity' })}>
          <Icon name="plus" /> Add instrument
        </button>
      </PageHead>
      <div className="panel flush table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Instrument</th>
              <th>Kind</th>
              <th>Asset class</th>
              <th>Currency</th>
              <th>Prices from</th>
              <th>Details</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {p.instruments.map((i, n) => (
              <tr key={i.id} className="click" onClick={() => setEdit(i)} style={i.archived ? { opacity: 0.55 } : undefined}>
                <td>
                  <div style={{ fontWeight: 550 }}>{i.name}</div>
                  <div className="code">
                    {i.id}
                    {i.isin ? ` · ${i.isin}` : ''}
                    {i.archived ? ' · archived' : ''}
                  </div>
                </td>
                <td>{i.kind}</td>
                <td>
                  <i className="swatch" style={{ background: classColour(i.assetClass, n), marginRight: 6 }} />
                  {i.assetClass}
                </td>
                <td>{i.currency}</td>
                <td>{PROVIDERS.find(([k]) => k === i.provider)?.[1].split(' (')[0]}{i.symbol && i.provider === 'yahoo' ? ` · ${i.symbol}` : ''}</td>
                <td className="small muted">
                  {i.kind === 'Bond' && i.bond ? `${i.bond.coupon ? (i.bond.coupon * 100).toFixed(2) + '% · ' : ''}matures ${fmtDate(i.bond.maturity)}` : null}
                </td>
                <td className="r">
                  <button
                    className="btn sm"
                    disabled={!counts.get(i.id)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setTxFor(i);
                    }}
                  >
                    Transactions ({counts.get(i.id) ?? 0})
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {txFor ? <InstrumentTxs i={txFor} onClose={() => setTxFor(null)} /> : null}
      {edit ? <InstrumentDialog draft={edit} used={!!edit.id && (counts.get(edit.id) ?? 0) > 0} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function InstrumentDialog({ draft, used, onClose }: { draft: Partial<Instrument>; used: boolean; onClose: () => void }) {
  const { p } = usePortfolio();
  const toast = useToast();
  const isNew = !p.byId.has(draft.id ?? '') || !draft.name;
  const [x, setX] = useState<Partial<Instrument>>(draft);
  const set = (patch: Partial<Instrument>) => setX((v) => ({ ...v, ...patch }));
  const classes = [...new Set([...ASSET_CLASSES, ...p.instruments.map((i) => i.assetClass)])];
  const idTaken = isNew && !!x.id && p.byId.has(x.id);
  const ok = !!x.id?.trim() && !!x.name?.trim() && !!x.assetClass?.trim() && !idTaken && (x.provider !== 'yahoo' || !!x.symbol) && (x.provider !== 'zf' || !!x.symbol);
  return (
    <Modal
      title={isNew ? 'Add instrument' : x.name ?? ''}
      onClose={onClose}
      footer={
        <>
          {!isNew ? (
            <button
              className="btn"
              style={{ marginRight: 'auto' }}
              onClick={async () => {
                await db.instruments.put({ ...(x as Instrument), archived: !x.archived });
                toast(x.archived ? 'Restored' : 'Archived: hidden from pickers and refreshes; history kept');
                onClose();
              }}
            >
              {x.archived ? 'Restore' : 'Archive'}
            </button>
          ) : null}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!ok}
            onClick={async () => {
              const row = { ...x, id: x.id!.trim(), name: x.name!.trim() } as Instrument;
              if (row.kind !== 'Bond') delete row.bond;
              await db.instruments.put(row);
              toast('Saved');
              onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Instrument ID" help={used ? 'Used by transactions, so it cannot change' : 'Unique, e.g. VWCE.DE or ST0004'}>
          <input
            className="input"
            value={x.id ?? ''}
            disabled={!isNew}
            onChange={(e) => {
              const id = e.target.value.toUpperCase();
              set({ id, ...(isNew ? guessInstrumentDefaults(id, x.kind ?? 'ETF', x.name) : {}) });
            }}
          />
          {idTaken ? <small className="help" style={{ color: 'var(--plum)' }}>Already used</small> : null}
        </Field>
        <Field label="Name">
          <input className="input" value={x.name ?? ''} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Kind">
          <select className="input" value={x.kind} onChange={(e) => set({ kind: e.target.value as InstrumentKind, ...(e.target.value === 'Bond' ? { provider: 'par', assetClass: 'Government bonds', currency: 'RON' } : {}) })}>
            {['ETF', 'Fund', 'Stock', 'Bond', 'Other'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </Field>
        <Field label="Asset class" help="Drives allocation and targets">
          <input className="input" list="classes" value={x.assetClass ?? ''} onChange={(e) => set({ assetClass: e.target.value })} />
          <datalist id="classes">
            {classes.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Price currency" help="The currency of the listing you trade">
          <select className="input" value={x.currency} onChange={(e) => set({ currency: e.target.value as 'EUR' | 'RON' })}>
            <option>EUR</option>
            <option>RON</option>
          </select>
        </Field>
        <Field label="ISIN">
          <input className="input" value={x.isin ?? ''} onChange={(e) => set({ isin: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Prices from">
          <select className="input" value={x.provider} onChange={(e) => set({ provider: e.target.value as QuoteProvider })}>
            {PROVIDERS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        {x.provider === 'yahoo' || x.provider === 'zf' ? (
          <Field label={x.provider === 'yahoo' ? 'Yahoo symbol' : 'ZF.ro page'} help={x.provider === 'yahoo' ? 'London = .L, Xetra = .DE, Amsterdam = .AS. Check it on finance.yahoo.com' : 'The part after zf.ro/fonduri-mutuale/'}>
            <input className="input" value={x.symbol ?? ''} onChange={(e) => set({ symbol: e.target.value.trim() })} />
          </Field>
        ) : null}
        {x.kind === 'Bond' ? (
          <>
            <p className="tip full">Fill all three to accrue interest daily (actual/365) and see coupons and maturity under Income &amp; events. Leave them empty to carry the bond at par and count coupons when paid.</p>
            <Field label="Coupon accrual start">
              <input className="input" type="date" value={x.bond?.accrualStart ?? ''} onChange={(e) => set({ bond: { ...x.bond, accrualStart: e.target.value || undefined } })} />
            </Field>
            <Field label="Maturity date">
              <input className="input" type="date" value={x.bond?.maturity ?? ''} onChange={(e) => set({ bond: { ...x.bond, maturity: e.target.value || undefined } })} />
            </Field>
            <Field label="Annual coupon %">
              <NumInput value={x.bond?.coupon != null ? Math.round(x.bond.coupon * 1e6) / 1e4 : null} onChange={(v) => set({ bond: { ...x.bond, coupon: v == null ? undefined : v / 100 } })} placeholder="7.15" />
            </Field>
          </>
        ) : null}
        <Field label="Notes" className="full">
          <input className="input" value={x.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/** Every transaction of one instrument, oldest first, with running units and the price per unit paid. */
function InstrumentTxs({ i, onClose }: { i: Instrument; onClose: () => void }) {
  const { p, ccy } = usePortfolio();
  const txs = p.txs.filter((t) => t.instrumentId === i.id);
  let units = 0;
  const rows = txs.map((t) => {
    const q = t.quantity ?? 0;
    if (t.type === 'Buy' || t.type === 'Opening holding') units += q;
    else if (t.type === 'Sell' || t.type === 'Redemption') units -= q;
    const rate = p.txRate(t);
    return { t, units, each: q && t.currency === i.currency && (t.type === 'Buy' || t.type === 'Sell') ? t.amount / q : null, inCcy: p.conv(t.amount, t.currency, ccy, rate) };
  });
  const sumBy = (types: string[]) => txs.filter((t) => types.includes(t.type)).reduce((s, t) => s + (p.conv(t.amount, t.currency, ccy, p.txRate(t)) ?? 0), 0);
  return (
    <Modal title={`${i.name} · transactions`} onClose={onClose} wide footer={<><Link className="btn" to={`/transactions?instrument=${encodeURIComponent(i.id)}`} onClick={onClose}>Open in Transactions</Link><button className="btn primary" onClick={onClose}>Close</button></>}>
      <p className="muted small" style={{ marginBottom: 12 }}>
        {txs.length} transactions · bought {fmtMoney(sumBy(['Buy', 'Opening holding']))} {ccy} · sold or redeemed {fmtMoney(sumBy(['Sell', 'Redemption']))} {ccy} · income {fmtMoney(sumBy(['Dividend', 'Coupon', 'Interest']))} {ccy}, each at its own date's exchange rate.
      </p>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th className="r">Units / face</th>
              <th className="r">Amount</th>
              <th className="r">Per unit</th>
              <th className="r">In {ccy}</th>
              <th className="r">Units after</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, units, each, inCcy }) => (
              <tr key={t.id}>
                <td>{fmtDate(t.date)}</td>
                <td>{t.type}</td>
                <td className="r">{t.quantity ? fmtQty(t.quantity) : ''}</td>
                <td className="r">
                  <Money v={t.amount} cur={t.currency} />
                </td>
                <td className="r">{each != null ? fmtMoney(each, { dp: 4 }) : ''}</td>
                <td className="r">
                  <Money v={inCcy} />
                </td>
                <td className="r">{fmtQty(units)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CcySwitch } from '../components/CcySwitch';
import { TxTable } from '../components/TxTable';
import { usePortfolio } from '../lib/usePortfolio';
import { TX_TYPES, type Tx, type TxType } from '../lib/types';
import { cx, fmtDate, parseNum } from '../lib/util';
import { Empty, Field, Icon, NumInput, PageHead, Seg } from '../components/ui';
import { useTxEditor } from '../App';
import { exportTransactions } from '../lib/excel';
import { oneOf, useViewPref } from '../lib/view';

const NONE = { year: '', type: '' as TxType | '', inst: '', from: '', to: '', min: null as number | null, max: null as number | null };

export default function Transactions() {
  const { p, ccy } = usePortfolio();
  const openTx = useTxEditor();
  const [params, setParams] = useSearchParams();
  const [f, setF] = useState(() => ({ ...NONE, inst: params.get('instrument') ?? '' }));
  const [q, setQ] = useState('');
  const [openMore, setOpenMore] = useState(false);
  const [order, setOrder] = useViewPref<'new' | 'old'>('transactions.order', 'new', { ok: oneOf<'new' | 'old'>('new', 'old') });
  const set = (x: Partial<typeof NONE>) => setF((o) => ({ ...o, ...x }));
  const years = [...new Set(p.txs.map((t) => t.date.slice(0, 4)))].sort().reverse();
  const active = [f.year, f.type, f.inst, f.from || f.to, f.min != null || f.max != null].filter(Boolean).length;
  const clear = () => {
    setF(NONE);
    setQ('');
    if (params.has('instrument')) setParams({}, { replace: true });
  };

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const num = /^[\d.,\s]+$/.test(s) ? parseNum(s) : null;
    const text = (t: Tx) => `${t.memo ?? ''} ${t.instrumentId ?? ''} ${p.byId.get(t.instrumentId ?? '')?.name ?? ''} ${t.type} ${fmtDate(t.date)} ${t.date}`.toLowerCase();
    const out = p.txs.filter(
      (t) =>
        (!f.year || t.date.startsWith(f.year)) &&
        (!f.type || t.type === f.type) &&
        (!f.inst || t.instrumentId === f.inst) &&
        (!f.from || t.date >= f.from) &&
        (!f.to || t.date <= f.to) &&
        (f.min == null || t.amount >= f.min) &&
        (f.max == null || t.amount <= f.max) &&
        (!s || text(t).includes(s) || (num != null && [t.amount, t.quantity, t.fxAmountIn].some((v) => v != null && String(v).startsWith(String(num)))))
    );
    return order === 'new' ? out.reverse() : out;
  }, [p, f, q, order]);

  return (
    <>
      <PageHead title="Transactions" sub="One row per cash movement or trade. Enter amounts as positive numbers; the type says which way the money went.">
        <CcySwitch />
        <button className="btn" onClick={() => exportTransactions(p, rows, ccy)}>
          <Icon name="download" /> Export to Excel
        </button>
        <button className="btn primary desk-only" onClick={() => openTx()}>
          <Icon name="plus" /> Add
        </button>
      </PageHead>
      <div className={cx('filters tx-filters', openMore && 'open')} style={{ marginBottom: 12 }}>
        <Field label="Search">
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Fund, memo, type, amount…" />
        </Field>
        <button className="btn mobile-only-flex" aria-expanded={openMore} onClick={() => setOpenMore(!openMore)}>
          {openMore ? 'Hide filters' : `Filters${active ? ` (${active})` : ''}`}
        </button>
        <Field label="Instrument" className="more">
          <select className="input" value={f.inst} onChange={(e) => set({ inst: e.target.value })}>
            <option value="">All</option>
            {p.instruments.map((i) => (
              <option key={i.id} value={i.id}>
                {i.id}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Type" className="more">
          <select className="input" value={f.type} onChange={(e) => set({ type: e.target.value as TxType })}>
            <option value="">All types</option>
            {TX_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Year" className="more">
          <select className="input" value={f.year} onChange={(e) => set({ year: e.target.value })}>
            <option value="">All years</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </Field>
        <Field label="From date" className="more">
          <input className="input" type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        </Field>
        <Field label="To date" className="more">
          <input className="input" type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        </Field>
        <Field label="Amount from" className="more">
          <NumInput value={f.min} onChange={(min) => set({ min })} placeholder="0" />
        </Field>
        <Field label="Amount up to" className="more">
          <NumInput value={f.max} onChange={(max) => set({ max })} placeholder="Any" />
        </Field>
      </div>
      <div className="row wrap" style={{ margin: '0 0 12px', justifyContent: 'space-between' }}>
        <span className="muted small">
          {rows.length} of {p.txs.length} transactions
          {active || q ? (
            <button className="btn sm ghost" style={{ marginLeft: 8 }} onClick={clear}>
              Clear filters
            </button>
          ) : null}
        </span>
        <Seg<'new' | 'old'> value={order} onChange={setOrder} options={[['new', 'Newest first'], ['old', 'Oldest first']]} ariaLabel="Order" />
      </div>
      {rows.length ? (
        <div className="panel flush">
          <TxTable txs={rows} />
        </div>
      ) : (
        <Empty title="No transactions match" action={active || q ? <button className="btn" onClick={clear}>Clear filters</button> : <button className="btn primary" onClick={() => openTx()}>Add transaction</button>}>
          Change the filters, or add your first transaction.
        </Empty>
      )}
    </>
  );
}

import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CcySwitch } from '../components/CcySwitch';
import { usePortfolio } from '../lib/usePortfolio';
import { TX_TYPES, type TxType } from '../lib/types';
import { fmtDate, fmtQty } from '../lib/util';
import { Empty, Field, Icon, Money, PageHead } from '../components/ui';
import { useTxEditor } from '../App';
import { exportTransactions } from '../lib/excel';

export default function Transactions() {
  const { p, ccy } = usePortfolio();
  const openTx = useTxEditor();
  const [year, setYear] = useState('');
  const [type, setType] = useState<TxType | ''>('');
  const [params] = useSearchParams();
  const [inst, setInst] = useState(params.get('instrument') ?? '');
  const [q, setQ] = useState('');
  const years = [...new Set(p.txs.map((t) => t.date.slice(0, 4)))].sort().reverse();
  const rows = useMemo(
    () =>
      p.txs
        .filter((t) => (!year || t.date.startsWith(year)) && (!type || t.type === type) && (!inst || t.instrumentId === inst) && (!q || `${t.memo ?? ''} ${t.instrumentId ?? ''} ${t.type}`.toLowerCase().includes(q.toLowerCase())))
        .slice()
        .reverse(),
    [p, year, type, inst, q]
  );
  return (
    <>
      <PageHead title="Transactions" sub="One row per cash movement or trade. Amounts are always positive; the type says which way the money went.">
        <CcySwitch />
        <button className="btn" onClick={() => exportTransactions(p, rows, ccy)}>
          <Icon name="download" /> Export to Excel
        </button>
        <button className="btn primary" onClick={() => openTx()}>
          <Icon name="plus" /> Add
        </button>
      </PageHead>
      <div className="filters" style={{ marginBottom: 16 }}>
        <Field label="Year">
          <select className="input" value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">All years</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </Field>
        <Field label="Type">
          <select className="input" value={type} onChange={(e) => setType(e.target.value as TxType)}>
            <option value="">All types</option>
            {TX_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Instrument">
          <select className="input" value={inst} onChange={(e) => setInst(e.target.value)}>
            <option value="">All</option>
            {p.instruments.map((i) => (
              <option key={i.id} value={i.id}>
                {i.id}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Search memo">
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order number, note…" />
        </Field>
      </div>
      {rows.length ? (
        <div className="panel flush table-wrap">
          <table className="t">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Instrument</th>
                <th className="r">Units / face</th>
                <th className="r">Amount</th>
                <th className="r">In {ccy}</th>
                <th>Memo</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const out = ['Buy', 'Withdrawal', 'Fee', 'Tax'].includes(t.type);
                const rate = p.txRate(t);
                return (
                  <tr key={t.id} className="click" onClick={() => openTx(t)}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(t.date)}</td>
                    <td>{t.type}</td>
                    <td>{t.instrumentId ?? ''}</td>
                    <td className="r">{t.quantity ? fmtQty(t.quantity) : ''}</td>
                    <td className="r">
                      <Money v={out ? -t.amount : t.amount} cur={t.currency} />
                      {t.type === 'FX' ? <div className="code">→ {t.fxAmountIn} {t.currency === 'EUR' ? 'RON' : 'EUR'}</div> : null}
                    </td>
                    <td className="r">
                      <Money v={p.conv(out ? -t.amount : t.amount, t.currency, ccy, rate)} />
                      {t.currency !== ccy && rate ? <div className="code">@ {rate}{t.fxOverride ? ' (fixed)' : ''}</div> : null}
                    </td>
                    <td className="muted small" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.memo}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No transactions match" action={<button className="btn primary" onClick={() => openTx()}>Add transaction</button>}>
          Change the filters, or add your first transaction.
        </Empty>
      )}
      <p className="tip" style={{ marginTop: 8 }}>
        {rows.length} of {p.txs.length} transactions.
      </p>
    </>
  );
}

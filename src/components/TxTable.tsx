import { Fragment, useMemo, useState } from 'react';
import { useTxEditor } from '../App';
import { cashEffect } from '../lib/calc/drill';
import type { Tx } from '../lib/types';
import { usePortfolio } from '../lib/usePortfolio';
import { cx, fmtDate, fmtQty, parseISO, today } from '../lib/util';
import { BulkEdit } from './BulkEdit';
import { Money } from './ui';

const OUT = ['Buy', 'Withdrawal', 'Fee', 'Tax'];
const weekday = (d: string) => parseISO(d).toLocaleDateString('en-GB', { weekday: 'short' });

/** Transactions with one heading per day, and tick boxes to change several at once. */
export function TxTable({ txs, pageSize = 150 }: { txs: Tx[]; pageSize?: number }) {
  const { p, ccy } = usePortfolio();
  const open = useTxEditor();
  const [limit, setLimit] = useState(pageSize);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const now = today();
  const perDay = useMemo(() => {
    const m = new Map<string, { n: number; cash: number }>();
    for (const t of txs) {
      const d = m.get(t.date) ?? { n: 0, cash: 0 };
      d.n++;
      d.cash += cashEffect(p, t, ccy);
      m.set(t.date, d);
    }
    return m;
  }, [txs, p, ccy]);
  // a selection only counts while the row is still in the filtered list
  const picked = useMemo(() => txs.filter((t) => sel.has(t.id)), [txs, sel]);
  const allOn = picked.length === txs.length;
  const selectAll = () => setSel(allOn ? new Set() : new Set(txs.map((t) => t.id)));
  const toggle = (id: string) =>
    setSel((x) => {
      const n = new Set(x);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const rows = txs.slice(0, limit);
  return (
    <>
      {picked.length ? (
        <div className="bulk-bar">
          <b>{picked.length} selected</b>
          {!allOn ? (
            <button className="btn sm ghost" onClick={selectAll}>
              Select all {txs.length}
            </button>
          ) : null}
          <span className="spacer" />
          <button className="btn sm primary" onClick={() => setEditing(true)}>
            Edit selected
          </button>
          <button className="btn sm ghost" onClick={() => setSel(new Set())}>
            Clear
          </button>
        </div>
      ) : null}
      <div className="table-wrap">
        <table className="t txt">
          <thead>
            <tr>
              <th style={{ width: 34 }}>
                <input
                  type="checkbox"
                  className="sel-box"
                  aria-label={allOn ? 'Clear selection' : 'Select all shown'}
                  checked={allOn}
                  ref={(el) => {
                    if (el) el.indeterminate = picked.length > 0 && !allOn;
                  }}
                  onChange={selectAll}
                />
              </th>
              <th>Transaction</th>
              <th>Instrument</th>
              <th className="r">Units / face</th>
              <th className="r">Amount</th>
              <th className="r">In {ccy}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t, i) => {
              const day = perDay.get(t.date);
              const s = OUT.includes(t.type) ? -1 : 1;
              const rate = p.txRate(t);
              const inst = t.instrumentId ? p.byId.get(t.instrumentId) : undefined;
              return (
                <Fragment key={t.id}>
                  {i === 0 || rows[i - 1].date !== t.date ? (
                    <tr className="day">
                      <td colSpan={6}>
                        <span className="day-date">
                          {weekday(t.date)} {fmtDate(t.date)}
                        </span>
                        {t.date > now ? (
                          <span className="badge info day-later" title="Dated after today: not in today's figures yet">
                            Later than today
                          </span>
                        ) : null}
                        <span className="day-sum">
                          {day?.n} transaction{day?.n === 1 ? '' : 's'} · cash <Money v={day?.cash ?? 0} sign cur={ccy} />
                        </span>
                      </td>
                    </tr>
                  ) : null}
                  <tr className={cx('click tx', sel.has(t.id) && 'sel')} onClick={() => open(t)}>
                    <td
                      className="tx-sel"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(t.id);
                      }}
                    >
                      <input type="checkbox" className="sel-box" aria-label={`Select ${t.type} of ${fmtDate(t.date)}`} checked={sel.has(t.id)} onChange={() => toggle(t.id)} onClick={(e) => e.stopPropagation()} />
                    </td>
                    <td className="tx-payee">
                      <div style={{ fontWeight: 550 }}>{t.type}</div>
                      {t.memo ? <div className="small muted tx-memo">{t.memo}</div> : null}
                    </td>
                    <td className="tx-cat">
                      {t.instrumentId ? (
                        <span title={inst?.name}>
                          {t.instrumentId}
                          {t.quantity ? <span className="muted small tx-units"> · {fmtQty(t.quantity)}</span> : null}
                        </span>
                      ) : null}
                    </td>
                    <td className="r desk-only">{t.quantity ? fmtQty(t.quantity) : ''}</td>
                    <td className="r tx-amt">
                      <Money v={s * t.amount} cur={t.currency} />
                      {t.type === 'FX' ? (
                        <div className="code">
                          → <Money v={t.fxAmountIn} cur={t.currency === 'EUR' ? 'RON' : 'EUR'} />
                        </div>
                      ) : null}
                    </td>
                    <td className={cx('r tx-acc', t.currency === ccy && 'tx-same')}>
                      <Money v={p.conv(s * t.amount, t.currency, ccy, rate)} cur={t.currency === ccy ? undefined : ccy} />
                      {t.currency !== ccy && rate ? (
                        <div className="code">
                          @ {rate}
                          {t.fxOverride ? ' (fixed)' : ''}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {txs.length > limit ? (
        <div style={{ padding: 12, textAlign: 'center' }}>
          <button className="btn" onClick={() => setLimit(limit + 300)}>
            Show more ({txs.length - limit} left)
          </button>
        </div>
      ) : null}
      {editing && picked.length ? <BulkEdit txs={picked} onClose={() => setEditing(false)} onDone={() => setSel(new Set())} /> : null}
    </>
  );
}

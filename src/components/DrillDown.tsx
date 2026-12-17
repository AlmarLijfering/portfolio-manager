import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { usePortfolio } from '../lib/usePortfolio';
import { drillRows, type DrillQuery } from '../lib/calc/drill';
import { fmtDate, fmtQty, sum } from '../lib/util';
import { Modal, Money } from './ui';
import { useTxEditor } from '../App';

function DrillDownModal({ q, onClose }: { q: DrillQuery; onClose: () => void }) {
  const { p, ccy } = usePortfolio();
  const open = useTxEditor();
  const [text, setText] = useState('');
  const cur = q.kind === 'savings' ? q.currency! : ccy;
  const rows = useMemo(() => drillRows(p, q, ccy), [p, q, ccy]);
  const s = text.trim().toLowerCase();
  const shown = s ? rows.filter((r) => `${r.label} ${r.t?.instrumentId ?? ''} ${p.byId.get(r.t?.instrumentId ?? '')?.name ?? ''} ${r.t?.memo ?? ''}`.toLowerCase().includes(s)) : rows;
  return (
    <Modal title={q.title} onClose={onClose} wide>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <div className="grow">
          <div className="muted small">
            {fmtDate(q.first)} – {fmtDate(q.last)} · {shown.length} {shown.length === 1 ? 'row' : 'rows'}
            {q.kind === 'all' ? ' · effect on cash' : ''}
          </div>
          <div style={{ fontFamily: 'var(--display)', fontWeight: 700, fontSize: 22 }}>
            <Money v={sum(shown.map((r) => r.amount))} cur={cur} />
          </div>
        </div>
        <input className="input" style={{ maxWidth: 260 }} placeholder="Filter" value={text} onChange={(e) => setText(e.target.value)} aria-label="Filter transactions" />
      </div>
      {shown.length ? (
        <div className="table-wrap" style={{ maxHeight: '55vh' }}>
          <table className="t">
            <thead>
              <tr>
                <th>Date</th>
                <th>Transaction</th>
                <th className="r">{cur}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={r.t?.id ?? r.label + i} className={r.t ? 'click' : undefined} onClick={r.t ? () => open(r.t) : undefined} title={r.t ? 'Open transaction' : 'From Settings → Starting point'}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.date)}</td>
                  <td>
                    {r.label}
                    {r.t?.instrumentId ? ` · ${p.byId.get(r.t.instrumentId)?.name ?? r.t.instrumentId}` : ''}
                    {r.t?.quantity || r.t?.memo ? (
                      <div className="small muted">{[r.t.quantity ? `${fmtQty(r.t.quantity)} units` : '', r.t.memo].filter(Boolean).join(' · ')}</div>
                    ) : null}
                  </td>
                  <td className="r">
                    <Money v={r.amount} />
                    {r.t && r.t.currency !== cur ? (
                      <div className="code">
                        <Money v={r.t.amount} cur={r.t.currency} />
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No transactions here.</p>
      )}
    </Modal>
  );
}

const DrillCtx = createContext<(q: DrillQuery) => void>(() => {});
export function DrillProvider({ children }: { children: ReactNode }) {
  const [q, setQ] = useState<DrillQuery | null>(null);
  return (
    <DrillCtx.Provider value={setQ}>
      {children}
      {q ? <DrillDownModal q={q} onClose={() => setQ(null)} /> : null}
    </DrillCtx.Provider>
  );
}

/** A figure (or label) that opens its transactions when clicked. */
export function Drill({ q, children }: { q: DrillQuery; children: ReactNode }) {
  const drill = useContext(DrillCtx);
  return (
    <button
      type="button"
      className="drill"
      title="Show the transactions"
      onClick={(e) => {
        e.stopPropagation();
        drill(q);
      }}
    >
      {children}
    </button>
  );
}
export function DrillMoney({ v, q, cur }: { v: number | null; q: DrillQuery; cur?: string }) {
  if (!v) return <Money v={v} cur={cur} />;
  return (
    <Drill q={q}>
      <Money v={v} cur={cur} />
    </Drill>
  );
}

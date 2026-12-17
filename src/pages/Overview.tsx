import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CcySwitch } from '../components/CcySwitch';
import { DrillMoney } from '../components/DrillDown';
import { usePortfolio } from '../lib/usePortfolio';
import { allocation, health, history, upcoming, TYPE_COLOURS, type Slice } from '../lib/calc/analytics';
import { fmtDate, fmtMoney, fmtPct, fmtQty, today } from '../lib/util';
import { useTxEditor } from '../App';
import { Icon, Money, PageHead, Pct, useToast } from '../components/ui';
import { Donut, ValueChart } from '../components/charts';
import { classColour } from '../lib/defaults';
import { refreshAll } from '../lib/prices/fetch';
import { keyPeriods, PeriodTable } from './Performance';

export function RefreshButton() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const lines = await refreshAll();
        setBusy(false);
        const bad = lines.filter((l) => !l.ok);
        toast(bad.length ? `${lines.length - bad.length} updated, ${bad.length} failed: see Prices & FX` : 'Prices and rates are up to date');
      }}
    >
      <Icon name="refresh" /> {busy ? 'Refreshing…' : 'Refresh prices'}
    </button>
  );
}

export default function Overview() {
  const { p, ccy, settings } = usePortfolio();
  const d = today();
  const v = useMemo(() => p.valuation(d, ccy), [p, ccy, d]);
  const all = useMemo(() => p.period(p.start, d, ccy), [p, ccy, d]);
  const chart = useMemo(() => history(p, ccy, p.start, d, 'week'), [p, ccy, d]);
  const issues = useMemo(() => health(p, v), [p, v]);
  const slices = useMemo(() => allocation(v, 'class', settings.targets), [v, settings.targets]);
  const types = useMemo(() => allocation(v, 'type'), [v]);
  const periods = useMemo(() => keyPeriods(p, ccy, d).slice(0, 4), [p, ccy, d]);
  const gainPct = all.netAdded > 0 ? all.gain / all.netAdded : null;
  const month = periods.find((x) => x.name === 'Month to date');
  const ytd = periods.find((x) => x.name === 'Year to date');
  const top = useMemo(() => [...v.holdings].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 5), [v]);
  const recent = useMemo(() => p.txs.filter((t) => t.date <= d).slice(-5).reverse(), [p, d]);
  const openTx = useTxEditor();

  return (
    <>
      <PageHead
        title={fmtDate(d)}
        sub={
          <>
            Portfolio overview · EUR/RON {v.fx ? `${v.fx.rate} (ECB ${fmtDate(v.fx.date)})` : 'missing'} · tracking since {fmtDate(p.start)}
          </>
        }
      >
        <CcySwitch />
      </PageHead>

      <section className="hf-hero">
        <div>
          <span className="hf-label">Portfolio value</span>
          <div className="hf-figure">
            <Money v={v.total} /> <small>{ccy}</small>
          </div>
          <Link to="/performance">See where the growth came from →</Link>
        </div>
        <div className="hf-math">
          <div>
            <span>Money put in</span>
            <DrillMoney v={all.netAdded} q={{ title: 'Money put in', kind: 'external', first: p.start, last: d }} />
          </div>
          <div>
            <span>Investment gain{gainPct != null ? ` (${fmtPct(gainPct, { sign: true })} on money put in)` : ''}</span>
            <Money v={all.gain} sign />
          </div>
          <div title="Money-weighted (XIRR): includes when you added money">
            <span>{all.mwrAnnualised ? 'Average return per year' : 'Return since start'}</span>
            <Pct v={all.mwr} tone={false} />
          </div>
          <div title="How the investments did since the start, whatever the timing of your savings">
            <span>Time-weighted return since start</span>
            <Pct v={all.twr} tone={false} />
          </div>
        </div>
      </section>

      <div className="hf-stats">
        {month ? (
          <Link to="/performance">
            <small>Gain this month</small>
            <strong>
              <Money v={month.gain} sign />
            </strong>
            {fmtPct(month.twr, { sign: true })} time-weighted · {fmtMoney(month.netAdded)} {ccy} new money
          </Link>
        ) : null}
        {ytd ? (
          <Link to="/performance">
            <small>Gain this year</small>
            <strong>
              <Money v={ytd.gain} sign />
            </strong>
            {fmtPct(ytd.twr, { sign: true })} time-weighted · {fmtMoney(ytd.netAdded)} {ccy} new money
          </Link>
        ) : null}
        <Link to="/holdings">
          <small>Cash</small>
          <strong>
            <Money v={v.cashValue} />
          </strong>
          {v.reserved.EUR + v.reserved.RON > 0 ? `Reserved ${[v.reserved.RON ? fmtMoney(v.reserved.RON) + ' RON' : '', v.reserved.EUR ? fmtMoney(v.reserved.EUR) + ' EUR' : ''].filter(Boolean).join(' + ')}` : 'Nothing reserved'}
        </Link>
      </div>

      <nav className="hf-shortcuts" aria-label="Quick actions">
        <button className="btn primary" onClick={() => openTx()}>
          <Icon name="plus" size={16} /> Add transaction
        </button>
        <RefreshButton />
        <Link className="btn" to="/performance">
          Performance
        </Link>
        <Link className="btn" to="/history">
          Price history
        </Link>
      </nav>

      {issues.length ? (
        <section className="hf-attention" role="status">
          <h3>Needs attention</h3>
          {issues.map((h, i) => (
            <Link key={i} to={h.to ?? '/'} className="hf-row">
              <span>{h.text}</span>
              <b>View →</b>
            </Link>
          ))}
        </section>
      ) : null}

      <div className="hf-two">
        <div>
          <div className="section-head">
            <h2>Largest holdings</h2>
            <Link to="/holdings" className="small">
              All holdings
            </Link>
          </div>
          <div className="list">
            {top.map((h) => (
              <Link className="hf-row hf-entry" key={h.instrument.id} to={`/holdings/${encodeURIComponent(h.instrument.id)}`}>
                <div>
                  {h.instrument.name}
                  <small>
                    {h.instrument.id} · {v.total ? fmtPct((h.value ?? 0) / v.total) : '–'} of portfolio
                  </small>
                </div>
                <Money v={h.value} />
              </Link>
            ))}
            {!top.length ? <p className="empty">Nothing held yet.</p> : null}
          </div>
        </div>
        <div>
          <div className="section-head">
            <h2>Recent transactions</h2>
            <Link to="/transactions" className="small">
              View all
            </Link>
          </div>
          <div className="list">
            {recent.map((t) => (
              <button type="button" className="hf-row hf-entry" key={t.id} onClick={() => openTx(t)}>
                <div>
                  {t.instrumentId ? p.byId.get(t.instrumentId)?.name ?? t.instrumentId : t.memo || t.type}
                  <small>
                    {t.type} · {fmtDate(t.date)}
                    {t.quantity ? ` · ${fmtQty(t.quantity)} units` : ''}
                  </small>
                </div>
                <Money v={t.amount} cur={t.currency} />
              </button>
            ))}
            {!recent.length ? <p className="empty">No transactions recorded yet.</p> : null}
          </div>
        </div>
      </div>

      <div className="section panel">
        <div className="section-head">
          <h2>Value and money put in</h2>
          <div className="legend">
            <span>
              <i className="swatch" style={{ background: '#2f6b4f' }} /> Value
            </span>
            <span>
              <i className="swatch" style={{ background: '#7a3b5e' }} /> Money put in
            </span>
          </div>
        </div>
        <ValueChart data={chart} ccy={ccy} />
      </div>

      <div className="section grid-2e">
        <AllocPanel title="By type" slices={types} colour={(k) => TYPE_COLOURS[k] ?? TYPE_COLOURS.Other} />
        <AllocPanel title="By asset class" slices={slices} colour={(k, i) => classColour(k, i)} />
      </div>

      <div className="section">
        <div className="section-head">
          <h2>Key periods</h2>
          <Link to="/performance" className="hint">
            Performance
          </Link>
        </div>
        <PeriodTable rows={periods} ccy={ccy} />
      </div>
    </>
  );
}

function AllocPanel({ title, slices, colour }: { title: string; slices: Slice[]; colour: (key: string, i: number) => string }) {
  return (
    <div className="panel">
      <div className="section-head">
        <h2>{title}</h2>
        <Link to="/allocation" className="hint">
          Allocation
        </Link>
      </div>
      <div className="grid-2e" style={{ alignItems: 'center', gap: 16 }}>
        <Donut data={slices.map((s, i) => ({ key: s.key, value: s.value, colour: colour(s.key, i) }))} height={200} />
        <table className="t">
          <tbody>
            {slices
              .filter((s) => Math.abs(s.value) > 0.005)
              .map((s, i) => (
                <tr key={s.key}>
                  <td>
                    <i className="swatch" style={{ background: colour(s.key, i), marginRight: 8 }} />
                    {s.key}
                  </td>
                  <td className="r">
                    <Pct v={s.weight} sign={false} tone={false} />
                    {s.target != null ? <div className="code">target {Math.round(s.target * 100)}%</div> : null}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function EventRow({ e, action }: { e: ReturnType<typeof upcoming>[number]; action?: React.ReactNode }) {
  const dd = new Date(e.date + 'T00:00:00');
  return (
    <div className="event-row">
      <div className="when">
        <b>{dd.getDate()}</b>
        <span>
          {dd.toLocaleString('en-GB', { month: 'short' })} {String(dd.getFullYear()).slice(2)}
        </span>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 550 }}>{e.title}</div>
        <div className="muted small">
          {e.kind === 'coupon' ? 'Coupon due' : e.kind === 'maturity' ? 'Maturity' : 'Monthly target'}
          {e.done ? ' · recorded' : ''}
        </div>
      </div>
      <div className="row">
        <Money v={e.amount} cur={e.ccy} />
        {action}
      </div>
    </div>
  );
}


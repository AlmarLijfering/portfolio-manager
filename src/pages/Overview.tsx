import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { usePortfolio } from '../lib/usePortfolio';
import { allocation, health, history, upcoming } from '../lib/calc/analytics';
import { fmtDate, fmtMoney, today } from '../lib/util';
import { Icon, Kpi, Money, PageHead, Pct, useToast } from '../components/ui';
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
  const events = useMemo(() => upcoming(p, d, 3).filter((e) => !e.done), [p, d]);
  const periods = useMemo(() => keyPeriods(p, ccy, d).slice(0, 4), [p, ccy, d]);
  const gainPct = all.netAdded > 0 ? all.gain / all.netAdded : null;
  const investedShare = v.total > 0 ? Math.min(1, Math.max(0, all.netAdded / v.total)) : 0;

  return (
    <>
      <PageHead title="Overview" sub={<>Valued on {fmtDate(d)} · EUR/RON {v.fx ? `${v.fx.rate} (ECB ${fmtDate(v.fx.date)})` : 'missing'}</>}>
        <RefreshButton />
      </PageHead>

      <section className="hero">
        <div>
          <div className="label">Portfolio value</div>
          <div className="figure">
            <Money v={v.total} cur={ccy} />
          </div>
          <div className="gain-line">
            <Money v={all.gain} sign tone cur={ccy} /> gain since {fmtDate(p.start)} · <Pct v={gainPct} /> on money put in
          </div>
          <div className="bar" title="Money put in vs gain">
            <div style={{ width: `${investedShare * 100}%`, background: 'var(--moss-2)' }} />
            <div style={{ width: `${(1 - investedShare) * 100}%`, background: all.gain >= 0 ? 'var(--moss)' : 'var(--plum)' }} />
          </div>
          <div className="legend" style={{ marginTop: 8 }}>
            <span>
              <i className="swatch" style={{ background: 'var(--moss-2)' }} /> Money put in
            </span>
            <span>
              <i className="swatch" style={{ background: 'var(--moss)' }} /> Gain
            </span>
          </div>
        </div>
        <div className="kpis" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
          <Kpi label="Money put in" sub="Opening capital + savings − withdrawals">
            <Money v={all.netAdded} cur={ccy} />
          </Kpi>
          <Kpi label="Time-weighted return" sub="Since start, how the investments did">
            <Pct v={all.twr} />
          </Kpi>
          <Kpi label="Your return per year" sub="Money-weighted (XIRR), includes timing">
            <Pct v={all.mwr} />
            {!all.mwrAnnualised ? <span className="muted small"> (period)</span> : null}
          </Kpi>
          <Kpi label="Cash" sub={v.reserved.EUR + v.reserved.RON > 0 ? `Reserved ${[v.reserved.RON ? fmtMoney(v.reserved.RON) + ' RON' : '', v.reserved.EUR ? fmtMoney(v.reserved.EUR) + ' EUR' : ''].filter(Boolean).join(' + ')}` : 'Nothing reserved'}>
            <Money v={v.cashValue} cur={ccy} />
          </Kpi>
        </div>
      </section>

      {issues.length ? (
        <div className="section notice health" role="status">
          {issues.map((h, i) => (
            <Link key={i} to={h.to ?? '/'} className={h.level}>
              <Icon name="alert" size={16} />
              <span>{h.text}</span>
            </Link>
          ))}
        </div>
      ) : null}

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
        <div className="panel">
          <div className="section-head">
            <h2>Allocation</h2>
            <Link to="/allocation" className="hint">
              Targets & rebalancing
            </Link>
          </div>
          <div className="grid-2e" style={{ alignItems: 'center', gap: 16 }}>
            <Donut data={slices.map((s, i) => ({ key: s.key, value: s.value, colour: classColour(s.key, i) }))} height={200} />
            <table className="t">
              <tbody>
                {slices
                  .filter((s) => s.value > 0.005)
                  .map((s, i) => (
                    <tr key={s.key}>
                      <td>
                        <i className="swatch" style={{ background: classColour(s.key, i), marginRight: 8 }} />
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
        <div className="panel flush">
          <div className="section-head" style={{ padding: '16px 24px 0' }}>
            <h2>Coming up</h2>
            <Link to="/income" className="hint">
              All events
            </Link>
          </div>
          {events.length ? (
            events.slice(0, 6).map((e, i) => <EventRow key={i} e={e} />)
          ) : (
            <p className="muted" style={{ padding: '8px 24px 16px' }}>
              No coupons, maturities or savings targets in the next three months.
            </p>
          )}
        </div>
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


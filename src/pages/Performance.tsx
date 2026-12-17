import { useMemo, useState } from 'react';
import type { Portfolio, PeriodResult } from '../lib/calc/engine';
import type { Ccy, ISODate } from '../lib/types';
import { Drill, DrillMoney } from '../components/DrillDown';
import { oneOf, useViewPref } from '../lib/view';
import { CcySwitch } from '../components/CcySwitch';
import { fundColour } from '../lib/defaults';
import { usePortfolio } from '../lib/usePortfolio';
import { addDays, addMonths, cx, fmtDate, fmtMoney, fmtPct, monthEnd, monthLabel, monthStart, today } from '../lib/util';
import { Field, Money, PageHead, Pct, Seg } from '../components/ui';
import { FundBars, GainBars, GrowthBars, pctTick } from '../components/charts';

export interface NamedPeriod extends PeriodResult {
  name: string;
}

export function keyPeriods(p: Portfolio, ccy: Ccy, d: ISODate): NamedPeriod[] {
  const y = Number(d.slice(0, 4));
  const clamp = (x: ISODate) => (x < p.start ? p.start : x);
  const defs: Array<[string, ISODate, ISODate]> = [
    ['Month to date', monthStart(d), d],
    ['Previous month', monthStart(addMonths(d, -1)), monthEnd(addMonths(d, -1))],
    ['Year to date', `${y}-01-01`, d],
    ['Previous year', `${y - 1}-01-01`, `${y - 1}-12-31`],
    ['Last 12 months', addDays(addMonths(d, -12), 1), d],
    ['Since start', p.start, d]
  ];
  return defs.filter(([, , b]) => b >= p.start).map(([name, a, b]) => ({ name, ...p.period(clamp(a), b, ccy) }));
}

export function PeriodTable({ rows, ccy }: { rows: NamedPeriod[]; ccy: Ccy }) {
  return (
    <div className="panel flush table-wrap">
      <table className="t">
        <thead>
          <tr>
            <th>Period</th>
            <th className="r">Opening</th>
            <th className="r">Money added</th>
            <th className="r">Closing</th>
            <th className="r">Gain</th>
            <th className="r" title="Time-weighted: how the investments did, whatever the timing of your savings">
              TWR
            </th>
            <th className="r" title="Money-weighted (XIRR): your own return, including when you added money. Per year for periods of a year or more.">
              MWR
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>
                <div style={{ fontWeight: 550 }}>{r.name}</div>
                <div className="code">
                  {fmtDate(r.first)} – {fmtDate(r.last)}
                  {!r.complete ? ' · incomplete data' : ''}
                </div>
              </td>
              <td className="r">
                <Money v={r.opening} />
              </td>
              <td className="r">
                <DrillMoney v={r.netAdded} q={{ title: `Money added · ${r.name}`, kind: 'external', first: r.first, last: r.last }} />
              </td>
              <td className="r">
                <Money v={r.closing} />
              </td>
              <td className="r">
                <Money v={r.gain} sign tone />
              </td>
              <td className="r">
                <Pct v={r.twr} />
              </td>
              <td className="r">
                <Pct v={r.mwr} />
                {r.mwr != null ? <div className="code">{r.mwrAnnualised ? 'per year' : 'period'}</div> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="tip" style={{ padding: '10px 16px' }}>
        All figures in {ccy}. Gain = closing − opening − money added. Opening is the value at the close of the day before the period.
      </p>
    </div>
  );
}

export default function Performance() {
  const { p, ccy } = usePortfolio();
  const d = today();
  const [from, setFrom] = useState(monthStart(addMonths(d, -2)));
  const [to, setTo] = useState(d);
  const [step, setStep] = useViewPref<'month' | 'year'>('performance.step', 'month', { ok: oneOf<'month' | 'year'>('month', 'year') });
  const periods = useMemo(() => keyPeriods(p, ccy, d), [p, ccy, d]);
  const custom = useMemo(() => (from && to && from <= to && to >= p.start ? { name: 'Custom', ...p.period(from < p.start ? p.start : from, to, ccy) } : null), [p, ccy, from, to]);

  const years = useMemo(() => {
    const out: NamedPeriod[] = [];
    for (let y = Number(p.start.slice(0, 4)); y <= Number(d.slice(0, 4)); y++) {
      const a = `${y}-01-01` < p.start ? p.start : `${y}-01-01`;
      const b = `${y}-12-31` > d ? d : `${y}-12-31`;
      out.push({ name: String(y), ...p.period(a, b, ccy) });
    }
    return out;
  }, [p, ccy, d]);

  const [saved, setPicked] = useViewPref<string[]>('performance.funds', []); // none = whole portfolio, one = its detail, more = side by side
  const picked = useMemo(() => saved.filter((id) => p.txs.some((t) => t.instrumentId === id)), [saved, p]);
  const multi = picked.length > 1;
  const fund = picked.length === 1 ? picked[0] : '';
  const [metric, setMetric] = useViewPref<'profit' | 'pct'>('performance.metric', 'profit', { ok: oneOf<'profit' | 'pct'>('profit', 'pct') });
  const [allRows, setAllRows] = useState(false);
  const funds = useMemo(() => p.instruments.filter((i) => p.txs.some((t) => t.instrumentId === i.id)), [p]);
  const fundName = fund ? p.byId.get(fund)?.name ?? fund : 'Whole portfolio';
  const steps = useMemo(() => {
    const out: Array<{ key: string; label: string; a: ISODate; b: ISODate }> = [];
    if (step === 'year') for (const y of years) out.push({ key: y.name, label: y.name, a: y.first, b: y.last });
    else
      for (let m = monthStart(p.start); m <= d; m = addMonths(m, 1))
        out.push({ key: m, label: monthLabel(m), a: m < p.start ? p.start : m, b: monthEnd(m) > d ? d : monthEnd(m) });
    return step === 'month' ? out.slice(-24) : out;
  }, [p, d, step, years]);
  const rowsPer = useMemo(
    () =>
      steps.map((x) => {
        if (!fund) {
          const r = p.period(x.a, x.b, ccy);
          return { ...x, start: r.opening, net: r.netAdded, income: null as number | null, end: r.closing, gain: r.gain, pct: r.twr };
        }
        const r = p.instrumentPeriod(fund, x.a, x.b, ccy);
        return { ...x, start: r.startV, net: r.bought - r.sold, income: r.income as number | null, end: r.endV, gain: r.profit, pct: r.pct };
      }),
    [p, ccy, steps, fund]
  );
  // several funds: the last 12 months, so every fund's bar stays wide enough to read
  const compared = useMemo(
    () =>
      !multi
        ? []
        : (step === 'month' ? steps.slice(-12) : steps).map((x) => {
            const r = Object.fromEntries(picked.map((id) => [id, p.instrumentPeriod(id, x.a, x.b, ccy)]));
            return { key: x.key, label: x.label, r, values: Object.fromEntries(picked.map((id) => [id, metric === 'pct' ? r[id].pct : r[id].profit])) };
          }),
    [p, ccy, steps, step, picked, multi, metric]
  );
  const toggle = (id: string) => setPicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : funds.map((i) => i.id).filter((x) => x === id || s.includes(x))));
  const bars = rowsPer.map((r) => ({ key: r.key, gain: r.gain }));
  const [view, setView] = useViewPref<'split' | 'gain'>('performance.chart', 'split', { ok: oneOf<'split' | 'gain'>('split', 'gain') });
  const splitView = !picked.length && view === 'split';
  const growthBars = rowsPer.map((r) => ({ key: r.key, added: r.net, gain: r.gain }));

  const [year, setYear] = useState(d.slice(0, 4));
  const yearA = `${year}-01-01` < p.start ? p.start : `${year}-01-01`;
  const yearB = `${year}-12-31` > d ? d : `${year}-12-31`;
  const perInstrument = useMemo(() => {
    return p.instruments
      .map((i) => ({ i, r: p.instrumentPeriod(i.id, yearA, yearB, ccy) }))
      .filter((x) => x.r.startV || x.r.endV || x.r.bought || x.r.sold || x.r.income);
  }, [p, ccy, year, d]);
  const tot = perInstrument.reduce((s, x) => ({ startV: s.startV + x.r.startV, net: s.net + x.r.bought - x.r.sold, income: s.income + x.r.income, endV: s.endV + x.r.endV, profit: s.profit + x.r.profit }), { startV: 0, net: 0, income: 0, endV: 0, profit: 0 });

  return (
    <>
      <PageHead title="Performance" sub={`Returns in ${ccy}.`}>
        <CcySwitch />
      </PageHead>
      <div className="panel">
        <div className="section-head" style={{ flexWrap: 'wrap', gap: 12 }}>
          <h2>
            {multi ? (metric === 'pct' ? 'Return' : 'Profit') : fund ? 'Profit' : view === 'split' ? 'Growth' : 'Gain'} per {step} · {multi ? `${picked.length} funds` : fundName}
          </h2>
          <div className="row wrap" style={{ gap: 12 }}>
            {multi ? <Seg value={metric} options={[['profit', 'Profit'], ['pct', 'Return %']]} onChange={setMetric} ariaLabel="Compare by" /> : null}
            {!picked.length ? <Seg value={view} options={[['split', 'New money + gain'], ['gain', 'Gain only']]} onChange={setView} ariaLabel="Chart" /> : null}
            <Seg value={step} options={[['month', 'Months'], ['year', 'Years']]} onChange={setStep} />
          </div>
        </div>
        <div className="chips" role="group" aria-label="Funds to show" style={{ marginBottom: 12 }}>
          <button type="button" className={cx('pick-chip', !picked.length && 'on')} aria-pressed={!picked.length} onClick={() => setPicked([])}>
            Whole portfolio
          </button>
          {funds.map((i) => {
            const on = picked.includes(i.id);
            const c = fundColour(p.instruments, i.id);
            return (
              <button key={i.id} type="button" className={cx('pick-chip', on && 'on')} aria-pressed={on} onClick={() => toggle(i.id)} title={i.name}>
                <span className="swatch" style={{ background: on ? c : 'transparent', borderColor: c }} />
                {i.id}
              </button>
            );
          })}
        </div>
        {multi ? (
          <FundBars
            data={compared}
            funds={picked.map((id) => ({ id, colour: fundColour(p.instruments, id) }))}
            format={(v) => (metric === 'pct' ? fmtPct(v, { sign: true }) : `${fmtMoney(v, { sign: true })} ${ccy}`)}
            tick={(v) => (metric === 'pct' ? pctTick(v) : fmtMoney(v, { dp: 0 }))}
            label={step === 'month' ? (k) => monthLabel(k) : undefined}
          />
        ) : splitView ? (
          <>
            <div className="legend" style={{ marginBottom: 6 }}>
              <span>
                <i className="swatch" style={{ background: '#8fb3cc' }} /> New money put in
              </span>
              <span>
                <i className="swatch" style={{ background: '#2f6b4f' }} /> Investment gain
              </span>
              <span>
                <i className="swatch" style={{ background: '#7a3b5e' }} /> Investment loss
              </span>
            </div>
            <GrowthBars data={growthBars} ccy={ccy} height={400} label={step === 'month' ? (k) => monthLabel(k) : undefined} />
          </>
        ) : (
          <GainBars data={bars} ccy={ccy} height={400} label={step === 'month' ? (k) => monthLabel(k) : undefined} />
        )}
        {multi ? (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="t">
              <thead>
                <tr>
                  <th>{step === 'month' ? 'Month' : 'Year'}</th>
                  {picked.map((id) => (
                    <th key={id} className="r">
                      <i className="swatch" style={{ background: fundColour(p.instruments, id), marginRight: 6 }} />
                      {id}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...compared].reverse().map((x) => (
                  <tr key={x.key}>
                    <td>{x.label}</td>
                    {picked.map((id) => (
                      <td key={id} className="r">
                        <Money v={x.r[id].profit} sign tone />
                        <div className="code">
                          <Pct v={x.r[id].pct} />
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="t">
            <thead>
              <tr>
                <th>{step === 'month' ? 'Month' : 'Year'}</th>
                <th className="r">{fund ? 'Value at start' : 'Opening'}</th>
                <th className="r">{fund ? 'Bought − sold' : 'Money added'}</th>
                {fund ? <th className="r">Income</th> : null}
                <th className="r">{fund ? 'Value at end' : 'Closing'}</th>
                <th className="r">{fund ? 'Profit' : 'Gain'}</th>
                <th className="r" title={fund ? 'Profit ÷ (value at start + bought)' : 'Time-weighted return: the investments’ own return, unaffected by when you added money, so periods compare fairly'}>
                  {fund ? 'Return' : 'TWR'}
                </th>
              </tr>
            </thead>
            <tbody>
              {[...rowsPer].reverse().slice(0, allRows ? undefined : 12).map((r) => (
                <tr key={r.key}>
                  <td>
                    <Drill q={{ title: `${r.label} · ${fund ? fundName : 'all transactions'}`, kind: 'all', first: r.a, last: r.b, id: fund || undefined }}>{r.label}</Drill>
                  </td>
                  <td className="r">
                    <Money v={r.start} />
                  </td>
                  <td className="r">
                    <DrillMoney v={r.net} q={{ title: `${fund ? `Bought − sold · ${fundName}` : 'Money added'} · ${r.label}`, kind: fund ? 'trades' : 'external', first: r.a, last: r.b, id: fund || undefined }} />
                  </td>
                  {fund ? (
                    <td className="r">
                      <DrillMoney v={r.income} q={{ title: `Income · ${fundName} · ${r.label}`, kind: 'income', first: r.a, last: r.b, id: fund }} />
                    </td>
                  ) : null}
                  <td className="r">
                    <Money v={r.end} />
                  </td>
                  <td className="r">
                    <Money v={r.gain} sign tone />
                  </td>
                  <td className="r">
                    <Pct v={r.pct} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
        {!multi && rowsPer.length > 12 ? (
          <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => setAllRows(!allRows)}>
            {allRows ? 'Show the last 12' : `Show all ${rowsPer.length}`}
          </button>
        ) : null}
        <p className="tip">
          {multi
            ? `Profit of each fund in ${ccy}, with its return below. Return % compares funds of different sizes fairly.`
            : fund
              ? `For one fund: profit = value at end − value at start − (bought − sold) + income, in ${ccy} at each date's rate.`
              : 'Whole portfolio: gain = closing − opening − money added; return is time-weighted.'}{' '}
          {step === 'month' ? `The last ${multi ? 12 : 24} months.` : ''} Pick one fund for its details, or several to compare them.
        </p>
      </div>

      <GrowthSplit periods={periods} ccy={ccy} />

      <div className="section">
        <div className="section-head">
          <h2>Key periods</h2>
        </div>
        <PeriodTable rows={custom ? [...periods, custom] : periods} ccy={ccy} />
      </div>
      <div className="row wrap" style={{ marginTop: 12, gap: 12 }}>
        <Field label="Custom period from">
          <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="to">
          <input className="input" type="date" value={to} max={d} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>

      <div className="section">
        <div className="section-head">
          <h2>Year by year</h2>
        </div>
        <PeriodTable rows={years} ccy={ccy} />
      </div>

      <div className="section">
        <div className="section-head">
          <h2>Profit per instrument</h2>
          <select className="input" style={{ width: 'auto' }} value={year} onChange={(e) => setYear(e.target.value)}>
            {years.map((y) => (
              <option key={y.name}>{y.name}</option>
            ))}
          </select>
        </div>
        <div className="panel flush table-wrap">
          <table className="t">
            <thead>
              <tr>
                <th>Instrument</th>
                <th className="r">Value at start</th>
                <th className="r">Bought − sold</th>
                <th className="r">Income</th>
                <th className="r">Value at end</th>
                <th className="r">Profit</th>
                <th className="r">Return</th>
              </tr>
            </thead>
            <tbody>
              {perInstrument.map(({ i, r }) => (
                <tr key={i.id}>
                  <td>
                    <div style={{ fontWeight: 550 }}>{i.name}</div>
                    <div className="code">{i.id}</div>
                  </td>
                  <td className="r">
                    <Money v={r.startV} />
                  </td>
                  <td className="r">
                    <DrillMoney v={r.bought - r.sold} q={{ title: `Bought − sold · ${i.name} · ${year}`, kind: 'trades', first: yearA, last: yearB, id: i.id }} />
                  </td>
                  <td className="r">
                    <DrillMoney v={r.income} q={{ title: `Income · ${i.name} · ${year}`, kind: 'income', first: yearA, last: yearB, id: i.id }} />
                  </td>
                  <td className="r">
                    <Money v={r.endV} />
                  </td>
                  <td className="r">
                    <Money v={r.profit} sign tone />
                  </td>
                  <td className="r">
                    <Pct v={r.pct} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Instruments</td>
                <td className="r">
                  <Money v={tot.startV} />
                </td>
                <td className="r">
                  <Money v={tot.net} />
                </td>
                <td className="r">
                  <Money v={tot.income} />
                </td>
                <td className="r">
                  <Money v={tot.endV} />
                </td>
                <td className="r">
                  <Money v={tot.profit} sign tone />
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
          <p className="tip" style={{ padding: '10px 16px' }}>
            Profit = value at end − value at start − (bought − sold) + income, each converted at its own date's rate. For RON instruments shown in EUR (and the other way round), this includes the exchange-rate effect. Return = profit ÷ (value at start + bought). Cash held is not included here, so the total can differ slightly from the gain above.
          </p>
        </div>
      </div>
    </>
  );
}

/** Where the growth in wealth came from in a period: new money versus investment gain. */
function GrowthSplit({ periods, ccy }: { periods: NamedPeriod[]; ccy: Ccy }) {
  const [name, setName] = useViewPref('performance.growth', 'Since start');
  const r = periods.find((x) => x.name === name) ?? periods[periods.length - 1];
  if (!r) return null;
  const change = r.closing - r.opening;
  const pos = Math.max(0, r.netAdded) + Math.max(0, r.gain);
  const wAdded = pos ? Math.max(0, r.netAdded) / pos : 0;
  const wGain = pos ? Math.max(0, r.gain) / pos : 0;
  return (
    <div className="section panel stack">
      <div className="section-head">
        <h2>Where the growth came from</h2>
        <select className="input" style={{ width: 'auto' }} value={r.name} onChange={(e) => setName(e.target.value)} aria-label="Period">
          {periods.map((x) => (
            <option key={x.name}>{x.name}</option>
          ))}
        </select>
      </div>
      <div className="kpis">
        <div>
          <div className="k-label">Value at start</div>
          <div className="k-val" style={{ fontSize: 18 }}>
            <Money v={r.opening} cur={ccy} />
          </div>
          <div className="k-sub">{fmtDate(r.first)}</div>
        </div>
        <div>
          <div className="k-label">+ New money put in</div>
          <div className="k-val" style={{ fontSize: 18 }}>
            <DrillMoney v={r.netAdded} cur={ccy} q={{ title: `New money put in · ${r.name}`, kind: 'external', first: r.first, last: r.last }} />
          </div>
          <div className="k-sub">{change ? `${Math.round((r.netAdded / change) * 100)}% of the change` : ''}</div>
        </div>
        <div>
          <div className="k-label">+ Investment gain</div>
          <div className="k-val" style={{ fontSize: 18 }}>
            <Money v={r.gain} sign tone cur={ccy} />
          </div>
          <div className="k-sub">{change ? `${Math.round((r.gain / change) * 100)}% of the change` : ''}</div>
        </div>
        <div>
          <div className="k-label">= Value at end</div>
          <div className="k-val" style={{ fontSize: 18 }}>
            <Money v={r.closing} cur={ccy} />
          </div>
          <div className="k-sub">{fmtDate(r.last)}</div>
        </div>
      </div>
      <div style={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', background: '#e3e8e5' }} title="New money vs investment gain">
        <div style={{ width: `${wAdded * 100}%`, background: '#8fb3cc' }} />
        <div style={{ width: `${wGain * 100}%`, background: '#2f6b4f' }} />
      </div>
      <div className="row wrap" style={{ gap: 24 }}>
        <span>
          Time-weighted return <b><Pct v={r.twr} /></b> <span className="muted small">the investments’ own result, whatever the timing of your savings: use it to compare periods</span>
        </span>
        <span>
          Money-weighted <b><Pct v={r.mwr} /></b> <span className="muted small">{r.mwrAnnualised ? 'per year, ' : ''}your own result, including when you added money</span>
        </span>
      </div>
      {r.gain < 0 ? <p className="tip">The investments lost value in this period; the growth came from new money.</p> : null}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { oneOf, useViewPref } from '../lib/view';
import { useSearchParams } from 'react-router-dom';
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fundColour } from '../lib/defaults';
import { usePortfolio } from '../lib/usePortfolio';
import type { Portfolio } from '../lib/calc/engine';
import type { ISODate, Instrument, Price, Tx } from '../lib/types';
import { addMonths, addYears, cx, download, fmtDate, fmtMoney, fmtPct, fmtQty, monthLabel, today } from '../lib/util';
import { Empty, Field, Icon, PageHead, Seg } from '../components/ui';

const BUY = '#2f8a57';
const SELL = '#c0392b';
const SRC: Record<string, string> = { manual: 'typed', paste: 'pasted', workbook: 'workbook', yahoo: 'Yahoo', zf: 'ZF.ro', trade: 'your trade', ecb: 'ECB', import: 'file import' };
const TRADE_TYPES = ['Buy', 'Sell', 'Opening holding'] as const;

type Range = '3M' | '6M' | 'YTD' | '1Y' | '3Y' | 'START' | 'ALL';
type Mode = 'pct' | 'price';

function rangeStart(r: Range, start: ISODate, d: ISODate): ISODate {
  switch (r) {
    case '3M':
      return addMonths(d, -3);
    case '6M':
      return addMonths(d, -6);
    case 'YTD':
      return d.slice(0, 4) + '-01-01';
    case '1Y':
      return addYears(d, -1);
    case '3Y':
      return addYears(d, -3);
    case 'START':
      return start;
    default:
      return '0000-01-01';
  }
}

/** The instruments that have a price history worth looking at: not bonds valued at par. */
function charted(p: Portfolio): Instrument[] {
  return p.instruments.filter((i) => !(i.kind === 'Bond' && i.provider === 'par') && p.priceSeries(i.id).length > 0);
}

function tradesOf(p: Portfolio, id: string): Tx[] {
  return p.txs.filter((t) => t.instrumentId === id && (TRADE_TYPES as readonly string[]).includes(t.type));
}

export default function PriceHistory() {
  const { p } = usePortfolio();
  const d = today();
  const list = useMemo(() => charted(p), [p]);
  const held = useMemo(() => p.positions(d).units, [p, d]);
  const [params] = useSearchParams();
  const want = params.get('id');
  const [saved, setSel] = useViewPref<string[]>('history.funds', [], { start: want && list.some((i) => i.id === want) ? [want] : undefined, ok: (v) => v.some((id) => list.some((i) => i.id === id)) });
  const [touched, setTouched] = useState(false);
  const sel = useMemo(() => {
    const known = saved.filter((id) => list.some((i) => i.id === id));
    if (known.length || touched) return known;
    const h = list.filter((i) => (held.get(i.id) ?? 0) > 0).map((i) => i.id);
    return h.length ? h.slice(0, 1) : list.slice(0, 1).map((i) => i.id);
  }, [saved, list, held, touched]);
  const [range, setRange] = useViewPref<Range>('history.range', '1Y', { ok: oneOf<Range>('3M', '6M', 'YTD', '1Y', '3Y', 'START', 'ALL') });
  const [modeSaved, setModeChoice] = useViewPref<Mode | ''>('history.mode', '', { ok: oneOf<Mode | ''>('price', 'pct') });
  const modeChoice = modeSaved || null;
  const [showTrades, setShowTrades] = useViewPref('history.trades', true);
  const mode: Mode = modeChoice ?? (sel.length > 1 ? 'pct' : 'price');
  const from = rangeStart(range, p.start, d);
  const [tableId, setTableId] = useState<string | null>(want);
  const tId = tableId === 'FX' || (tableId && list.some((i) => i.id === tableId)) ? tableId! : sel[0] ?? list[0]?.id;
  useEffect(() => {
    if (want === 'FX') document.getElementById('table')?.scrollIntoView();
  }, [want]);

  if (!list.length) return <Empty title="No prices stored yet">Import the workbook or refresh prices first.</Empty>;

  const colour = (id: string) => fundColour(p.instruments, id);
  const toggle = (id: string) => {
    setTouched(true);
    setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  };

  return (
    <>
      <PageHead title="Price history" sub="The prices stored for each fund and ETF, how they moved, and when you bought or sold." />

      <div className="panel stack">
        <div className="chips" role="group" aria-label="Instruments to show">
          {list.map((i) => {
            const on = sel.includes(i.id);
            return (
              <button key={i.id} type="button" className={cx('pick-chip', on && 'on')} aria-pressed={on} onClick={() => toggle(i.id)} title={i.name}>
                <span className="swatch" style={{ background: on ? colour(i.id) : 'transparent', borderColor: colour(i.id) }} />
                {i.id}
                {(held.get(i.id) ?? 0) > 0 ? null : <span className="muted"> · not held</span>}
              </button>
            );
          })}
        </div>
        <div className="row wrap" style={{ gap: 12 }}>
          <Seg<Range>
            value={range}
            onChange={setRange}
            ariaLabel="Period"
            options={[
              ['3M', '3M'],
              ['6M', '6M'],
              ['YTD', 'YTD'],
              ['1Y', '1Y'],
              ['3Y', '3Y'],
              ['START', 'Since start'],
              ['ALL', 'All']
            ]}
          />
          <Seg<Mode>
            value={mode}
            onChange={setModeChoice}
            ariaLabel="Show as"
            options={[
              ['price', 'Price'],
              ['pct', '% change']
            ]}
          />
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={showTrades} onChange={(e) => setShowTrades(e.target.checked)} /> Show my buys and sells
          </label>
        </div>
        {sel.length ? (
          <EvolutionChart p={p} ids={sel} from={from} to={d} mode={mode} showTrades={showTrades} colour={colour} />
        ) : (
          <p className="muted">Pick one or more instruments above.</p>
        )}
        <p className="tip">
          {mode === 'pct'
            ? 'Each line starts at 0% on the first day of the period, so funds in different currencies and at different price levels compare fairly. Prices are in each fund’s own currency.'
            : sel.length > 1
              ? 'Prices are in each fund’s own currency on one axis; switch to % change to compare how they moved.'
              : 'Price in the fund’s own currency.'}{' '}
          {showTrades ? (
            <>
              <span style={{ color: BUY }}>▲</span> marks a buy (or a holding you started with), <span style={{ color: SELL }}>▼</span> a sale. Hover for the details.
            </>
          ) : null}
        </p>
      </div>

      {tId ? <PriceTable p={p} id={tId} ids={list} from={from} onPick={setTableId} /> : null}
    </>
  );
}

// ---------- chart ----------

interface Row {
  date: ISODate;
  [k: string]: number | string | null;
}

function EvolutionChart({ p, ids, from, to, mode, showTrades, colour }: { p: Portfolio; ids: string[]; from: ISODate; to: ISODate; mode: Mode; showTrades: boolean; colour: (id: string) => string }) {
  const { rows, trades } = useMemo(() => {
    // every day on which any selected instrument has a price, within the period
    const dates = new Set<ISODate>();
    for (const id of ids) for (const x of p.priceSeries(id)) if (x.date >= from && x.date <= to) dates.add(x.date);
    const tradeMap = new Map<string, Tx[]>(); // `${id}|${date}`
    if (showTrades)
      for (const id of ids)
        for (const t of tradesOf(p, id))
          if (t.date >= from && t.date <= to) {
            dates.add(t.date);
            const k = `${id}|${t.date}`;
            tradeMap.set(k, [...(tradeMap.get(k) ?? []), t]);
          }
    const sorted = [...dates].sort();
    const base = new Map<string, number>();
    const rows: Row[] = sorted.map((date) => {
      const r: Row = { date };
      for (const id of ids) {
        const q = p.priceOn(id, date);
        const first = p.priceSeries(id)[0]?.date;
        if (!q || !first || date < first) {
          r[id] = null;
          continue;
        }
        if (!base.has(id)) base.set(id, q.close);
        const v = mode === 'pct' ? q.close / base.get(id)! - 1 : q.close;
        r[id] = v;
        const ts = tradeMap.get(`${id}|${date}`);
        if (ts) {
          const sells = ts.some((t) => t.type === 'Sell');
          const buys = ts.some((t) => t.type !== 'Sell');
          if (buys) r[`${id}__buy`] = v;
          if (sells) r[`${id}__sell`] = v;
        }
      }
      return r;
    });
    return { rows, trades: tradeMap };
  }, [p, ids, from, to, mode, showTrades]);

  if (rows.length < 2) return <p className="muted">Not enough prices in this period.</p>;

  const fmt = (v: number) => (mode === 'pct' ? fmtPct(v, { sign: true, dp: 1 }) : fmtMoney(v, { dp: 2 }));
  const marker = (kind: 'buy' | 'sell', c: string) => (props: any) => {
    const { cx: x, cy: y, value, index } = props;
    if (value == null || x == null || y == null) return <g key={`${kind}${index}`} />;
    const s = 6;
    const pts = kind === 'buy' ? `${x},${y - s} ${x - s},${y + s * 0.8} ${x + s},${y + s * 0.8}` : `${x},${y + s} ${x - s},${y - s * 0.8} ${x + s},${y - s * 0.8}`;
    return <polygon key={`${kind}${index}`} points={pts} fill={kind === 'buy' ? BUY : SELL} stroke="#fff" strokeWidth={1.2} style={{ filter: `drop-shadow(0 0 0.5px ${c})` }} />;
  };

  return (
    <div style={{ height: 340 }}>
      <ResponsiveContainer>
        <ComposedChart data={rows} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#e3e8e5" vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#5b6772' }} tickFormatter={(x) => monthLabel(x)} minTickGap={48} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 12, fill: '#5b6772' }} width={56} axisLine={false} tickLine={false} domain={['auto', 'auto']} tickFormatter={(v) => (mode === 'pct' ? fmtPct(v, { dp: 0 }) : String(Math.round(v * 100) / 100))} />
          <Tooltip content={<ChartTip p={p} ids={ids} mode={mode} fmt={fmt} trades={trades} colour={colour} />} />
          {ids.map((id) => (
            <Line key={id} type="linear" dataKey={id} name={id} stroke={colour(id)} strokeWidth={1.8} dot={false} connectNulls isAnimationActive={false} />
          ))}
          {showTrades
            ? ids.flatMap((id) => [
                <Line key={id + 'b'} dataKey={`${id}__buy`} stroke="none" dot={marker('buy', colour(id))} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />,
                <Line key={id + 's'} dataKey={`${id}__sell`} stroke="none" dot={marker('sell', colour(id))} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />
              ])
            : null}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChartTip({ active, label, payload, p, ids, mode, fmt, trades, colour }: any) {
  if (!active || !label) return null;
  const date = label as ISODate;
  return (
    <div className="chart-tip">
      <div className="tip-date">{fmtDate(date)}</div>
      {(ids as string[]).map((id) => {
        const q = (p as Portfolio).priceOn(id, date);
        if (!q) return null;
        const inst = (p as Portfolio).byId.get(id)!;
        const ts: Tx[] = (trades as Map<string, Tx[]>).get(`${id}|${date}`) ?? [];
        const first = (p as Portfolio).priceSeries(id)[0]?.date;
        if (first && date < first) return null;
        return (
          <div key={id} style={{ marginTop: 4 }}>
            <div className="row" style={{ gap: 6 }}>
              <span className="swatch" style={{ background: colour(id), borderColor: colour(id) }} />
              <b>{id}</b>
              <span className="grow" />
              <span className="money">
                {fmtMoney(q.close, { dp: 4 })} {inst.currency}
              </span>
            </div>
            {mode === 'pct' ? <PctLine v={(payload ?? []).find((x: any) => x.dataKey === id)?.value} fmt={fmt} /> : null}
            {q.date !== date ? <div className="muted small">last price {fmtDate(q.date)}</div> : null}
            {ts.map((t) => (
              <div key={t.id} className="small" style={{ color: t.type === 'Sell' ? SELL : BUY }}>
                {t.type === 'Sell' ? '▼' : '▲'} {t.type} {t.quantity ? fmtQty(t.quantity) + ' units' : ''} for {fmtMoney(t.amount)} {t.currency}
                {t.quantity && t.currency === inst.currency ? ` (${fmtMoney(t.amount / t.quantity, { dp: 4 })} each)` : ''}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function PctLine({ v, fmt }: { v: unknown; fmt: (v: number) => string }) {
  return typeof v === 'number' ? <div className="small muted">{fmt(v)} over the period</div> : null;
}

// ---------- table ----------

type TableRow = { date: ISODate; close: number; source: string; change: number | null; trades: Tx[] };

/** The stored prices of one instrument, or the EUR/RON rates (id 'FX'), as a table. */
function PriceTable({ p, id, ids, from, onPick }: { p: Portfolio; id: string; ids: Instrument[]; from: ISODate; onPick: (id: string) => void }) {
  const fx = id === 'FX';
  const inst = fx ? null : p.byId.get(id)!;
  const unit = fx ? 'RON per EUR' : inst!.currency;
  const [scope, setScope] = useState<string>('period'); // 'period' | 'all' | a year
  const [order, setOrder] = useViewPref<'new' | 'old'>('history.order', 'new', { ok: oneOf<'new' | 'old'>('new', 'old') });
  const [limit, setLimit] = useState(60);
  const series: Array<{ date: ISODate; close: number; source: string }> = useMemo(
    () => (fx ? p.fxSeries().map((r) => ({ date: r.date, close: r.rate, source: r.source })) : p.priceSeries(id)),
    [p, id, fx]
  );
  const years = useMemo(() => [...new Set(series.map((x) => x.date.slice(0, 4)))].sort().reverse(), [series]);
  const rows = useMemo(() => {
    const trades = new Map<ISODate, Tx[]>();
    if (!fx) for (const t of tradesOf(p, id)) trades.set(t.date, [...(trades.get(t.date) ?? []), t]);
    const out: TableRow[] = series.map((x, i) => ({ ...x, change: i ? x.close / series[i - 1].close - 1 : null, trades: trades.get(x.date) ?? [] }));
    const kept = out.filter((x) => (scope === 'all' ? true : scope === 'period' ? x.date >= from : x.date.startsWith(scope)));
    return order === 'new' ? kept.reverse() : kept;
  }, [p, id, fx, series, from, scope, order]);
  const name = fx ? 'EUR/RON (ECB reference rate)' : inst!.name;

  const csv = () => {
    const lines = [`Date;${fx ? 'Rate' : 'Close'};Unit;Change;Source;Trades`];
    for (const r of rows)
      lines.push([r.date, String(r.close).replace('.', ','), unit, r.change == null ? '' : (r.change * 100).toFixed(2).replace('.', ',') + '%', SRC[r.source] ?? r.source, r.trades.map((t) => `${t.type} ${t.quantity ?? ''}`.trim()).join(' / ')].join(';'));
    download(`${fx ? 'EUR-RON rates' : id + ' prices'}.csv`, '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  };

  return (
    <div className="section panel stack" id="table">
      <div className="row wrap" style={{ justifyContent: 'space-between', gap: 12 }}>
        <h2 style={{ margin: 0 }}>Stored {fx ? 'rates' : 'prices'}</h2>
        <div className="row wrap" style={{ gap: 12 }}>
          <Field label="Show">
            <select className="input" value={id} onChange={(e) => (onPick(e.target.value), setLimit(60))}>
              {ids.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.id} · {i.name}
                </option>
              ))}
              <option value="FX">EUR/RON · exchange rate</option>
            </select>
          </Field>
          <Field label="Dates">
            <select className="input" value={scope} onChange={(e) => (setScope(e.target.value), setLimit(60))}>
              <option value="period">The chart's period</option>
              <option value="all">All dates</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Order">
            <Seg<'new' | 'old'>
              value={order}
              onChange={setOrder}
              ariaLabel="Order"
              options={[
                ['new', 'Newest first'],
                ['old', 'Oldest first']
              ]}
            />
          </Field>
          <button className="btn" style={{ alignSelf: 'end' }} onClick={csv}>
            <Icon name="download" /> CSV
          </button>
        </div>
      </div>
      <p className="tip">
        {rows.length.toLocaleString('en-GB')} {fx ? 'rates' : 'prices'} for {name}, in {unit}.{' '}
        {fx
          ? 'Every transaction is converted at the rate of its own date (or the rate you typed on it).'
          : 'Where two sources gave a price for the same day, the one used is shown (typed beats pasted beats workbook beats automatic beats your trade price).'}
      </p>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Date</th>
              <th className="r">{fx ? 'RON per EUR' : 'Close / NAV'}</th>
              <th className="r">Change</th>
              <th>Source</th>
              {fx ? null : <th>Your trades</th>}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((r) => (
              <tr key={r.date}>
                <td>{fmtDate(r.date)}</td>
                <td className="r money">{fmtMoney(r.close, { dp: 4 })}</td>
                <td className={cx('r', r.change != null && (r.change > 0 ? 'pos-cell' : r.change < 0 ? 'neg-cell' : ''))}>{r.change == null ? '' : fmtPct(r.change, { sign: true, dp: 2 })}</td>
                <td>
                  <span className="src">{SRC[r.source] ?? r.source}</span>
                </td>
                {fx ? null : (
                  <td>
                    {r.trades.map((t) => (
                      <div key={t.id} className="small" style={{ color: t.type === 'Sell' ? SELL : BUY }}>
                        {t.type === 'Sell' ? '▼' : '▲'} {t.type} {t.quantity ? fmtQty(t.quantity) : ''}
                      </div>
                    ))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit ? (
        <button className="btn" onClick={() => setLimit((l) => l + 120)}>
          Show more ({rows.length - limit} left)
        </button>
      ) : null}
    </div>
  );
}

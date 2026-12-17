import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CcySwitch } from '../components/CcySwitch';
import { DrillMoney } from '../components/DrillDown';
import { oneOf, useViewPref } from '../lib/view';
import { usePortfolio } from '../lib/usePortfolio';
import { fmtDate, fmtMoney, fmtQty, today, daysBetween } from '../lib/util';
import { Icon, Kpi, Modal, Money, PageHead, Pct, Seg } from '../components/ui';
import { PriceChart } from '../components/charts';
import { useTxEditor } from '../App';
import type { HoldingValue } from '../lib/calc/engine';
import { classColour } from '../lib/defaults';
import { RefreshButton } from './Overview';

const SRC: Record<string, string> = { manual: 'typed', paste: 'pasted', workbook: 'workbook', yahoo: 'Yahoo', zf: 'ZF.ro', trade: 'your trade' };

type Sort = 'value' | 'name' | 'gain' | 'pct';

export default function Holdings() {
  const { p, ccy } = usePortfolio();
  const { id } = useParams();
  const nav = useNavigate();
  const d = today();
  const [showClosed, setShowClosed] = useViewPref('holdings.closed', false);
  const [sort, setSort] = useViewPref<Sort>('holdings.sort', 'value', { ok: oneOf<Sort>('value', 'name', 'gain', 'pct') });
  const v = useMemo(() => p.valuation(d, ccy), [p, ccy, d]);
  const costs = useMemo(() => p.costs(d), [p, d]);
  const all = useMemo(() => p.period(p.start, d, ccy), [p, ccy, d]);
  const rows = v.holdings
    .map((h) => {
      const c = costs.get(h.instrument.id);
      const cost = c?.cost[ccy] ?? 0;
      const unreal = h.value != null ? h.value - cost : null;
      const income = c?.income[ccy] ?? 0;
      const realised = c?.realised[ccy] ?? 0;
      return { h, cost, unreal, income, realised, total: unreal != null ? unreal + income + realised : null };
    })
    .sort((a, b) => {
      const pct = (r: typeof a) => (r.cost && r.total != null ? r.total / r.cost : -Infinity);
      if (sort === 'name') return a.h.instrument.name.localeCompare(b.h.instrument.name);
      if (sort === 'gain') return (b.total ?? -Infinity) - (a.total ?? -Infinity);
      if (sort === 'pct') return pct(b) - pct(a);
      return (b.h.value ?? 0) - (a.h.value ?? 0);
    });
  const closed = [...costs.values()].filter((c) => !v.holdings.some((h) => h.instrument.id === c.instrumentId));
  const tot = rows.reduce((s, r) => ({ value: s.value + (r.h.value ?? 0), cost: s.cost + r.cost, unreal: s.unreal + (r.unreal ?? 0), income: s.income + r.income + r.realised, total: s.total + (r.total ?? 0) }), { value: 0, cost: 0, unreal: 0, income: 0, total: 0 });

  return (
    <>
      <PageHead title="Holdings" sub={`What you own on ${fmtDate(d)}, valued in ${ccy}. Cost is what you paid, at each purchase's own exchange rate.`}>
        <CcySwitch />
        <RefreshButton />
      </PageHead>
      <div className="kpis">
        <Kpi label="Portfolio value" sub={`Holdings ${fmtMoney(v.investedValue)} + cash ${fmtMoney(v.cashValue)}`}>
          <Money v={v.total} cur={ccy} />
        </Kpi>
        <Kpi label="Money put in" sub="Opening capital + savings − withdrawals">
          <DrillMoney v={all.netAdded} cur={ccy} q={{ title: 'Money put in', kind: 'external', first: p.start, last: d }} />
        </Kpi>
        <Kpi label="Total gain" sub={<><Pct v={all.netAdded ? all.gain / all.netAdded : null} /> on money put in</>}>
          <Money v={all.gain} sign tone cur={ccy} />
        </Kpi>
        <Kpi label="Unrealised gain" sub={<><Pct v={tot.cost ? tot.unreal / tot.cost : null} /> on cost of holdings {fmtMoney(tot.cost)}</>}>
          <Money v={tot.unreal} sign tone cur={ccy} />
        </Kpi>
      </div>

      <div className="list-tools">
        <span className="list-tools-label">Sort by</span>
        <Seg<Sort> value={sort} onChange={setSort} options={[['value', 'Value'], ['name', 'Name'], ['gain', 'Total return'], ['pct', 'Return %']]} ariaLabel="Sort holdings by" />
      </div>
      <div className="panel flush table-wrap" style={{ marginTop: 12 }}>
        <table className="t">
          <thead>
            <tr>
              <th>Instrument</th>
              <th className="r">Units / face</th>
              <th className="r">Price</th>
              <th className="r">Value</th>
              <th className="r" title="Share of the portfolio value, cash included">% of portfolio</th>
              <th className="r" title="What you paid for the units you still hold (average cost)">Cost</th>
              <th className="r">Unrealised</th>
              <th className="r">Income</th>
              <th className="r">Total return</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ h, cost, unreal, income, realised, total }, i) => (
              <tr key={h.instrument.id} className="click" onClick={() => nav(`/holdings/${encodeURIComponent(h.instrument.id)}`)}>
                <td>
                  <div style={{ fontWeight: 550 }}>
                    <i className="swatch" style={{ background: classColour(h.instrument.assetClass, i), marginRight: 8 }} />
                    {h.instrument.name}
                  </div>
                  <div className="code">
                    {h.instrument.id} · {h.instrument.assetClass}
                  </div>
                </td>
                <td className="r">{fmtQty(h.units)}</td>
                <td className="r">
                  {h.instrument.kind === 'Bond' && h.instrument.provider === 'par' ? (
                    <>
                      <span>par</span>
                      <div className="code">+{fmtMoney(h.accrued)} accrued</div>
                    </>
                  ) : h.quote ? (
                    <>
                      <span className="money">
                        {fmtMoney(h.quote.close, { dp: h.quote.close < 10 ? 4 : 2 })} <span className="cur">{h.instrument.currency}</span>
                      </span>
                      <div className="code">
                        {fmtDate(h.quote.date, false)} · <span className={h.stale ? 'badge warn' : 'src'}>{h.stale ? `${daysBetween(h.quote.date, d)}d old` : SRC[h.quote.source]}</span>
                      </div>
                    </>
                  ) : (
                    <span className="badge bad">no price</span>
                  )}
                </td>
                <td className="r">
                  <Money v={h.value} />
                </td>
                <td className="r">
                  <Pct v={v.total ? (h.value ?? 0) / v.total : null} sign={false} tone={false} />
                </td>
                <td className="r">
                  <Money v={cost} />
                </td>
                <td className="r">
                  <Money v={unreal} sign tone />
                  <div className="code">
                    <Pct v={cost && unreal != null ? unreal / cost : null} />
                  </div>
                </td>
                <td className="r">
                  <Money v={income + realised} />
                  {income + realised ? (
                    <div className="code">
                      <Pct v={cost ? (income + realised) / cost : null} />
                    </div>
                  ) : null}
                </td>
                <td className="r">
                  <Money v={total} sign tone />
                  <div className="code">
                    <Pct v={cost && total != null ? total / cost : null} />
                  </div>
                </td>
              </tr>
            ))}
            <tr>
              <td>
                <div style={{ fontWeight: 550 }}>Cash</div>
                <div className="code">
                  {fmtMoney(v.cash.RON)} RON · {fmtMoney(v.cash.EUR)} EUR{v.reserved.RON || v.reserved.EUR ? ` · reserved ${fmtMoney(v.reserved.RON)} RON, ${fmtMoney(v.reserved.EUR)} EUR` : ''}
                </div>
              </td>
              <td />
              <td />
              <td className="r">
                <Money v={v.cashValue} />
              </td>
              <td className="r">
                <Pct v={v.total ? v.cashValue / v.total : null} sign={false} tone={false} />
              </td>
              <td colSpan={4} />
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td />
              <td />
              <td className="r">
                <Money v={v.total} />
              </td>
              <td className="r">100%</td>
              <td className="r">
                <Money v={tot.cost} />
              </td>
              <td className="r">
                <Money v={tot.unreal} sign tone />
                <div className="code">
                  <Pct v={tot.cost ? tot.unreal / tot.cost : null} />
                </div>
              </td>
              <td className="r">
                <Money v={tot.income} />
                <div className="code">
                  <Pct v={tot.cost ? tot.income / tot.cost : null} />
                </div>
              </td>
              <td className="r">
                <Money v={tot.total} sign tone />
                <div className="code">
                  <Pct v={tot.cost ? tot.total / tot.cost : null} />
                </div>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="tip" style={{ marginTop: 8 }}>
        Cost uses the average-cost method. Income column = coupons, dividends and realised gains on sales. Percentages under Unrealised, Income and Total return are on the cost of that holding; the total row's on the cost of all holdings. Total return = unrealised + income. Money put in (top) is what you added overall, cash included, so total gain = portfolio value − money put in. All in {ccy}, so for EUR funds bought with RON (and the other way round) it includes the exchange-rate effect.
      </p>

      {closed.length ? (
        <div className="section">
          <button className="btn ghost sm" onClick={() => setShowClosed(!showClosed)}>
            {showClosed ? 'Hide' : 'Show'} {closed.length} closed position{closed.length > 1 ? 's' : ''}
          </button>
          {showClosed ? (
            <div className="panel flush" style={{ marginTop: 8 }}>
              <table className="t">
                <tbody>
                  {closed.map((c) => (
                    <tr key={c.instrumentId} className="click" onClick={() => nav(`/holdings/${encodeURIComponent(c.instrumentId)}`)}>
                      <td>{p.byId.get(c.instrumentId)?.name ?? c.instrumentId}</td>
                      <td className="r">
                        Realised <Money v={c.realised[ccy]} sign tone /> · income <Money v={c.income[ccy]} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      {id ? <HoldingDetail id={decodeURIComponent(id)} h={v.holdings.find((x) => x.instrument.id === decodeURIComponent(id))} onClose={() => nav('/holdings')} /> : null}
    </>
  );
}

function HoldingDetail({ id, h, onClose }: { id: string; h?: HoldingValue; onClose: () => void }) {
  const { p, ccy } = usePortfolio();
  const openTx = useTxEditor();
  const inst = p.byId.get(id);
  const c = p.costs(today()).get(id);
  const txs = p.txs.filter((t) => t.instrumentId === id).reverse();
  const series = p.priceSeries(id).filter((x) => x.date >= p.start || x.date >= (txs[txs.length - 1]?.date ?? '9999'));
  if (!inst) return null;
  const avgLocal = (() => {
    // average price per unit in the instrument's currency, for comparing with the quote
    if (!c || c.units <= 0) return null;
    return c.cost[inst.currency] / c.units;
  })();
  const b = inst.bond;
  return (
    <Modal title={inst.name} onClose={onClose} wide>
      <div className="code" style={{ marginBottom: 12 }}>
        {inst.id} · {inst.kind} · {inst.assetClass} · priced in {inst.currency}
        {inst.isin ? ` · ${inst.isin}` : ''}
      </div>
      <div className="kpis">
        <Kpi label="Units / face">{fmtQty(h?.units ?? 0)}</Kpi>
        <Kpi label={`Value (${ccy})`}>
          <Money v={h?.value ?? 0} />
        </Kpi>
        <Kpi label={`Average cost per unit (${inst.currency})`} sub={h?.quote && avgLocal ? <>Now {fmtMoney(h.quote.close, { dp: 4 })}</> : undefined}>
          {avgLocal != null ? fmtMoney(avgLocal, { dp: 4 }) : '–'}
        </Kpi>
        <Kpi label={`Income received (${ccy})`}>
          <Money v={c?.income[ccy] ?? 0} />
        </Kpi>
      </div>
      {inst.kind === 'Bond' ? (
        <p className="notice info" style={{ marginTop: 16 }}>
          {b?.coupon && b.maturity && b.accrualStart ? (
            <>
              Coupon {(b.coupon * 100).toFixed(2)}% a year, paid each {fmtDate(b.accrualStart, false)}; matures {fmtDate(b.maturity)}. Accrued now: <b>{fmtMoney(h?.accrued ?? 0)} {inst.currency}</b>.
            </>
          ) : (
            <>Bond terms are incomplete: it is carried at par and coupons count when paid. Add accrual start, maturity and coupon on Instruments.</>
          )}
        </p>
      ) : series.length > 1 ? (
        <div className="section" style={{ marginTop: 16 }}>
          <PriceChart data={series.map((x) => ({ date: x.date, close: x.close }))} ccy={inst.currency} marks={txs.filter((t) => t.type === 'Buy' || t.type === 'Sell').map((t) => ({ date: t.date, label: t.type }))} />
          <p className="tip">Dashed lines mark your buys and sells.</p>
        </div>
      ) : null}
      <div className="section-head" style={{ marginTop: 16 }}>
        <h3>Transactions</h3>
        <button className="btn sm" onClick={() => openTx({ type: 'Buy', instrumentId: id, currency: inst.kind === 'ETF' ? 'RON' : inst.currency })}>
          <Icon name="plus" size={16} /> Record a trade
        </button>
      </div>
      <div className="panel flush table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th className="r">Units</th>
              <th className="r">Amount</th>
              <th className="r">Per unit</th>
            </tr>
          </thead>
          <tbody>
            {txs.map((t) => (
              <tr key={t.id} className="click" onClick={() => openTx(t)}>
                <td>{fmtDate(t.date)}</td>
                <td>{t.type}</td>
                <td className="r">{t.quantity ? fmtQty(t.quantity) : ''}</td>
                <td className="r">
                  <Money v={t.amount} cur={t.currency} />
                </td>
                <td className="r code">{t.quantity ? fmtMoney(t.amount / t.quantity, { dp: 4 }) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

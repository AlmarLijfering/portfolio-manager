import { useMemo } from 'react';
import { CcySwitch } from '../components/CcySwitch';
import { DrillMoney } from '../components/DrillDown';
import { usePortfolio } from '../lib/usePortfolio';
import { incomeByYear, savingsPlan, upcoming } from '../lib/calc/analytics';
import { monthEnd, monthLabel, today } from '../lib/util';
import { Empty, Money, PageHead } from '../components/ui';
import { EventRow } from './Overview';
import { useTxEditor } from '../App';

export default function Income() {
  const { p, ccy } = usePortfolio();
  const openTx = useTxEditor();
  const d = today();
  const events = useMemo(() => upcoming(p, d, 12), [p, d]);
  const income = useMemo(() => incomeByYear(p, ccy), [p, ccy]);
  const plan = useMemo(() => savingsPlan(p, d), [p, d]);
  const instrumentsWithIncome = [...new Set(income.flatMap((y) => [...y.byInstrument.keys()]))];
  const planYears = [...new Set(plan.map((m) => m.month.slice(0, 4)))].reverse();

  return (
    <>
      <PageHead title="Income & events" sub="Coupons, dividends and interest received; what is due next; and your monthly savings plan.">
        <CcySwitch />
      </PageHead>

      <div className="section-head">
        <h2>Next 12 months</h2>
      </div>
      {events.length ? (
        <div className="panel flush">
          {events.map((e, i) => (
            <EventRow
              key={i}
              e={e}
              action={
                e.done ? null : (
                  <button
                    className="btn sm"
                    onClick={() =>
                      openTx(
                        e.kind === 'coupon'
                          ? { type: 'Coupon', date: e.date, instrumentId: e.instrumentId, currency: e.ccy, amount: Math.round(e.amount * 100) / 100 }
                          : e.kind === 'maturity'
                            ? { type: 'Redemption', date: e.date, instrumentId: e.instrumentId, currency: e.ccy, quantity: e.amount, amount: e.amount }
                            : { type: 'Savings', date: e.date, currency: e.ccy, amount: e.amount }
                      )
                    }
                  >
                    Record
                  </button>
                )
              }
            />
          ))}
        </div>
      ) : (
        <Empty title="Nothing scheduled">Bond coupons and maturities appear here once a bond has its accrual start, maturity and coupon filled in on Instruments. Savings targets come from Settings.</Empty>
      )}
      <p className="tip" style={{ marginTop: 8 }}>
        "Record" opens a prefilled transaction: check the amount against your statement before saving. A maturing state bond pays its last coupon and the principal on the same day; record them as a Coupon and a Redemption.
      </p>

      <div className="section">
        <div className="section-head">
          <h2>Income received ({ccy})</h2>
        </div>
        {income.length ? (
          <div className="panel flush table-wrap">
            <table className="t">
              <thead>
                <tr>
                  <th>Source</th>
                  {income.map((y) => (
                    <th key={y.year} className="r">
                      {y.year}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {instrumentsWithIncome.map((k) => (
                  <tr key={k}>
                    <td>{p.byId.get(k)?.name ?? k}</td>
                    {income.map((y) => (
                      <td key={y.year} className="r">
                        <DrillMoney v={y.byInstrument.get(k) ?? 0} q={{ title: `${p.byId.get(k)?.name ?? k} · ${y.year}`, kind: 'received', source: k, first: `${y.year}-01-01`, last: `${y.year}-12-31` }} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  {income.map((y) => (
                    <td key={y.year} className="r">
                      <DrillMoney v={y.total} q={{ title: `Income received · ${y.year}`, kind: 'received', first: `${y.year}-01-01`, last: `${y.year}-12-31` }} />
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="muted">No income recorded yet. Your ETFs are accumulating (they reinvest dividends), so income comes from bond coupons and cash interest.</p>
        )}
      </div>

      <div className="section">
        <div className="section-head">
          <h2>Savings plan</h2>
          <span className="hint">Targets from Settings · actual = Savings rows in that month</span>
        </div>
        {plan.length ? (
          planYears.map((y) => {
            const ms = plan.filter((m) => m.month.startsWith(y));
            const tot = ms.reduce((s, m) => ({ te: s.te + m.target.EUR, ae: s.ae + m.actual.EUR, tr: s.tr + m.target.RON, ar: s.ar + m.actual.RON }), { te: 0, ae: 0, tr: 0, ar: 0 });
            return (
              <div key={y} className="panel flush table-wrap" style={{ marginBottom: 16 }}>
                <table className="t">
                  <thead>
                    <tr>
                      <th>{y}</th>
                      <th className="r">EUR target</th>
                      <th className="r">EUR saved</th>
                      <th className="r">RON target</th>
                      <th className="r">RON saved</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {ms
                      .slice()
                      .reverse()
                      .map((m) => {
                        const ok = m.actual.EUR >= m.target.EUR - 0.01 && m.actual.RON >= m.target.RON - 0.01;
                        return (
                          <tr key={m.month}>
                            <td>{monthLabel(m.month)}</td>
                            <td className="r">
                              <Money v={m.target.EUR} />
                            </td>
                            <td className="r">
                              <DrillMoney v={m.actual.EUR} q={{ title: `EUR saved · ${monthLabel(m.month)}`, kind: 'savings', currency: 'EUR', first: m.month, last: monthEnd(m.month) }} />
                            </td>
                            <td className="r">
                              <Money v={m.target.RON} />
                            </td>
                            <td className="r">
                              <DrillMoney v={m.actual.RON} q={{ title: `RON saved · ${monthLabel(m.month)}`, kind: 'savings', currency: 'RON', first: m.month, last: monthEnd(m.month) }} />
                            </td>
                            <td className="r">
                              <span className={`badge ${ok ? 'good' : m.month.slice(0, 7) === d.slice(0, 7) ? '' : 'warn'}`}>{ok ? 'met' : m.month.slice(0, 7) === d.slice(0, 7) ? 'open' : 'short'}</span>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Year</td>
                      <td className="r">
                        <Money v={tot.te} />
                      </td>
                      <td className="r">
                        <Money v={tot.ae} />
                      </td>
                      <td className="r">
                        <Money v={tot.tr} />
                      </td>
                      <td className="r">
                        <Money v={tot.ar} />
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            );
          })
        ) : (
          <p className="muted">Set a monthly EUR and RON target in Settings to track it here.</p>
        )}
      </div>
    </>
  );
}

import { useMemo, useState } from 'react';
import { oneOf, useViewPref } from '../lib/view';
import { CcySwitch } from '../components/CcySwitch';
import { usePortfolio } from '../lib/usePortfolio';
import { allocation, splitNewMoney, TYPE_COLOURS, type AllocBy } from '../lib/calc/analytics';
import { classColour } from '../lib/defaults';
import { saveSettings } from '../lib/db';
import { fmtPct, today } from '../lib/util';
import { Field, Money, NumInput, PageHead, Pct, Seg, useToast } from '../components/ui';
import { Donut } from '../components/charts';
import type { Target } from '../lib/types';

export default function Allocation() {
  const { p, ccy, settings } = usePortfolio();
  const toast = useToast();
  const [by, setBy] = useViewPref<AllocBy>('allocation.by', 'type', { ok: oneOf<AllocBy>('type', 'class', 'instrument', 'currency') });
  const v = useMemo(() => p.valuation(today(), ccy), [p, ccy]);
  const slices = useMemo(() => allocation(v, by, settings.targets), [v, by, settings.targets]);
  const classSlices = useMemo(() => allocation(v, 'class', settings.targets), [v, settings.targets]);
  const [editing, setEditing] = useState<Record<string, number | null> | null>(null);
  const [cashIn, setCashIn] = useState<number | null>(null);
  const [band, setBand] = useState<number | null>(settings.driftBand * 100);
  const hasTargets = settings.targets.length > 0;
  const split = useMemo(() => (cashIn ? splitNewMoney(classSlices, v.total, cashIn) : []), [classSlices, v.total, cashIn]);

  const startEdit = () => {
    const m: Record<string, number | null> = {};
    for (const s of classSlices) m[s.key] = s.target != null ? Math.round(s.target * 1000) / 10 : Math.round(s.weight * 1000) / 10;
    setEditing(m);
  };
  const editSum = editing ? Object.values(editing).reduce<number>((a, b) => a + (b ?? 0), 0) : 0;
  const saveTargets = async () => {
    if (!editing) return;
    const targets: Target[] = Object.entries(editing)
      .filter(([, w]) => w && w > 0)
      .map(([assetClass, w]) => ({ assetClass, weight: (w as number) / 100 }));
    await saveSettings({ targets, driftBand: (band ?? 5) / 100 });
    setEditing(null);
    toast('Targets saved');
  };

  return (
    <>
      <PageHead title="Allocation" sub={`How your ${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(v.total)} ${ccy} is spread, and how far it is from the mix you chose.`}>
        <Seg<AllocBy> value={by} options={[['type', 'Type'], ['class', 'Asset class'], ['instrument', 'Instrument'], ['currency', 'Currency']]} onChange={setBy} />
        <CcySwitch />
      </PageHead>

      <div className="grid-2">
        <div className="panel flush table-wrap">
          <table className="t">
            <thead>
              <tr>
                <th>{by === 'type' ? 'Type' : by === 'class' ? 'Asset class' : by === 'instrument' ? 'Instrument' : 'Currency'}</th>
                <th className="r">Value</th>
                <th className="r">Weight</th>
                {by === 'class' && hasTargets ? (
                  <>
                    <th className="r">Target</th>
                    <th>Distance from target</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {slices.map((s, i) => {
                const off = s.drift != null && Math.abs(s.drift) > settings.driftBand;
                return (
                  <tr key={s.key}>
                    <td>
                      <i className="swatch" style={{ background: by === 'type' ? TYPE_COLOURS[s.key] ?? TYPE_COLOURS.Other : by === 'class' ? classColour(s.key, i) : ['#2f6b4f', '#3c6e91', '#7a3b5e', '#c8921a', '#7fb89a', '#5b8fb0', '#a0607f', '#8a7b6a'][i % 8], marginRight: 8 }} />
                      {by === 'instrument' ? p.byId.get(s.key)?.name ?? s.key : s.key}
                    </td>
                    <td className="r">
                      <Money v={s.value} />
                    </td>
                    <td className="r">{fmtPct(s.weight)}</td>
                    {by === 'class' && hasTargets ? (
                      <>
                        <td className="r">{s.target != null ? fmtPct(s.target) : '–'}</td>
                        <td>
                          <div className="row" style={{ gap: 8 }}>
                            <div className="drift-cell" title={`${fmtPct(s.weight)} now, target ${fmtPct(s.target ?? 0)}`}>
                              <div className={`v ${off ? 'over' : ''}`} style={{ width: `${Math.min(100, s.weight * 200)}%` }} />
                              <div className="t" style={{ left: `${Math.min(100, (s.target ?? 0) * 200)}%` }} />
                            </div>
                            <span className={`badge ${off ? 'warn' : 'good'}`}>{s.drift == null ? '' : `${s.drift > 0 ? '+' : '−'}${Math.abs(s.drift * 100).toFixed(1)} pt`}</span>
                          </div>
                        </td>
                      </>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="panel">
          <Donut data={slices.map((s, i) => ({ key: by === 'instrument' ? p.byId.get(s.key)?.name ?? s.key : s.key, value: s.value, colour: by === 'type' ? TYPE_COLOURS[s.key] ?? TYPE_COLOURS.Other : by === 'class' ? classColour(s.key, i) : ['#2f6b4f', '#3c6e91', '#7a3b5e', '#c8921a', '#7fb89a', '#5b8fb0', '#a0607f', '#8a7b6a'][i % 8] }))} height={260} />
          {by === 'type' ? <p className="tip">ETFs are the exchange-traded equity funds, Gold the gold ETC, Bonds the state bonds (with accrued coupon), Index funds the BT Index Romania ROTX fund.</p> : null}
          {by === 'currency' ? <p className="tip">By the currency each instrument is priced in. The S&amp;P 500 and MSCI World ETFs you hold are EUR-hedged, so EUR is their real currency exposure.</p> : null}
        </div>
      </div>

      <div className="section panel">
        <div className="section-head">
          <h2>Target mix</h2>
          {!editing ? (
            <button className="btn sm" onClick={startEdit}>
              {hasTargets ? 'Change targets' : 'Set targets'}
            </button>
          ) : null}
        </div>
        {!editing ? (
          hasTargets ? (
            <p className="muted">
              {settings.targets.map((t) => `${t.assetClass} ${fmtPct(t.weight, { dp: 0 })}`).join(' · ')}. A class counts as off-target beyond ±{(settings.driftBand * 100).toFixed(0)} points.
            </p>
          ) : (
            <p className="muted">Choose the share you want in each asset class (for example 60% equity, 25% bonds, 15% gold). The app then shows how far you are from it and how to split new money to move back toward it. Your current weights are filled in as a starting point.</p>
          )
        ) : (
          <>
            <div className="filters">
              {Object.keys(editing).map((k) => (
                <Field key={k} label={`${k} %`}>
                  <NumInput value={editing[k]} onChange={(x) => setEditing({ ...editing, [k]: x })} />
                </Field>
              ))}
              <Field label="Off-target beyond (points)">
                <NumInput value={band} onChange={setBand} />
              </Field>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <span className={Math.abs(editSum - 100) < 0.05 ? 'badge good' : 'badge warn'}>Total {editSum.toFixed(1)}%</span>
              <span className="spacer" />
              <button className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={Math.abs(editSum - 100) >= 0.05} onClick={saveTargets}>
                Save targets
              </button>
            </div>
          </>
        )}
      </div>

      {hasTargets ? (
        <div className="section panel">
          <div className="section-head">
            <h2>Split new money</h2>
          </div>
          <p className="tip">Rebalancing with new money, without selling: the classes furthest below their target get topped up first, anything left follows your targets. This is arithmetic on your own targets, not advice on what to buy.</p>
          <div className="row" style={{ marginTop: 12, maxWidth: 320 }}>
            <Field label={`Amount to invest (${ccy})`}>
              <NumInput value={cashIn} onChange={setCashIn} placeholder="e.g. 2000" />
            </Field>
          </div>
          {split.length ? (
            <table className="t" style={{ marginTop: 12 }}>
              <thead>
                <tr>
                  <th>Asset class</th>
                  <th className="r">Put in</th>
                  <th className="r">Weight after</th>
                  <th className="r">Target</th>
                  <th>Instruments you hold in it</th>
                </tr>
              </thead>
              <tbody>
                {split.map((s) => (
                  <tr key={s.key}>
                    <td>{s.key}</td>
                    <td className="r">
                      <Money v={s.amount} cur={ccy} />
                    </td>
                    <td className="r">
                      <Pct v={s.after} sign={false} tone={false} />
                    </td>
                    <td className="r">{fmtPct(settings.targets.find((t) => t.assetClass === s.key)?.weight ?? 0)}</td>
                    <td className="muted small">
                      {p.instruments
                        .filter((i) => i.assetClass === s.key && !i.archived)
                        .map((i) => i.id)
                        .join(', ') || '–'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { usePortfolio } from '../lib/usePortfolio';
import { db } from '../lib/db';
import { helperUrl, refreshAll, store, type RefreshLine } from '../lib/prices/fetch';
import { parsePasted } from '../lib/prices/parse';
import { addMonths, addYears, daysBetween, fmtDate, fmtMoney, fmtPct, today } from '../lib/util';
import { helpFor, isRotx, ROTX_PAGE, safeUrl, yahooPage } from '../lib/prices/help';
import { ImportFile, ImportMany } from '../components/ImportPrices';
import { PriceChart } from '../components/charts';
import { Field, Icon, Modal, NumInput, PageHead, Seg, useToast } from '../components/ui';
import type { Instrument } from '../lib/types';

const SRC: Record<string, string> = { manual: 'typed', paste: 'pasted', workbook: 'workbook', yahoo: 'Yahoo', zf: 'ZF.ro', trade: 'your trade', ecb: 'ECB' };

export function sourceLink(i: Instrument): string | null {
  if (i.provider === 'zf' && i.symbol) return `https://www.zf.ro/fonduri-mutuale/${i.symbol}`;
  if (i.provider === 'yahoo' && i.symbol) return yahooPage(i.symbol);
  if (isRotx(i)) return ROTX_PAGE;
  return null;
}

export default function Prices() {
  const { p, settings } = usePortfolio();
  const toast = useToast();
  const d = today();
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<RefreshLine[] | null>(null);
  const [paste, setPaste] = useState<string | null>(null); // instrument id or 'FX'
  const [typed, setTyped] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null); // instrument id
  const [many, setMany] = useState(false);
  const nav = useNavigate();
  const units = useMemo(() => p.positions(d).units, [p, d]);
  const fx = p.latestFx();
  const list = p.instruments.filter((i) => !i.archived && !(i.kind === 'Bond' && i.provider === 'par'));

  return (
    <>
      <PageHead title="Prices & FX" sub="Where each price comes from and how fresh it is. Typed and pasted prices always win over automatic ones on the same day.">
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setLines([]);
            await refreshAll((l) => setLines((x) => [...(x ?? []), l]));
            setBusy(false);
          }}
        >
          <Icon name="refresh" /> {busy ? 'Refreshing…' : 'Refresh now'}
        </button>
        <Link className="btn" to="/history">
          <Icon name="chart" /> Historical prices
        </Link>
        <button className="btn" onClick={() => setMany(true)}>
          <Icon name="upload" /> Import several funds
        </button>
      </PageHead>

      {!helperUrl() ? (
        <div className="notice" style={{ marginBottom: 16 }}>
          <b>Automatic ETF and fund prices are off.</b> Yahoo Finance and ZF.ro do not let a browser app read them directly, so they need the free price helper (5 minutes, once): <Link to="/settings/helper">Settings → Price helper</Link>. Until then, EUR/RON still updates from the ECB, and you can paste or type prices below.
        </div>
      ) : null}

      {lines || settings.lastRefreshLog ? (
        <div className="log" style={{ marginBottom: 16 }}>
          {lines ? lines.map((l) => `${l.ok ? '✓' : '✗'} ${l.id}: ${l.text}`).join('\n') || 'Starting…' : `Last refresh ${settings.lastRefreshAt ? new Date(settings.lastRefreshAt).toLocaleString('en-GB') : ''}\n${settings.lastRefreshLog!.join('\n')}`}
        </div>
      ) : null}

      <div className="panel flush table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Instrument</th>
              <th>Source</th>
              <th className="r">Latest</th>
              <th>Date</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((i) => {
              const q = p.priceOn(i.id, d);
              const age = q ? daysBetween(q.date, d) : null;
              const held = (units.get(i.id) ?? 0) > 0;
              const link = safeUrl(i.importHelp?.url) ?? sourceLink(i);
              return (
                <tr key={i.id}>
                  <td>
                    <div style={{ fontWeight: 550 }}>{i.name}</div>
                    <div className="code">
                      {i.id}
                      {held ? '' : ' · not held'}
                    </div>
                  </td>
                  <td>
                    <div>{i.provider === 'yahoo' ? `Yahoo ${i.symbol}` : i.provider === 'zf' ? 'ZF.ro fund page' : i.provider === 'par' ? 'Par' : 'Typed or pasted'}</div>
                    {link ? (
                      <a className="code" href={link} target="_blank" rel="noreferrer">
                        Open source page ↗
                      </a>
                    ) : null}
                  </td>
                  <td className="r">
                    {q ? (
                      <span className="money">
                        {fmtMoney(q.close, { dp: 4 })} <span className="cur">{i.currency}</span>
                      </span>
                    ) : (
                      <span className="badge bad">none</span>
                    )}
                  </td>
                  <td>
                    {q ? (
                      <>
                        {fmtDate(q.date)} <span className="src">{SRC[q.source]}</span>{' '}
                        {age! > settings.staleDays ? <span className="badge warn">{age} days old</span> : age! > 4 ? <span className="badge">{age} days</span> : null}
                      </>
                    ) : null}
                  </td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn sm" onClick={() => nav(`/history?id=${encodeURIComponent(i.id)}`)}>
                      History
                    </button>{' '}
                    <button className="btn sm" onClick={() => setTyped(i.id)}>
                      Type a price
                    </button>{' '}
                    <button className="btn sm" onClick={() => setPaste(i.id)}>
                      Paste history
                    </button>{' '}
                    <button className="btn sm" onClick={() => setImporting(i.id)} aria-label={`Import file for ${i.name}`}>
                      Import file
                    </button>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td>
                <div style={{ fontWeight: 550 }}>EUR/RON</div>
                <div className="code">RON per 1 EUR</div>
              </td>
              <td>
                <div>ECB reference rate</div>
                <a className="code" href="https://data.ecb.europa.eu/data/datasets/EXR/EXR.D.RON.EUR.SP00.A" target="_blank" rel="noreferrer">
                  Open source page ↗
                </a>
              </td>
              <td className="r">{fx ? fx.rate : <span className="badge bad">none</span>}</td>
              <td>{fx ? <>{fmtDate(fx.date)} <span className="src">{SRC[fx.source]}</span></> : null}</td>
              <td className="r" style={{ whiteSpace: 'nowrap' }}>
                <button className="btn sm" onClick={() => nav('/history?id=FX')}>
                  History
                </button>{' '}
                <button className="btn sm" onClick={() => setTyped('FX')}>
                  Type a rate
                </button>{' '}
                <button className="btn sm" onClick={() => setPaste('FX')}>
                  Paste history
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <FxPanel />

      <div className="section panel stack">
        <h2>BT Index Romania ROTX: getting the NAV</h2>
        <p>BT Asset Management's site blocks automated downloads, so the app does not depend on it. It uses three sources, best first, and the newest wins:</p>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>
            <b>Automatic, daily:</b> the latest published NAV (VUAN) from the fund's page on ZF.ro, through the price helper. Each refresh adds that day's value, so the history fills itself in from now on.
          </li>
          <li>
            <b>Paste:</b> open the BT page in your own browser (it works for people, just not for robots), select the table of dates and unit values, copy, and press <i>Paste history</i>. Romanian formats like 02.12.2026 and 67,4150 are understood. Use this to fill gaps.
          </li>
          <li>
            <b>Your own trades:</b> every ROTX buy reveals the NAV you paid (amount ÷ units). When nothing newer is published, the fund is valued at that price and the overview says so.
          </li>
        </ol>
        <p>
          <b>From a file:</b> BT offers the whole NAV history as one Excel file. Press <i>Import file</i> next to the fund for the steps and the link. You choose whether values already stored for the same dates are overwritten or only missing dates are filled in. Nothing is ever deleted.
        </p>
        <p className="tip">If the fund's NAV is older than {settings.staleDays} days the overview warns you. Change that limit in Settings.</p>
      </div>

      {importing && p.byId.has(importing) ? <ImportFile inst={p.byId.get(importing)!} onClose={() => setImporting(null)} /> : null}
      {many ? <ImportMany onClose={() => setMany(false)} /> : null}
      {paste ? <PasteDialog target={paste} onClose={() => setPaste(null)} /> : null}
      {typed ? (
        <TypeDialog
          target={typed}
          onClose={() => setTyped(null)}
          onSaved={() => {
            toast('Saved');
            setTyped(null);
          }}
        />
      ) : null}
    </>
  );
}

function TypeDialog({ target, onClose, onSaved }: { target: string; onClose: () => void; onSaved: () => void }) {
  const { p } = usePortfolio();
  const [date, setDate] = useState(today());
  const [val, setVal] = useState<number | null>(null);
  const inst = p.byId.get(target);
  return (
    <Modal
      title={target === 'FX' ? 'Type an EUR/RON rate' : `Type a price for ${target}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!val || val <= 0 || !date}
            onClick={async () => {
              if (target === 'FX') await db.fx.put({ id: date, date, rate: val!, source: 'manual' });
              else await db.prices.put({ id: `${target}|${date}`, instrumentId: target, date, close: val!, source: 'manual' });
              onSaved();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Date">
          <input className="input" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={target === 'FX' ? 'RON per EUR' : `Close / NAV in ${inst?.currency}`}>
          <NumInput value={val} onChange={setVal} placeholder={target === 'FX' ? '5.0000' : '0.0000'} />
        </Field>
      </div>
      <p className="tip" style={{ marginTop: 12 }}>
        A typed value replaces any automatic one for that day.
      </p>
    </Modal>
  );
}

function PasteDialog({ target, onClose }: { target: string; onClose: () => void }) {
  const { p, settings } = usePortfolio();
  const toast = useToast();
  const inst = p.byId.get(target);
  const help = inst ? helpFor(inst, settings) : undefined;
  const [text, setText] = useState('');
  const [col, setCol] = useState<number | null>(help?.column ?? 1);
  const r = useMemo(() => parsePasted(text, col ?? 1), [text, col]);
  const fx = target === 'FX';
  const last = fx ? p.latestFx()?.rate : inst ? p.priceOn(inst.id, today())?.close : undefined;
  const suspicious = last && r.points.length ? r.points.filter((x) => x.close / last > 3 || x.close / last < 0.33).length : 0;
  return (
    <Modal
      title={fx ? 'Paste EUR/RON history' : `Paste prices for ${inst?.name ?? target}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!r.points.length}
            onClick={async () => {
              if (fx) await db.fx.bulkPut(r.points.map((x) => ({ id: x.date, date: x.date, rate: x.close, source: 'manual' as const })));
              else if (inst) await store(inst, r.points, 'paste');
              toast(`${r.points.length} ${fx ? 'rates' : 'prices'} saved`);
              onClose();
            }}
          >
            Save {r.points.length || ''} {fx ? 'rates' : 'prices'}
          </button>
        </>
      }
    >
      <p className="tip" style={{ marginBottom: 12 }}>
        Copy the table from the source page (or a spreadsheet) and paste it here. One row per day: a date and a value. Headers, extra columns and blank lines are fine. Pasted values replace automatic ones for the same day.
        {safeUrl(help?.url) ? (
          <>
            {' '}
            <a href={safeUrl(help?.url)} target="_blank" rel="noreferrer">
              Open the source page ↗
            </a>
          </>
        ) : null}
      </p>
      <textarea className="input" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Data\tValoare titlu\n02.12.2026\t67,4150\n01.12.2026\t67,0110'} autoFocus />
      <div className="row wrap" style={{ marginTop: 12 }}>
        <Field label="Use number column">
          <NumInput value={col} onChange={setCol} />
        </Field>
        <div className="muted small" style={{ alignSelf: 'end', paddingBottom: 8 }}>
          {r.points.length ? (
            <>
              Read <b>{r.points.length}</b> rows, {fmtDate(r.points[0].date)} to {fmtDate(r.points[r.points.length - 1].date)}, latest value {r.points[r.points.length - 1].close}.
            </>
          ) : text ? (
            `No rows read yet: each row needs a date and ${(col ?? 1) > 1 ? `at least ${col} numbers. Does your table have fewer? Change the number column.` : 'a number.'}`
          ) : null}
          {r.skipped ? ` ${r.skipped} line${r.skipped > 1 ? 's' : ''} skipped.` : ''}
        </div>
      </div>
      {suspicious ? (
        <p className="notice bad" style={{ marginTop: 12 }}>
          {suspicious} value{suspicious > 1 ? 's are' : ' is'} far from the current {last}. Check that the right column is used (the unit value, not the total assets).
        </p>
      ) : null}
    </Modal>
  );
}

function FxPanel() {
  const { p } = usePortfolio();
  const d = today();
  const [range, setRange] = useState<'6M' | '1Y' | '3Y' | 'ALL'>('1Y');
  const from = range === '6M' ? addMonths(d, -6) : range === '1Y' ? addYears(d, -1) : range === '3Y' ? addYears(d, -3) : '0000';
  const data = useMemo(() => p.fxSeries().filter((r) => r.date >= from).map((r) => ({ date: r.date, close: r.rate })), [p, from]);
  const first = data[0]?.close;
  const last = data[data.length - 1]?.close;
  return (
    <div className="section panel stack">
      <div className="section-head">
        <h2>EUR against RON</h2>
        <div className="row wrap" style={{ gap: 12 }}>
          <Seg value={range} onChange={setRange} ariaLabel="Period" options={[['6M', '6M'], ['1Y', '1Y'], ['3Y', '3Y'], ['ALL', 'All']]} />
          <Link to="/history?id=FX" className="hint">
            All rates as a table
          </Link>
        </div>
      </div>
      {data.length > 1 ? (
        <>
          <p className="muted small">
            RON per 1 EUR, ECB reference rate. {fmtDate(data[0].date)}: {first} → {fmtDate(data[data.length - 1].date)}: {last} ({fmtPct(last / first - 1, { sign: true, dp: 2 })}; a higher rate means a weaker RON).
          </p>
          <PriceChart data={data} ccy="RON" height={220} />
        </>
      ) : (
        <p className="muted">No rates in this period yet. Press Refresh now.</p>
      )}
    </div>
  );
}

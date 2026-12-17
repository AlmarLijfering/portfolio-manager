import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePortfolio } from '../lib/usePortfolio';
import { applyImports, fileToText, planImport, planPoints, type ImportPlan } from '../lib/prices/importFile';
import { parseMany, type ManyResult } from '../lib/prices/importMany';
import { helpFor } from '../lib/prices/help';
import { downloadImportTemplate } from '../lib/excel';
import type { Instrument } from '../lib/types';
import { fmtDate, today } from '../lib/util';
import { HelpText, importable } from './ImportHelp';
import { Field, Icon, Modal, NumInput, useToast } from './ui';

const ACCEPT = '.xlsx,.xlsm,.csv,.txt,.tsv,text/csv,text/plain';
const s = (n: number) => (n === 1 ? '' : 's');
const KEEPS = 'Nothing is deleted. Dates you do not have yet are added, and existing prices stay unless you choose to overwrite them.';

const newest = (plan: ImportPlan) => plan.points[plan.points.length - 1].close;
/** Far from the latest stored price: probably the wrong column, currency or fund. Only the newest value counts: ROTX started at 10 RON in 2006. */
const isOdd = (plan: ImportPlan, last?: number) => !!last && !!plan.points.length && (newest(plan) / last > 2 || newest(plan) / last < 0.5);

function useSaved() {
  const toast = useToast();
  return (r: { written: number; undo: () => Promise<void> }, what: string) =>
    toast({
      text: `${r.written} price${s(r.written)} saved for ${what}`,
      action: { label: 'Undo', run: () => void r.undo().then(() => toast('Import undone')) }
    });
}

function Overwrite({ n, on, set }: { n: number; on: boolean; set: (v: boolean) => void }) {
  if (!n) return null;
  return (
    <label className="row" style={{ gap: 8 }}>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>
        Overwrite the {n} stored value{s(n)} with the file's. Unticked: only missing dates are filled in.
      </span>
    </label>
  );
}

/** Import a price file for one fund, with that fund's own help text. */
export function ImportFile({ inst, onClose }: { inst: Instrument; onClose: () => void }) {
  const { p, settings } = usePortfolio();
  const saved = useSaved();
  const help = helpFor(inst, settings);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [col, setCol] = useState<number | null>(help.column ?? 1);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const replan = async (t: string | null, c: number | null) => setPlan(t ? await planImport(inst.id, t, c ?? 1) : null);
  const toWrite = plan ? plan.added.length + (overwrite ? plan.differ.length : 0) : 0;
  const last = p.priceOn(inst.id, today())?.close;

  return (
    <Modal
      title={`Import prices: ${inst.name}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!plan || !toWrite || busy}
            onClick={async () => {
              setBusy(true);
              try {
                saved(await applyImports([{ id: inst.id, plan: plan! }], overwrite), inst.id);
                onClose();
              } catch (x) {
                setErr(`Nothing was saved: ${(x as Error).message}`);
                setBusy(false);
              }
            }}
          >
            {busy ? 'Saving…' : `Save ${toWrite || ''} price${s(toWrite)}`}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="notice">
          <div className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
            <b>How to get the file for {inst.id}</b>
            <Link to={`/settings/import-help?fund=${encodeURIComponent(inst.id)}`} className="small">
              Edit this help
            </Link>
          </div>
          <HelpText help={help} />
        </div>
        <div className="form-grid">
          <Field label="File" help="Excel (.xlsx), CSV or text, one row per day">
            <input
              className="input"
              type="file"
              accept={ACCEPT}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setErr(null);
                setFileName(f.name);
                setOverwrite(false);
                try {
                  const t = await fileToText(f);
                  setText(t);
                  await replan(t, col);
                } catch (x) {
                  setErr((x as Error).message);
                  setText(null);
                  setPlan(null);
                }
              }}
            />
          </Field>
          <Field label="Use number column" help="1 is the first number after the date">
            <NumInput
              value={col}
              onChange={(c) => {
                setCol(c);
                void replan(text, c);
              }}
            />
          </Field>
        </div>
        {err ? <p className="notice bad">{err}</p> : null}
        {plan && !plan.points.length ? <p className="notice">No rows with a date and a number were found. Try another number column.</p> : null}
        {plan?.points.length ? (
          <>
            <p>
              <b>{fileName}</b>: {plan.points.length} rows read, {fmtDate(plan.points[0].date)} to {fmtDate(plan.points[plan.points.length - 1].date)}, newest price {newest(plan)} {inst.currency}
              {plan.skipped ? `, ${plan.skipped} line${s(plan.skipped)} skipped` : ''}.
            </p>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              <li>
                <b>{plan.added.length}</b> date{s(plan.added.length)} not stored yet: will be added
              </li>
              <li>
                <b>{plan.same}</b> already stored with the same value: nothing to do
              </li>
              <li>
                <b>{plan.differ.length}</b> already stored with a different value
                {plan.differ.length ? `, e.g. ${fmtDate(plan.differ[0].date)}: stored ${plan.differ[0].was}, file ${plan.differ[0].close}` : ''}
              </li>
            </ul>
            <Overwrite n={plan.differ.length} on={overwrite} set={setOverwrite} />
            {isOdd(plan, last) ? (
              <p className="notice bad">
                The newest value in the file ({newest(plan)}) is far from the current {last}. Check that the right number column is used (the price per unit, not the total assets).
              </p>
            ) : null}
          </>
        ) : null}
        <p className="tip">{KEEPS}</p>
      </div>
    </Modal>
  );
}

interface FundPlan {
  name: string;
  id: string; // '' = do not import
  currency?: string;
  plan: ImportPlan | null;
}

/** Import one file with the prices of several funds: fund, date and price. */
export function ImportMany({ onClose }: { onClose: () => void }) {
  const { p } = usePortfolio();
  const saved = useSaved();
  const funds = p.instruments.filter(importable);
  const [fileName, setFileName] = useState('');
  const [res, setRes] = useState<ManyResult | null>(null);
  const [plans, setPlans] = useState<FundPlan[]>([]);
  const [overwrite, setOverwrite] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const wrongCcy = (x: FundPlan) => !!x.id && !!x.currency && x.currency !== p.byId.get(x.id)?.currency;
  const double = (x: FundPlan) => !!x.id && plans.filter((y) => y.id === x.id).length > 1;
  const use = plans.filter((x) => x.id && x.plan && !wrongCcy(x) && !double(x));
  const differ = use.reduce((n, x) => n + x.plan!.differ.length, 0);
  const toWrite = use.reduce((n, x) => n + x.plan!.added.length, 0) + (overwrite ? differ : 0);

  const read = async (f: File) => {
    setErr(null);
    setRes(null);
    setPlans([]);
    setOverwrite(false);
    setFileName(f.name);
    try {
      const r = parseMany(await fileToText(f), funds);
      if (r.error) return setErr(r.error);
      setPlans(await Promise.all(r.funds.map(async (x) => ({ name: x.name, id: x.id ?? '', currency: x.currency, plan: x.id ? await planPoints(x.id, x.points) : null }))));
      setRes(r);
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  const choose = async (n: number, id: string) => {
    const plan = id ? await planPoints(id, res!.funds[n].points) : null;
    setPlans((cur) => cur.map((x, k) => (k === n ? { ...x, id, plan } : x)));
  };
  const noteFor = (x: FundPlan): string | null => {
    if (!x.id || !x.plan) return 'Not saved: choose the fund';
    if (double(x)) return 'Not saved: this fund is chosen twice';
    if (wrongCcy(x)) return `Not saved: the file is in ${x.currency}, this fund is in ${p.byId.get(x.id)!.currency}`;
    const last = p.priceOn(x.id, today())?.close;
    return isOdd(x.plan, last) ? `Check this: newest ${newest(x.plan)} is far from the current ${last}` : null;
  };

  return (
    <Modal
      title="Import prices of several funds"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!toWrite || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const items = use.map((x) => ({ id: x.id, plan: x.plan! })).filter((x) => x.plan.added.length || (overwrite && x.plan.differ.length));
                saved(await applyImports(items, overwrite), items.length === 1 ? items[0].id : `${items.length} funds`);
                onClose();
              } catch (x) {
                setErr(`Nothing was saved: ${(x as Error).message}`);
                setBusy(false);
              }
            }}
          >
            {busy ? 'Saving…' : `Save ${toWrite || ''} price${s(toWrite)}`}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="notice">
          <b>One file, one row per price</b>
          <div className="table-wrap" style={{ margin: '8px 0' }}>
            <table className="t" style={{ width: 'auto' }}>
              <thead>
                <tr>
                  <th>Fund</th>
                  <th>Date</th>
                  <th className="r">Price</th>
                </tr>
              </thead>
              <tbody>
                {funds.slice(0, 3).map((i) => {
                  const q = p.priceOn(i.id, today());
                  return (
                    <tr key={i.id}>
                      <td>{i.id}</td>
                      <td>{q?.date ?? today()}</td>
                      <td className="r">{q?.close ?? '100.00'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small">Fund can be the ID, ISIN or name. The order of the columns does not matter and other columns are ignored. A date column with one column per fund works too.</p>
          <button className="btn sm" style={{ marginTop: 8 }} onClick={() => void downloadImportTemplate(p, funds)}>
            <Icon name="download" /> Download a template with your funds
          </button>
        </div>
        <Field label="File" help="Excel (.xlsx), CSV or text">
          <input className="input" type="file" accept={ACCEPT} onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
        </Field>
        {err ? <p className="notice bad">{err}</p> : null}
        {res ? (
          <>
            <p>
              <b>{fileName}</b>: {res.rows} price{s(res.rows)} read for {res.funds.length} fund{s(res.funds.length)}. Check them before you save.
            </p>
            <div className="table-wrap">
              <table className="t">
                <thead>
                  <tr>
                    <th>In the file</th>
                    <th>Save to</th>
                    <th>Period</th>
                    <th className="r">New</th>
                    <th className="r">Same</th>
                    <th className="r">Different</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.map((x, n) => {
                    const pts = res.funds[n].points;
                    const note = noteFor(x);
                    return (
                      <tr key={x.name}>
                        <td>
                          {x.name}
                          {note ? (
                            <div className="small" style={{ color: 'var(--plum)' }}>
                              {note}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <select className="input" style={{ minWidth: 130 }} value={x.id} aria-label={`Save ${x.name} to`} onChange={(e) => void choose(n, e.target.value)}>
                            <option value="">Do not import</option>
                            {funds.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.id}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {fmtDate(pts[0].date)}
                          {pts.length > 1 ? ` to ${fmtDate(pts[pts.length - 1].date)}` : ''}
                        </td>
                        <td className="r">{x.plan?.added.length ?? ''}</td>
                        <td className="r">{x.plan?.same ?? ''}</td>
                        <td className="r">{x.plan?.differ.length ?? ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Overwrite n={differ} on={overwrite} set={setOverwrite} />
            {res.problems.length ? (
              <div className="notice">
                <b>
                  {res.problems.length} line{s(res.problems.length)} skipped
                </b>
                {res.problems.slice(0, 5).map((x, n) => (
                  <div key={n} className="small">
                    Line {x.line}: {x.why}
                  </div>
                ))}
                {res.problems.length > 5 ? <div className="small">…and {res.problems.length - 5} more</div> : null}
              </div>
            ) : null}
          </>
        ) : null}
        <p className="tip">{KEEPS}</p>
      </div>
    </Modal>
  );
}

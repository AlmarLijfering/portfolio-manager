import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePortfolio } from '../lib/usePortfolio';
import { db, saveSettings } from '../lib/db';
import { fill, firstVersion, GENERAL_TEMPLATE, helpFor, helpParts, safeUrl } from '../lib/prices/help';
import type { ImportHelp, Instrument } from '../lib/types';
import { Field, NumInput, useToast } from './ui';

export const importable = (i: Instrument) => !i.archived && !(i.kind === 'Bond' && i.provider === 'par');

const Line = ({ text }: { text: string }) => (
  <>
    {helpParts(text).map((x, n) =>
      x.href ? (
        <a key={n} href={x.href} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>
          {x.text}
        </a>
      ) : x.bold ? (
        <b key={n}>{x.text}</b>
      ) : (
        <span key={n}>{x.text}</span>
      )
    )}
  </>
);

/** The help text of one fund: source link, numbered steps, then notes. */
export function HelpText({ help }: { help: ImportHelp }) {
  const lines = help.steps.split('\n').map((l) => l.trim()).filter(Boolean);
  const notes = lines.filter((l) => /^note:/i.test(l));
  const steps = lines.filter((l) => !/^note:/i.test(l));
  const url = safeUrl(help.url);
  return (
    <>
      {url ? (
        <p style={{ marginTop: 6 }}>
          <a href={url} target="_blank" rel="noreferrer">
            Open the source page ({new URL(url).hostname.replace(/^www\./, '')}) ↗
          </a>
        </p>
      ) : null}
      <ol style={{ margin: '6px 0 0', paddingLeft: 20 }}>
        {steps.map((l, n) => (
          <li key={n}>
            <Line text={l} />
          </li>
        ))}
      </ol>
      {notes.map((l, n) => (
        <p key={n} className="small" style={{ marginTop: 6 }}>
          <Line text={l} />
        </p>
      ))}
    </>
  );
}

/** Settings → Import help: the text shown when importing a price file, per fund, plus the general template. */
export function ImportHelpSettings() {
  const { p, settings } = usePortfolio();
  const [q, setQ] = useSearchParams();
  const funds = p.instruments.filter(importable);
  const pick = q.get('fund') ?? funds[0]?.id ?? 'template';
  const inst = funds.find((i) => i.id === pick);
  return (
    <div className="panel stack">
      <p className="tip">
        The steps you see behind <b>Import file</b> on <Link to="/prices">Prices &amp; FX</Link>. Every fund starts with a first version: change it when a website changes. The texts sync to your other devices.
      </p>
      <Field label="Help text for">
        <select className="input" value={inst ? inst.id : 'template'} onChange={(e) => setQ({ fund: e.target.value }, { replace: true })}>
          {funds.map((i) => (
            <option key={i.id} value={i.id}>
              {i.id} · {i.name}
              {i.importHelp ? ' (your text)' : ''}
            </option>
          ))}
          <option value="template">General template{settings.importTemplate != null ? ' (your text)' : ''}</option>
        </select>
      </Field>
      {inst ? <FundHelp key={inst.id} i={inst} /> : <TemplateHelp sample={funds[0]} />}
    </div>
  );
}

const TIP = 'One step per line. **Text** becomes bold, web addresses become links, and a line that starts with Note: goes below the steps.';

function FundHelp({ i }: { i: Instrument }) {
  const { settings } = usePortfolio();
  const toast = useToast();
  const now = helpFor(i, settings);
  const [x, setX] = useState<ImportHelp>(now);
  const badUrl = !!x.url?.trim() && !safeUrl(x.url);
  const changed = (x.url ?? '') !== (now.url ?? '') || x.steps !== now.steps || x.column !== now.column;
  return (
    <>
      <div className="form-grid">
        <Field label="Source page" help={badUrl ? 'Give the full address, starting with https://' : 'Where you get the prices'}>
          <input className="input" type="url" value={x.url ?? ''} onChange={(e) => setX({ ...x, url: e.target.value })} placeholder="https://" />
        </Field>
        <Field label="Number column" help="Which number after the date is the price (1 = first)">
          <NumInput value={x.column ?? null} onChange={(v) => setX({ ...x, column: v ?? undefined })} />
        </Field>
      </div>
      <Field label="Steps" help={TIP}>
        <textarea className="input" rows={10} value={x.steps} onChange={(e) => setX({ ...x, steps: e.target.value })} />
      </Field>
      <div className="actions">
        <button
          className="btn primary"
          disabled={!changed || badUrl || !x.steps.trim()}
          onClick={async () => {
            const next: ImportHelp = { url: safeUrl(x.url), steps: x.steps.trim(), column: Math.max(1, Math.round(x.column ?? 1)) };
            await db.instruments.update(i.id, { importHelp: next });
            setX(next);
            toast(`Help text for ${i.id} saved`);
          }}
        >
          Save
        </button>
        <button
          className="btn"
          disabled={!i.importHelp && !changed}
          onClick={async () => {
            const before = i.importHelp;
            setX(firstVersion(i, settings));
            if (!before) return;
            await db.instruments.update(i.id, { importHelp: undefined });
            toast({
              text: 'Back to the first version',
              action: {
                label: 'Undo',
                run: () => {
                  void db.instruments.update(i.id, { importHelp: before });
                  setX(before);
                }
              }
            });
          }}
        >
          Back to first version
        </button>
      </div>
      <div className="notice">
        <b>How it looks</b>
        <HelpText help={x} />
      </div>
    </>
  );
}

function TemplateHelp({ sample }: { sample?: Instrument }) {
  const { settings } = usePortfolio();
  const toast = useToast();
  const saved = settings.importTemplate ?? GENERAL_TEMPLATE;
  const [text, setText] = useState(saved);
  return (
    <>
      <p className="tip">Used for funds the app has no first version for, such as a new Romanian fund with typed prices. ETFs with prices from Yahoo start with the Yahoo steps.</p>
      <Field label="Steps" help={`${TIP} {name}, {id}, {isin} and {currency} are filled in for each fund.`}>
        <textarea className="input" rows={10} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="actions">
        <button
          className="btn primary"
          disabled={text === saved || !text.trim()}
          onClick={async () => {
            await saveSettings({ importTemplate: text.trim() });
            setText(text.trim());
            toast('General template saved');
          }}
        >
          Save
        </button>
        <button
          className="btn"
          disabled={text === GENERAL_TEMPLATE && settings.importTemplate == null}
          onClick={async () => {
            await saveSettings({ importTemplate: undefined });
            setText(GENERAL_TEMPLATE);
            toast('Back to the first version');
          }}
        >
          Back to first version
        </button>
      </div>
      {sample ? (
        <div className="notice">
          <b>How it looks, for example for {sample.id}</b>
          <HelpText help={{ steps: fill(text, sample) }} />
        </div>
      ) : null}
    </>
  );
}

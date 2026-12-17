import { useRef, useState } from 'react';
import { Link, Navigate, NavLink, useParams } from 'react-router-dom';
import { usePortfolio } from '../lib/usePortfolio';
import { local, saveSettings } from '../lib/db';
import { applyWorkbook, downloadBackup, readWorkbookFile, restoreBackup } from '../lib/data';
import { exportEverything } from '../lib/excel';
import type { ImportResult } from '../lib/import/workbook';
import { helperUrl } from '../lib/prices/fetch';
import { eraseDevice } from '../lib/sync/sync';
import { useSyncStatus } from '../lib/useSync';
import { MENU_ITEMS } from '../lib/menu';
import { cx } from '../lib/util';
import { Confirm, Field, Icon, Modal, NumInput, PageHead, useToast } from '../components/ui';
import { ImportHelpSettings } from '../components/ImportHelp';
import { MenuSettings } from '../components/MenuSettings';
import { SyncSettings } from '../components/SyncSettings';

const GROUPS: Array<{ label: string; items: string[] }> = [
  { label: 'Portfolio', items: ['start', 'savings', 'instruments', 'import-help'] },
  { label: 'Sync and data', items: ['sync', 'data'] },
  { label: 'This device', items: ['helper', 'menu'] }
];
const SECTIONS: Record<string, () => JSX.Element> = { start: StartingPoint, savings: SavingsPlan, 'import-help': ImportHelpSettings, sync: SyncSettings, data: DataSettings, helper: PriceHelper, menu: MenuSettings };
const item = (id: string) => MENU_ITEMS.find((x) => x.id === id)!;

/** Settings: a list of topics, then one topic at a time (next to the list on a wide screen). */
export default function Settings() {
  const { section } = useParams();
  const { empty } = usePortfolio();
  const Body = section ? SECTIONS[section] : undefined;
  if (section && !Body) return <Navigate to="/settings" replace />;
  return (
    <>
      {!section ? <PageHead title="Settings">{empty ? <Link className="btn" to="/">Back to start</Link> : null}</PageHead> : null}
      <div className={cx('settings-layout', section ? 'has-section' : 'is-index')}>
        <nav className="settings-nav" aria-label="Settings">
          {GROUPS.map((g) => (
            <div key={g.label} className="settings-nav-group">
              <div className="settings-nav-head">{g.label}</div>
              {g.items
                .filter((id) => !empty || (id !== 'instruments' && id !== 'import-help'))
                .map(item)
                .map((x) => (
                  <NavLink key={x.id} to={x.to} className="settings-nav-item">
                    <Icon name={x.icon} size={18} />
                    <span>
                      {x.label}
                      <small>{x.desc}</small>
                    </span>
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>
        {Body ? (
          <div className="settings-body">
            <Link to="/settings" className="settings-back">
              <Icon name="chevl" size={16} /> All settings
            </Link>
            <PageHead title={item(section!).label} />
            <Body />
          </div>
        ) : null}
      </div>
    </>
  );
}

function StartingPoint() {
  const { settings: s } = usePortfolio();
  return (
      <div className="panel stack">
        <p className="tip">The first day you track, and the cash you already held that day. Holdings you already owned go in as Opening holding transactions on the same date.</p>
        <div className="filters">
          <Field label="Tracking start">
            <input className="input" type="date" value={s.trackingStart} onChange={(e) => e.target.value && saveSettings({ trackingStart: e.target.value })} />
          </Field>
          <Field label="Opening EUR cash">
            <NumInput value={s.openingCash.EUR} onChange={(v) => saveSettings({ openingCash: { ...s.openingCash, EUR: v ?? 0 } })} />
          </Field>
          <Field label="Opening RON cash">
            <NumInput value={s.openingCash.RON} onChange={(v) => saveSettings({ openingCash: { ...s.openingCash, RON: v ?? 0 } })} />
          </Field>
          <Field label="Warn when a price is older than (days)">
            <NumInput value={s.staleDays} onChange={(v) => v && saveSettings({ staleDays: v })} />
          </Field>
        </div>
      </div>
  );
}

function SavingsPlan() {
  const { settings: s } = usePortfolio();
  return (
      <div className="panel stack">
        <p className="tip">Targets are a plan only. Record what you actually add with Savings transactions; Income &amp; events compares the two.</p>
        <div className="filters">
          <Field label="EUR per month">
            <NumInput value={s.savingsPlan.EUR} onChange={(v) => saveSettings({ savingsPlan: { ...s.savingsPlan, EUR: v ?? 0 } })} />
          </Field>
          <Field label="RON per month">
            <NumInput value={s.savingsPlan.RON} onChange={(v) => saveSettings({ savingsPlan: { ...s.savingsPlan, RON: v ?? 0 } })} />
          </Field>
          <Field label="First month">
            <input className="input" type="month" value={s.savingsPlan.firstMonth?.slice(0, 7) ?? ''} onChange={(e) => saveSettings({ savingsPlan: { ...s.savingsPlan, firstMonth: e.target.value ? e.target.value + '-01' : undefined } })} />
          </Field>
          <Field label="Last month (optional)">
            <input className="input" type="month" value={s.savingsPlan.lastMonth?.slice(0, 7) ?? ''} onChange={(e) => saveSettings({ savingsPlan: { ...s.savingsPlan, lastMonth: e.target.value ? e.target.value + '-01' : undefined } })} />
          </Field>
        </div>
      </div>
  );
}

function PriceHelper() {
  const toast = useToast();
  const [helper, setHelper] = useState(helperUrl());
  const [test, setTest] = useState<string | null>(null);
  return (
      <div className="panel stack">
        <p className="tip">
          Yahoo Finance (ETF closes) and ZF.ro (the BT ROTX NAV) cannot be read by a web app directly, and neither can OneDrive's download server. The price helper is a free Cloudflare Worker you own that fetches those public pages for the app. It only accepts requests from this app, only goes to an allowlist of quote sites, and sends nothing about you. Setup takes about 5 minutes: see <b>SETUP.md → Price helper</b> in the app folder. The address is stored on this device only.
        </p>
        <div className="row wrap">
          <div style={{ flex: 1, minWidth: 260 }}>
            <Field label="Helper address">
              <input className="input" value={helper} onChange={(e) => setHelper(e.target.value)} placeholder="https://portfolio-prices.your-name.workers.dev" />
            </Field>
          </div>
          <button
            className="btn primary"
            style={{ alignSelf: 'end' }}
            onClick={() => {
              local.set('helper', helper.trim() || null);
              toast(helper.trim() ? 'Saved on this device' : 'Helper removed');
            }}
          >
            Save
          </button>
          <button
            className="btn"
            style={{ alignSelf: 'end' }}
            disabled={!helper.trim()}
            onClick={async () => {
              setTest('Testing…');
              try {
                const r = await fetch(helper.trim().replace(/\/+$/, '') + '/');
                const t = await r.text();
                setTest(r.ok && /price helper/i.test(t) ? '✓ The helper answers.' : `✗ Unexpected answer (${r.status}).`);
              } catch (e) {
                setTest(`✗ Could not reach it: ${(e as Error).message}`);
              }
            }}
          >
            Test
          </button>
        </div>
        {test ? <p className="small">{test}</p> : null}
      </div>
  );
}

function DataSettings() {
  const { p, ccy } = usePortfolio();
  const toast = useToast();
  const sync = useSyncStatus();
  const synced = !!sync.state.location;
  const [wb, setWb] = useState<ImportResult | null>(null);
  const [erase, setErase] = useState(false);
  const fileWb = useRef<HTMLInputElement>(null);
  const fileBk = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="panel stack">
        <h2>Backup</h2>
        <p className="tip">A downloaded backup is one readable file you can restore on any device; keep it somewhere private.{synced ? ' Restoring one replaces the portfolio on your other devices too, at the next sync.' : ''}{' '}
          {synced ? <>There is also a daily encrypted backup on OneDrive: see <Link to="/settings/sync">OneDrive sync</Link>.</> : null}
        </p>
        <div className="actions">
          <button className="btn primary" onClick={downloadBackup}>
            <Icon name="download" /> Download backup
          </button>
          <button className="btn" onClick={() => fileBk.current?.click()}>
            <Icon name="upload" /> Restore backup
          </button>
        </div>
      </div>
      <div className="section panel stack">
        <h2>Excel</h2>
        <p className="tip">The report has your holdings, periods, allocation, income, transactions and prices as tables. The import reads your own Portfolio Manager.xlsx workbook.</p>
        <div className="actions">
          <button className="btn" onClick={() => exportEverything(p, ccy)}>
            <Icon name="download" /> Excel report ({ccy})
          </button>
          <button className="btn" onClick={() => fileWb.current?.click()}>
            <Icon name="upload" /> Import Portfolio Manager.xlsx
          </button>
        </div>
        <input
          ref={fileBk}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const x = await restoreBackup(f);
              toast(`Backup from ${new Date(x.savedAt).toLocaleString('en-GB')} restored`);
            } catch (err) {
              toast((err as Error).message);
            }
          }}
        />
        <input
          ref={fileWb}
          type="file"
          accept=".xlsx,.xlsm"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              setWb(await readWorkbookFile(f));
            } catch (err) {
              toast(`Could not read the workbook: ${(err as Error).message}`);
            }
          }}
        />
      </div>
      <div className="section panel stack">
        <h2>Erase this device</h2>
        <p className="tip">Removes the portfolio from this browser only{synced ? ' and stops syncing here. OneDrive and your other devices are not touched' : ''}.</p>
        <div className="actions">
          <button className="btn danger" onClick={() => setErase(true)}>
            <Icon name="trash" /> Erase all data on this device
          </button>
        </div>
      </div>

      {wb ? <WorkbookPreview r={wb} onClose={() => setWb(null)} /> : null}
      {erase ? (
        <Confirm
          title="Erase all portfolio data on this device?"
          body={
            synced ? (
              <>
                Transactions, instruments, prices and settings are deleted from this browser, and this device stops syncing. Your portfolio on OneDrive and on other devices is not touched: connect again with your passphrase to get it back.
                {sync.pending ? (
                  <>
                    {' '}
                    <b>{sync.pending === 1 ? '1 change has' : `${sync.pending} changes have`} not been synced yet and will be lost.</b>
                  </>
                ) : null}
              </>
            ) : (
              'Transactions, instruments, prices and settings are deleted from this browser. This is the only copy unless you downloaded a backup.'
            )
          }
          confirm="Erase this device"
          danger
          onClose={() => setErase(false)}
          onYes={async () => {
            await eraseDevice();
            location.hash = '#/';
          }}
        />
      ) : null}
    </>
  );
}

export function WorkbookPreview({ r, onClose }: { r: ImportResult; onClose: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const first = r.transactions[0]?.date;
  const last = r.transactions[r.transactions.length - 1]?.date;
  return (
    <Modal
      title="Import Portfolio Manager workbook"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={busy || !r.instruments.length}
            onClick={async () => {
              setBusy(true);
              await applyWorkbook(r);
              toast('Workbook imported');
              onClose();
              location.hash = '#/';
            }}
          >
            {busy ? 'Importing…' : 'Import'}
          </button>
        </>
      }
    >
      <ul className="stack" style={{ margin: 0, paddingLeft: 20 }}>
        <li>
          Tracking from <b>{r.settings.trackingStart}</b> with {r.settings.openingCash.EUR} EUR and {r.settings.openingCash.RON} RON opening cash
        </li>
        <li>
          <b>{r.instruments.length}</b> instruments: {r.instruments.map((i) => i.id).join(', ')}
        </li>
        <li>
          <b>{r.transactions.length}</b> transactions{first ? `, ${first} to ${last}` : ''}
        </li>
        <li>
          <b>{r.prices.length.toLocaleString('en-GB')}</b> prices and <b>{r.fx.length}</b> EUR/RON rates
        </li>
      </ul>
      <p className="tip" style={{ marginTop: 12 }}>
        Setup, instruments and transactions are taken from the workbook. Transactions you added in the app stay; prices and rates are merged, and prices you typed or pasted are kept. Asset classes and price sources you changed in the app are kept.
      </p>
      {r.warnings.length ? (
        <div className="notice" style={{ marginTop: 12 }}>
          {r.warnings.slice(0, 8).map((w, i) => (
            <div key={i}>{w}</div>
          ))}
          {r.warnings.length > 8 ? <div>…and {r.warnings.length - 8} more</div> : null}
        </div>
      ) : null}
    </Modal>
  );
}

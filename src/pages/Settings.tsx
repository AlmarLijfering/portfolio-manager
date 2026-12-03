import { useRef, useState } from 'react';
import { usePortfolio } from '../lib/usePortfolio';
import { db, local, saveSettings } from '../lib/db';
import { applyWorkbook, downloadBackup, readWorkbookFile, restoreBackup } from '../lib/data';
import { exportEverything } from '../lib/excel';
import type { ImportResult } from '../lib/import/workbook';
import { helperUrl } from '../lib/prices/fetch';
import { Confirm, Field, Icon, Modal, NumInput, PageHead, useToast } from '../components/ui';
import { SyncSettings } from '../components/SyncSettings';

export default function Settings() {
  const { p, settings, ccy } = usePortfolio();
  const toast = useToast();
  const s = settings;
  const [helper, setHelper] = useState(helperUrl());
  const [test, setTest] = useState<string | null>(null);
  const [wb, setWb] = useState<ImportResult | null>(null);
  const [erase, setErase] = useState(false);
  const fileWb = useRef<HTMLInputElement>(null);
  const fileBk = useRef<HTMLInputElement>(null);

  return (
    <>
      <PageHead title="Settings" />

      <div className="panel stack">
        <h2>Starting point</h2>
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

      <div className="section panel stack">
        <h2>Monthly savings plan</h2>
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

      <SyncSettings />

      <div className="section panel stack" id="helper">
        <h2>Price helper</h2>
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

      <div className="section panel stack">
        <h2>Data</h2>
        <p className="tip">Your data lives in this browser and, with sync on, in the encrypted file on OneDrive (plus a daily encrypted backup there). A downloaded backup is one readable JSON file you can restore on any device; keep it somewhere private.</p>
        <div className="actions">
          <button className="btn primary" onClick={downloadBackup}>
            <Icon name="download" /> Download backup
          </button>
          <button className="btn" onClick={() => fileBk.current?.click()}>
            <Icon name="upload" /> Restore backup
          </button>
          <button className="btn" onClick={() => exportEverything(p, ccy)}>
            <Icon name="download" /> Excel report ({ccy})
          </button>
          <button className="btn" onClick={() => fileWb.current?.click()}>
            <Icon name="upload" /> Import Portfolio Manager.xlsx
          </button>
          <button className="btn danger" onClick={() => setErase(true)}>
            <Icon name="trash" /> Erase all data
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

      {wb ? <WorkbookPreview r={wb} onClose={() => setWb(null)} /> : null}
      {erase ? (
        <Confirm
          title="Erase all portfolio data on this device?"
          body="Transactions, instruments, prices and settings are deleted from this browser. Download a backup first if you may want them back."
          confirm="Erase everything"
          danger
          onClose={() => setErase(false)}
          onYes={async () => {
            await Promise.all([db.transactions.clear(), db.instruments.clear(), db.prices.clear(), db.fx.clear(), db.settings.clear()]);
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

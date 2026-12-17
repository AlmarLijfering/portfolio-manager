import { useRef, useState } from 'react';
import { readWorkbookFile, restoreBackup } from '../lib/data';
import type { ImportResult } from '../lib/import/workbook';
import { saveSettings } from '../lib/db';
import { Icon, useToast } from '../components/ui';
import { WorkbookPreview } from './Settings';
import { today } from '../lib/util';

export default function Welcome() {
  const toast = useToast();
  const [wb, setWb] = useState<ImportResult | null>(null);
  const fWb = useRef<HTMLInputElement>(null);
  const fBk = useRef<HTMLInputElement>(null);
  return (
    <div className="main" style={{ margin: '0 auto' }}>
      <div className="welcome">
        <div className="brand" style={{ color: 'var(--ink)', padding: 0, marginBottom: 24 }}>
          <img src="icon.svg" alt="" /> Portfolio Manager
        </div>
        <h1>Your ETFs, funds and state bonds in one place</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          Value, allocation, returns, income and the savings plan, in EUR or RON. Everything stays in this browser.
        </p>
        <div className="choices">
          <button className="choice" onClick={() => fWb.current?.click()}>
            <Icon name="upload" />
            <span>
              <b>Import Portfolio Manager.xlsx</b>
              <br />
              <span className="muted small">Setup, instruments, all transactions, prices and EUR/RON history from your workbook.</span>
            </span>
          </button>
          <button className="choice" onClick={() => fBk.current?.click()}>
            <Icon name="download" />
            <span>
              <b>Restore a backup</b>
              <br />
              <span className="muted small">A portfolio-backup-….json file downloaded from this app.</span>
            </span>
          </button>
          <button className="choice" onClick={() => (location.hash = '#/settings/sync')}>
            <Icon name="refresh" />
            <span>
              <b>Connect to OneDrive</b>
              <br />
              <span className="muted small">Already syncing on another device? Sign in and enter your passphrase to get the same portfolio here.</span>
            </span>
          </button>
          <button
            className="choice"
            onClick={async () => {
              await saveSettings({ trackingStart: today() });
              location.hash = '#/instruments';
            }}
          >
            <Icon name="plus" />
            <span>
              <b>Start fresh</b>
              <br />
              <span className="muted small">Set your starting cash in Settings, add instruments, then record transactions.</span>
            </span>
          </button>
        </div>
      </div>
      <input
        ref={fWb}
        type="file"
        accept=".xlsx,.xlsm"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f)
            try {
              setWb(await readWorkbookFile(f));
            } catch (err) {
              toast(`Could not read the workbook: ${(err as Error).message}`);
            }
        }}
      />
      <input
        ref={fBk}
        type="file"
        accept=".json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f)
            try {
              await restoreBackup(f);
            } catch (err) {
              toast((err as Error).message);
            }
        }}
      />
      {wb ? <WorkbookPreview r={wb} onClose={() => setWb(null)} /> : null}
    </div>
  );
}

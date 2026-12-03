import { useState } from 'react';
import { useSyncStatus } from '../lib/useSync';
import { clientId, knownAccount, redirectUri, signIn, signOut, staleWriteTest } from '../lib/sync/graph';
import { connectDevice, createRemote, disconnect, setNewPassphrase, syncNow, unlockDevice } from '../lib/sync/sync';
import { local } from '../lib/db';
import { Confirm, Field, Modal, useToast } from './ui';

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');

export function SyncSettings() {
  const s = useSyncStatus();
  const toast = useToast();
  const [cid, setCid] = useState(clientId());
  const [mode, setMode] = useState<'create' | 'connect' | 'unlock' | 'change' | null>(null);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const who = knownAccount();
  const signinError = sessionStorage.getItem('pm.signinError');

  return (
    <div className="section panel stack" id="sync">
      <h2>OneDrive sync</h2>
      <p className="tip">
        Keeps this portfolio the same on all your devices through one encrypted file in your own OneDrive (folder <i>Portfolio Manager</i>), with a daily encrypted backup next to it. It works exactly like Household Finance: the file is encrypted in the browser with a key only your passphrase (or recovery code) unlocks, and two devices can never overwrite each other's changes.
      </p>

      {signinError ? (
        <p className="notice bad">
          Sign-in failed: {signinError}{' '}
          <button className="btn sm" onClick={() => (sessionStorage.removeItem('pm.signinError'), location.reload())}>
            Dismiss
          </button>
        </p>
      ) : null}

      <div className="row wrap">
        <div style={{ flex: 1, minWidth: 260 }}>
          <Field label="Microsoft app (client) ID" help={<>You can reuse the Household Finance app registration: add <code>{redirectUri()}</code> as an extra SPA redirect URI there. See SETUP.md.</>}>
            <input className="input" value={cid} onChange={(e) => setCid(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000" />
          </Field>
        </div>
        <button
          className="btn"
          style={{ alignSelf: 'end' }}
          onClick={() => {
            localStorage.setItem('pm.clientId', cid.trim());
            toast('Saved on this device');
            location.reload();
          }}
        >
          Save
        </button>
      </div>

      {!clientId() ? null : !who || s.phase === 'signed-out' ? (
        <div className="row">
          <button className="btn primary" onClick={() => signIn()}>
            Sign in with Microsoft
          </button>
          {who ? <span className="muted small">Last signed in as {who.username}</span> : null}
        </div>
      ) : (
        <>
          <div className="row wrap">
            <span>
              Signed in as <b>{who.name || who.username}</b>
            </span>
            <button className="btn sm ghost" onClick={() => signOut()}>
              Sign out
            </button>
          </div>
          {s.phase === 'not-set-up' ? (
            <div className="actions">
              <button className="btn primary" onClick={() => setMode('create')}>
                Turn on sync (first device)
              </button>
              <button className="btn" onClick={() => setMode('connect')}>
                Connect this device
              </button>
            </div>
          ) : s.phase === 'locked' ? (
            <div className="actions">
              <button className="btn primary" onClick={() => setMode('unlock')}>
                Enter passphrase
              </button>
            </div>
          ) : (
            <>
              <div className="kpis k3">
                <div>
                  <div className="k-label">Status</div>
                  <div className="k-val" style={{ fontSize: 16 }}>
                    {s.message}
                  </div>
                </div>
                <div>
                  <div className="k-label">Last sync</div>
                  <div className="k-val" style={{ fontSize: 16 }}>
                    {when(s.state.lastSyncAt)}
                  </div>
                </div>
                <div>
                  <div className="k-label">OneDrive file last changed</div>
                  <div className="k-val" style={{ fontSize: 16 }}>
                    {when(s.state.remoteUpdatedAt)}
                  </div>
                  <div className="k-sub">{s.state.remoteUpdatedBy ? `by ${s.state.remoteUpdatedBy}` : ''}</div>
                </div>
              </div>
              {s.state.lastConflicts?.length ? (
                <p className="notice">
                  At the last sync {s.state.lastConflicts.length} item{s.state.lastConflicts.length > 1 ? 's were' : ' was'} changed on two devices; this device's version was kept: {s.state.lastConflicts.slice(0, 5).join(', ')}
                  {s.state.lastConflicts.length > 5 ? '…' : ''}.
                </p>
              ) : null}
              <div className="actions">
                <button className="btn primary" disabled={s.phase === 'syncing'} onClick={() => syncNow()}>
                  {s.phase === 'syncing' ? 'Syncing…' : 'Sync now'}
                </button>
                <button className="btn" onClick={() => setMode('change')}>
                  Change passphrase
                </button>
                <button
                  className="btn"
                  onClick={async () => {
                    const r = await staleWriteTest(s.state.location!);
                    toast(r.detail);
                  }}
                >
                  Run stale-write test
                </button>
                <button className="btn danger" onClick={() => setConfirmOff(true)}>
                  Stop syncing on this device
                </button>
              </div>
            </>
          )}
        </>
      )}
      {!local.get('helper') && s.state.location ? (
        <p className="tip">
          If sync says “this browser is not allowed to read files back”, add the price helper (below): it also reads the encrypted file back from OneDrive, as the download helper does for Household Finance.
        </p>
      ) : null}

      {mode ? (
        <PassDialog
          mode={mode}
          busy={busy}
          onClose={() => setMode(null)}
          onSubmit={async (a, b) => {
            setBusy(true);
            try {
              if (mode === 'create') {
                const r = await createRemote(a);
                setRecovery(r.recovery);
              } else if (mode === 'connect') {
                await connectDevice(a);
                toast('Connected: this device now has the OneDrive data');
              } else if (mode === 'unlock') await unlockDevice(a);
              else {
                await setNewPassphrase(a, b!);
                toast('Passphrase changed on all devices');
              }
              setMode(null);
            } catch (e) {
              toast((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}
      {recovery ? (
        <Modal title="Write down your recovery code" onClose={() => setRecovery(null)} footer={<button className="btn primary" onClick={() => setRecovery(null)}>I have written it down</button>}>
          <p>If you ever forget the passphrase, this code is the only other way to open your synced portfolio. Keep it somewhere safe, away from this device.</p>
          <p className="figure" style={{ fontSize: 24, marginTop: 16, userSelect: 'all' }}>
            {recovery}
          </p>
        </Modal>
      ) : null}
      {confirmOff ? (
        <Confirm
          title="Stop syncing on this device?"
          body="The portfolio stays on this device and on OneDrive, but this device no longer sends or receives changes. You can connect it again with your passphrase."
          confirm="Stop syncing"
          onClose={() => setConfirmOff(false)}
          onYes={disconnect}
        />
      ) : null}
    </div>
  );
}

function PassDialog({ mode, busy, onClose, onSubmit }: { mode: 'create' | 'connect' | 'unlock' | 'change'; busy: boolean; onClose: () => void; onSubmit: (a: string, b?: string) => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const title = { create: 'Turn on sync', connect: 'Connect this device', unlock: 'Unlock sync', change: 'Change passphrase' }[mode];
  const ok = mode === 'create' ? a.length >= 12 && a === b : mode === 'change' ? !!a && b.length >= 12 : !!a;
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ok || busy} onClick={() => onSubmit(a, b)}>
            {busy ? 'Working…' : title}
          </button>
        </>
      }
    >
      <div className="stack">
        {mode === 'create' ? <p className="tip">Your data on this device is encrypted and saved to OneDrive/Portfolio Manager. Choose a passphrase of at least 12 characters; a short sentence works well. You will get a recovery code next.</p> : null}
        {mode === 'connect' ? <p className="notice">This device takes the portfolio from OneDrive. Anything already on this device is replaced, so download a backup first if it has data you want to keep.</p> : null}
        <Field label={mode === 'change' ? 'Current passphrase' : mode === 'create' ? 'Passphrase' : 'Passphrase or recovery code'}>
          <input className="input" type="password" autoComplete={mode === 'create' ? 'new-password' : 'current-password'} value={a} onChange={(e) => setA(e.target.value)} autoFocus />
        </Field>
        {mode === 'create' || mode === 'change' ? (
          <Field label={mode === 'create' ? 'Repeat passphrase' : 'New passphrase (12+ characters)'}>
            <input className="input" type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} />
          </Field>
        ) : null}
        {mode === 'create' && b && a !== b ? <p className="small muted">The two passphrases differ.</p> : null}
      </div>
    </Modal>
  );
}

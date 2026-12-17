import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CHECK_OPTIONS, checkEvery, setCheckEvery, useSyncStatus } from '../lib/useSync';
import { usePortfolio } from '../lib/usePortfolio';
import { openConflicts } from './ConflictReview';
import { OneDriveBackups } from './OneDriveBackups';
import { clientId, invite, knownAccount, permissions, redirectUri, resolveShareLink, revoke, sharedFolders, signIn, signOut, staleWriteTest, type Location, type Permission } from '../lib/sync/graph';
import { connectDevice, createRemote, disconnect, setNewPassphrase, syncNow, unlockDevice } from '../lib/sync/sync';
import { local, saveSettings } from '../lib/db';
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
  const [pickShared, setPickShared] = useState(false);
  const [shared, setShared] = useState<Location | null>(null);
  const who = knownAccount();
  const signinError = sessionStorage.getItem('pm.signinError');

  const working = !!s.state.location && !['locked', 'signed-out', 'not-set-up'].includes(s.phase);
  return (
    <>
    <div className="panel stack" id="sync">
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
              <button className="btn" onClick={() => (setShared(null), setMode('connect'))}>
                Connect this device
              </button>
              <button className="btn" onClick={() => setPickShared(true)}>
                Open a shared portfolio
              </button>
            </div>
          ) : null}
          {s.phase === 'not-set-up' ? (
            <p className="tip">
              <b>Turn on sync</b> on the device that has your data. <b>Connect this device</b> when the portfolio is already in this Microsoft account's OneDrive. <b>Open a shared portfolio</b> when someone shared their Portfolio Manager folder with this account, as in Household Finance.
            </p>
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
              {s.pending ? <p className="small muted">{s.pending === 1 ? '1 change is' : `${s.pending} changes are`} waiting to sync.</p> : null}
              {s.state.conflicts?.length ? (
                <p className="notice">
                  {s.state.conflicts.length === 1 ? '1 item was' : `${s.state.conflicts.length} items were`} changed on two devices.{' '}
                  <button className="btn sm" onClick={openConflicts}>
                    Choose which to keep
                  </button>
                </p>
              ) : null}
              {s.state.location ? (
                <p className="small muted">
                  Folder: <b>{s.state.location.name}</b> {s.state.location.owner === 'shared' ? 'in a OneDrive shared with you' : 'in your OneDrive'}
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
          If sync says “this browser is not allowed to read files back”, add the <Link to="/settings/helper">price helper</Link>: it also reads the encrypted file back from OneDrive, as the download helper does for Household Finance.
        </p>
      ) : null}

      {pickShared ? (
        <SharedPicker
          onClose={() => setPickShared(false)}
          onPick={(l) => {
            setPickShared(false);
            setShared(l);
            setMode('connect');
          }}
        />
      ) : null}
      {mode ? (
        <PassDialog
          mode={mode}
          sharedName={mode === 'connect' ? shared?.name : undefined}
          busy={busy}
          onClose={() => setMode(null)}
          onSubmit={async (a, b) => {
            setBusy(true);
            try {
              if (mode === 'create') {
                const r = await createRemote(a);
                setRecovery(r.recovery);
              } else if (mode === 'connect') {
                await connectDevice(a, shared ?? undefined);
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
    {working ? <SyncOptions /> : null}
    {working && s.state.location?.owner === 'me' ? <Access loc={s.state.location} /> : null}
    {working ? <OneDriveBackups /> : null}
    </>
  );
}

/** How often to look for changes, and the readable Excel report. */
function SyncOptions() {
  const s = useSyncStatus();
  const { settings } = usePortfolio();
  const [every, setEvery] = useState(checkEvery());
  const on = settings.excelReport !== false;
  return (
    <div className="section panel stack">
      <h2>While the app is open</h2>
      <Field label="Look for changes from other devices" help="Your own changes are sent a few seconds after you make them. This choice is for this device only.">
        <select
          className="input"
          style={{ maxWidth: 340 }}
          value={every}
          onChange={(e) => {
            setEvery(Number(e.target.value));
            setCheckEvery(Number(e.target.value));
          }}
        >
          {CHECK_OPTIONS.map(([n, label]) => (
            <option key={n} value={n}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => saveSettings({ excelReport: e.target.checked })} /> Save an Excel report to OneDrive after each change
      </label>
      <p className="tip">
        The report is <i>Reports/Portfolio Report.xlsx</i> in the Portfolio Manager folder, in {settings.reportCcy}. Unlike the sync file it is <b>not encrypted</b>: anyone who can open the folder can read it.{' '}
        {on ? 'If you turn this off, delete the existing file on OneDrive yourself.' : ''}
      </p>
      {on && s.state.lastReportAt ? <p className="small muted">Last saved from this device: {when(s.state.lastReportAt)}.</p> : null}
      {on && s.state.reportError ? <p className="notice">The report could not be saved: {s.state.reportError} The previous one is still there, and the next sync tries again.</p> : null}
    </div>
  );
}

function PassDialog({ mode, busy, sharedName, onClose, onSubmit }: { mode: 'create' | 'connect' | 'unlock' | 'change'; busy: boolean; sharedName?: string; onClose: () => void; onSubmit: (a: string, b?: string) => void }) {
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
        {mode === 'connect' && sharedName ? <p className="tip">Opening the shared folder <b>{sharedName}</b>. Enter the passphrase (or recovery code) that was chosen when sync was turned on.</p> : null}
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

/** Pick a folder someone shared with this account: from "Shared with me", or by pasting the sharing link. */
function SharedPicker({ onClose, onPick }: { onClose: () => void; onPick: (l: Location) => void }) {
  const [list, setList] = useState<Location[] | null>(null);
  const [link, setLink] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await f();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Open a shared portfolio" onClose={onClose} footer={<button className="btn" onClick={onClose}>Cancel</button>}>
      <div className="stack">
        <p className="tip">For when the portfolio lives in someone else's OneDrive and they shared the <i>Portfolio Manager</i> folder (or a folder that contains it) with this Microsoft account. Both of you then work on the same encrypted file.</p>
        <div className="row wrap">
          <button className="btn" disabled={busy} onClick={() => run(async () => setList(await sharedFolders()))}>
            {busy && !list ? 'Looking…' : 'Find folders shared with me'}
          </button>
        </div>
        {list ? (
          list.length ? (
            <div className="list">
              {list.map((l) => (
                <div className="list-row" key={l.driveId + l.folderId}>
                  <div className="grow title">{l.name}</div>
                  <button className="btn sm primary" onClick={() => onPick(l)}>
                    Use this folder
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="small muted">No shared folders found for this account. Paste the sharing link from the invitation email instead.</p>
          )
        ) : null}
        <Field label="Or paste the OneDrive sharing link">
          <div className="row">
            <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://1drv.ms/f/…" />
            <button className="btn" disabled={!link.trim() || busy} onClick={() => run(async () => onPick(await resolveShareLink(link)))}>
              Use
            </button>
          </div>
        </Field>
        {err ? <p className="notice bad">{err}</p> : null}
      </div>
    </Modal>
  );
}

const who = (p: Permission) => p.grantedToV2?.user?.displayName ?? p.grantedTo?.user?.displayName ?? p.grantedToV2?.user?.email ?? (p.link ? 'a sharing link' : 'someone');

/** Who can open the folder, for the account that owns it (as in Household Finance). */
function Access({ loc }: { loc: Location }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [perms, setPerms] = useState<Permission[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const load = async () => setPerms((await permissions(loc)).value);
  const [remove, setRemove] = useState<Permission | null>(null);
  useEffect(() => {
    void run(load);
  }, [loc.folderId]);
  return (
    <div className="section panel stack">
      <h2>Who has access</h2>
      <div className="row wrap">
        <input className="input" style={{ flex: '1 1 240px' }} type="email" placeholder="partner@outlook.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email to invite" />
        <button className="btn" disabled={!email || busy} onClick={() => run(async () => { await invite(loc, email); setEmail(''); toast('Invitation sent'); await load(); })}>
          Invite with edit access
        </button>
        <button className="btn ghost" disabled={busy} onClick={() => run(load)}>
          Refresh list
        </button>
      </div>
      {perms ? (
        <div className="list">
          {perms.map((p) => (
            <div className="list-row" key={p.id}>
              <div className="grow">
                <div className="title">{who(p)}</div>
                <div className="meta">
                  {p.grantedToV2?.user?.email ?? ''} · {p.roles.join(', ')}
                </div>
              </div>
              {!p.roles.includes('owner') ? (
                <button className="btn sm danger" disabled={busy} onClick={() => setRemove(p)}>
                  Remove access
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      <p className="small muted">The person you invite signs in with their own Microsoft account and uses <b>Open a shared portfolio</b>. They also need the passphrase: the portfolio file and the backups are encrypted. Only the Excel report can be read without it.</p>
      {remove ? (
        <Confirm
          title={`Remove access for ${who(remove)}?`}
          body="They can no longer open the folder or sync. What is already on their device stays there. Change the passphrase too if they knew it."
          confirm="Remove access"
          danger
          onClose={() => setRemove(null)}
          onYes={() => void run(async () => { await revoke(loc, remove.id); await load(); toast('Access removed'); })}
        />
      ) : null}
    </div>
  );
}

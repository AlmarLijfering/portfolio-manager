import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { Icon, ToastProvider, useToast } from './components/ui';
import { PortfolioCtx, useLivePortfolio, usePortfolio } from './lib/usePortfolio';
import { TxEditor, type TxDraft } from './components/TxEditor';
import { refreshAll, refreshDue, helperUrl } from './lib/prices/fetch';
import Overview from './pages/Overview';
import Holdings from './pages/Holdings';
import Transactions from './pages/Transactions';
import Performance from './pages/Performance';
import Income from './pages/Income';
import Allocation from './pages/Allocation';
import PriceHistory from './pages/PriceHistory';
import Prices from './pages/Prices';
import Instruments from './pages/Instruments';
import Settings from './pages/Settings';
import Welcome from './pages/Welcome';
import More from './pages/More';
import { useAutoSync, useSyncStatus } from './lib/useSync';
import { syncNow } from './lib/sync/sync';
import { knownAccount, signIn } from './lib/sync/graph';

function SyncPill() {
  const s = useSyncStatus();
  const tone = s.phase === 'idle' ? 'ok' : s.phase === 'syncing' ? 'busy' : s.phase === 'not-set-up' ? '' : 'bad';
  const label =
    s.phase === 'not-set-up'
      ? 'This device only'
      : s.phase === 'idle'
        ? `Synced${s.state.lastSyncAt ? ' ' + new Date(s.state.lastSyncAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}`
        : s.phase === 'signed-out'
          ? 'Signed out · sign in'
          : s.phase === 'locked'
            ? 'Locked · enter passphrase'
            : s.message;
  return (
    <button
      className="sync-pill"
      title={s.message}
      onClick={() => (s.phase === 'signed-out' ? signIn() : s.phase === 'not-set-up' || s.phase === 'locked' ? (location.hash = '#/settings') : syncNow())}
    >
      <span className={`dot ${tone}`} />
      <span>{label}</span>
    </button>
  );
}

const TxCtx = createContext<(d?: TxDraft) => void>(() => {});
export const useTxEditor = () => useContext(TxCtx);

export const MENU = [
  { to: '/', name: 'Overview', icon: 'home' },
  { to: '/holdings', name: 'Holdings', icon: 'layers' },
  { to: '/transactions', name: 'Transactions', icon: 'list' },
  { to: '/performance', name: 'Performance', icon: 'forecast' },
  { to: '/allocation', name: 'Allocation', icon: 'pie' },
  { to: '/income', name: 'Income & events', icon: 'calendar' },
  { sep: true },
  { to: '/history', name: 'Price history', icon: 'chart' },
  { to: '/prices', name: 'Prices & FX', icon: 'refresh' },
  { to: '/instruments', name: 'Instruments', icon: 'tag' },
  { to: '/settings', name: 'Settings', icon: 'settings' }
] as const;

/** Top of the menu: who is signed in, or a Sign in button when sync is set up but signed out. */
function AccountBox() {
  const s = useSyncStatus();
  if (!s.state.location) return null; // this device only: nothing to sign in to
  const who = knownAccount();
  if (s.phase === 'signed-out' || !who)
    return (
      <div className="acct-box out">
        <button className="btn good" style={{ justifyContent: 'center', width: '100%' }} onClick={() => signIn()}>
          <Icon name="user" /> Sign in
        </button>
        <div className="acct-note">Signed out of Microsoft. Changes stay on this device until you sign in.</div>
      </div>
    );
  const initials = (who.name || who.username)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0]!.toUpperCase())
    .join('');
  return (
    <NavLink to="/settings" className="acct-box in" title="Signed in with Microsoft: open Settings">
      <span className="acct-avatar" aria-hidden="true">
        {initials}
      </span>
      <span className="acct-text">
        <span className="acct-name">{who.name || who.username}</span>
        <span className="acct-mail">Signed in{who.name ? ` · ${who.username}` : ''}</span>
      </span>
    </NavLink>
  );
}

const when = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `today ${t}` : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${t}`;
};
/** Bottom of the menu: when the portfolio on OneDrive last changed and by whom, and when this device last looked. */
function DataUpdated() {
  const { state } = useSyncStatus();
  if (!state.location || !state.remoteUpdatedAt) return null;
  const by = state.remoteUpdatedBy;
  return (
    <div className="hh-updated">
      <div>
        Data updated <b>{when(state.remoteUpdatedAt)}</b>
        {by ? (by === 'this device' ? ' from this device' : ` by ${by.split(' ')[0]}`) : ''}
      </div>
      {state.lastSyncAt ? <div className="hh-checked">Checked {when(state.lastSyncAt)}</div> : null}
    </div>
  );
}

/** Refreshes prices once when the app opens (at most every 4 hours), when a helper or ECB is reachable. */
function useAutoRefresh() {
  const { settings } = usePortfolio();
  const toast = useToast();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !refreshDue(settings.lastRefreshAt) || !navigator.onLine) return;
    done.current = true;
    refreshAll().then((lines) => {
      const bad = lines.filter((l) => !l.ok && (helperUrl() || l.id === 'EUR/RON'));
      if (bad.length) toast(`Prices refreshed, ${bad.length} source${bad.length > 1 ? 's' : ''} failed: see Prices & FX`);
    });
  }, []);
}

function Shell({ children }: { children: ReactNode }) {
  const openTx = useTxEditor();
  useAutoRefresh();
  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <img src="icon.svg" alt="" />
          Portfolio Manager
        </div>
        <AccountBox />
        <nav className="nav" aria-label="Main">
          {MENU.map((e, i) =>
            'sep' in e ? (
              <div key={i} className="nav-sep" />
            ) : (
              <NavLink key={e.to} to={e.to} end={e.to === '/'}>
                <Icon name={e.icon} /> {e.name}
              </NavLink>
            )
          )}
        </nav>
        <div className="rail-foot">
          <SyncPill />
          <DataUpdated />
        </div>
      </aside>
      <main className="main">{children}</main>
      <nav className="tabbar" aria-label="Main">
        <NavLink to="/" end>
          <Icon name="home" />
          Overview
        </NavLink>
        <NavLink to="/holdings">
          <Icon name="layers" />
          Holdings
        </NavLink>
        <button className="add" onClick={() => openTx()} aria-label="Add transaction">
          <span className="plus">
            <Icon name="plus" />
          </span>
          Add
        </button>
        <NavLink to="/performance">
          <Icon name="forecast" />
          Returns
        </NavLink>
        <NavLink to="/more">
          <Icon name="more" />
          More
        </NavLink>
      </nav>
    </div>
  );
}

export default function App() {
  const ctx = useLivePortfolio();
  useAutoSync();
  const [draft, setDraft] = useState<TxDraft | null>(null);
  const [seq, setSeq] = useState(0);
  if (!ctx) return null;
  return (
    <ToastProvider>
      <PortfolioCtx.Provider value={ctx}>
        <TxCtx.Provider
          value={(d) => {
            setDraft(d ?? {});
            setSeq((n) => n + 1);
          }}
        >
          {ctx.empty ? (
            <Routes>
              <Route path="/settings" element={<div className="main" style={{ margin: '0 auto' }}><Settings /></div>} />
              <Route path="*" element={<Welcome />} />
            </Routes>
          ) : (
            <Shell>
              <Routes>
                <Route path="/" element={<Overview />} />
                <Route path="/holdings" element={<Holdings />} />
                <Route path="/holdings/:id" element={<Holdings />} />
                <Route path="/transactions" element={<Transactions />} />
                <Route path="/performance" element={<Performance />} />
                <Route path="/allocation" element={<Allocation />} />
                <Route path="/income" element={<Income />} />
                <Route path="/history" element={<PriceHistory />} />
                <Route path="/prices" element={<Prices />} />
                <Route path="/instruments" element={<Instruments />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/more" element={<More />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Shell>
          )}
          {draft ? <TxEditor key={seq} draft={draft} onClose={() => setDraft(null)} /> : null}
        </TxCtx.Provider>
      </PortfolioCtx.Provider>
    </ToastProvider>
  );
}

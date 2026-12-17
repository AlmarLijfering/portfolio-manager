import { Fragment, createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Icon, ToastProvider, useToast } from './components/ui';
import { PortfolioCtx, useLivePortfolio, usePortfolio } from './lib/usePortfolio';
import { TxEditor, type TxDraft } from './components/TxEditor';
import { refreshAll, refreshDue, helperUrl } from './lib/prices/fetch';
import { SignInGate } from './components/SignInGate';
import { ConflictReview, openConflicts } from './components/ConflictReview';
import { DataUpdated } from './components/DataUpdated';
import { DrillProvider } from './components/DrillDown';
import { useMenu, type MenuEntry } from './lib/menu';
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
  const review = s.state.conflicts?.length ?? 0;
  const waiting = s.pending ? `${s.pending} change${s.pending === 1 ? '' : 's'} waiting to sync` : '';
  const tone = review ? 'bad' : s.phase === 'idle' ? 'ok' : s.phase === 'syncing' ? 'busy' : s.phase === 'not-set-up' ? '' : 'bad';
  const label =
    s.phase === 'not-set-up'
      ? 'This device only'
      : review && s.phase === 'idle'
        ? `${review} change${review === 1 ? '' : 's'} to review`
      : s.phase === 'idle'
        ? waiting || `Synced${s.state.lastSyncAt ? ' ' + new Date(s.state.lastSyncAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}`
        : s.phase === 'signed-out'
          ? 'Signed out · sign in'
          : s.phase === 'locked'
            ? 'Locked · enter passphrase'
            : s.message;
  return (
    <button
      className="sync-pill"
      title={s.message}
      onClick={() => (s.phase === 'signed-out' ? signIn() : s.phase === 'not-set-up' || s.phase === 'locked' ? (location.hash = '#/settings/sync') : review ? openConflicts() : syncNow())}
    >
      <span className={`dot ${tone}`} />
      <span>
        {label}
        {waiting && waiting !== label && s.phase !== 'syncing' ? <small style={{ display: 'block' }}>{waiting}</small> : null}
      </span>
    </button>
  );
}

const TxCtx = createContext<(d?: TxDraft) => void>(() => {});
export const useTxEditor = () => useContext(TxCtx);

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
    <NavLink to="/settings/sync" className="acct-box in" title="Signed in with Microsoft: open sync settings">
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
  const menu = useMenu();
  const nav = useNavigate();
  const { pathname } = useLocation();
  useAutoRefresh();
  // the page chosen under Menu setup, when the app is opened without asking for a page
  useEffect(() => {
    if (pathname === '/' && menu.start.to !== '/') nav(menu.start.to, { replace: true });
  }, []);
  // "Settings" is not highlighted as well when one of its topics has its own place in the menu
  const exact = (to: string) => to === '/' || (to === '/settings' && menu.visible.some((e) => e.to === pathname));
  const tab = (e: MenuEntry) => (
    <NavLink key={e.id} to={e.to} end={exact(e.to)}>
      <Icon name={e.icon} />
      <span className="tab-name">{e.name}</span>
    </NavLink>
  );
  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <img src="icon.svg" alt="" />
          Portfolio Manager
        </div>
        <AccountBox />
        <nav className="nav" aria-label="Main">
          {menu.groups.map((g, i) => (
            <Fragment key={g.id}>
              {i ? <div className="nav-sep" /> : null}
              {g.label ? <div className="nav-head">{g.label}</div> : null}
              {g.items.map((e) => (
                <NavLink key={e.id} to={e.to} end={exact(e.to)}>
                  <Icon name={e.icon} /> {e.name}
                </NavLink>
              ))}
            </Fragment>
          ))}
        </nav>
        <div className="rail-foot">
          <SyncPill />
          <DataUpdated />
        </div>
      </aside>
      <main className="main">{children}</main>
      <nav className="tabbar" aria-label="Main" style={{ gridTemplateColumns: `repeat(${menu.bar.length + 2}, minmax(0, 1fr))` }}>
        {menu.bar.slice(0, 2).map(tab)}
        <button className="add" onClick={() => openTx()} aria-label="Add transaction">
          <span className="plus">
            <Icon name="plus" />
          </span>
          Add
        </button>
        {menu.bar.slice(2).map(tab)}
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
              <Route path="/settings/:section" element={<div className="main" style={{ margin: '0 auto' }}><Settings /></div>} />
              <Route path="*" element={<Welcome />} />
            </Routes>
          ) : (
            <DrillProvider>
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
                <Route path="/settings/:section" element={<Settings />} />
                <Route path="/more" element={<More />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Shell>
            </DrillProvider>
          )}
          {/* not over a half-typed transaction: signing in leaves the page */}
          {!ctx.empty && !draft ? <SignInGate /> : null}
          {!ctx.empty && !draft ? <ConflictReview /> : null}
          {draft ? <TxEditor key={seq} draft={draft} onClose={() => setDraft(null)} /> : null}
        </TxCtx.Provider>
      </PortfolioCtx.Provider>
    </ToastProvider>
  );
}

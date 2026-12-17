import { useState } from 'react';
import { listBackups, restoreRemoteBackup } from '../lib/sync/sync';
import type { DriveItem } from '../lib/sync/graph';
import { useSyncStatus } from '../lib/useSync';
import { Confirm, useToast } from './ui';

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const name = (f: DriveItem) => {
  const day = f.name.match(/^portfolio-(\d{4}-\d{2}-\d{2})\.json$/)?.[1];
  if (day) return new Date(day + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  return f.name.startsWith('before-restore-') ? 'Saved just before a restore' : f.name;
};

/** The daily encrypted backups on OneDrive, with a way back. */
export function OneDriveBackups() {
  const s = useSyncStatus();
  const toast = useToast();
  const [list, setList] = useState<DriveItem[] | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState('');
  const [pick, setPick] = useState<DriveItem | null>(null);
  const load = async () => {
    setBusy('list');
    try {
      setList(await listBackups());
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const restore = async (f: DriveItem) => {
    setBusy(f.name);
    try {
      await restoreRemoteBackup(f.name);
      toast('Backup restored');
      setList(await listBackups());
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="section panel stack">
      <h2>Backups on OneDrive</h2>
      <p className="tip">One encrypted backup is saved per day, after the first sync of that day. Restoring one brings back the whole portfolio as it was then. The current version is saved first, so you can always go back.</p>
      {!list ? (
        <div>
          <button className="btn" disabled={!!busy} onClick={load}>
            {busy ? 'Looking…' : 'Show backups'}
          </button>
        </div>
      ) : list.length ? (
        <>
          <div className="list">
            {(all ? list : list.slice(0, 10)).map((f) => (
              <div className="list-row" key={f.id}>
                <div className="grow">
                  <div className="title">{name(f)}</div>
                  <div className="meta">
                    Saved {when(f.lastModifiedDateTime)}
                    {f.size ? ` · ${Math.max(1, Math.round(f.size / 1024))} KB` : ''}
                  </div>
                </div>
                <button className="btn sm" disabled={!!busy || s.phase === 'syncing'} onClick={() => setPick(f)}>
                  {busy === f.name ? 'Restoring…' : 'Restore'}
                </button>
              </div>
            ))}
          </div>
          {!all && list.length > 10 ? (
            <div>
              <button className="btn sm ghost" onClick={() => setAll(true)}>
                Show all {list.length}
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <p className="muted small">No backups yet. The first one is made after the next sync.</p>
      )}
      {pick ? (
        <Confirm
          title={`Restore the backup of ${name(pick)}?`}
          body={`The portfolio goes back to how it was then, on this device and on every device that syncs. Anything changed after ${when(pick.lastModifiedDateTime)} disappears from the portfolio. The current version is saved in this list first.`}
          confirm="Restore this backup"
          danger
          onClose={() => setPick(null)}
          onYes={() => void restore(pick)}
        />
      ) : null}
    </div>
  );
}

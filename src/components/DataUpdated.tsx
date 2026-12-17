import { useSyncStatus } from '../lib/useSync';

const when = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `today ${t}` : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${t}`;
};

/** When the portfolio on OneDrive last changed and by whom, and when this device last looked. */
export function DataUpdated({ light }: { light?: boolean }) {
  const { state } = useSyncStatus();
  if (!state.location || !state.remoteUpdatedAt) return null;
  const by = state.remoteUpdatedBy;
  return (
    <div className={light ? 'hh-updated light' : 'hh-updated'}>
      <div>
        Data updated <b>{when(state.remoteUpdatedAt)}</b>
        {by ? (by === 'this device' ? ' from this device' : ` by ${by.split(' ')[0]}`) : ''}
      </div>
      {state.lastSyncAt ? <div className="hh-checked">Checked {when(state.lastSyncAt)}</div> : null}
    </div>
  );
}

import { usePortfolio } from '../lib/usePortfolio';
import { saveSettings } from '../lib/db';
import type { Ccy } from '../lib/types';

/** EUR or RON for every figure in the app; shown at the top right of the pages with totals. */
export function CcySwitch() {
  const { ccy } = usePortfolio();
  return (
    <div className="hf-modes" role="group" aria-label="Show amounts in">
      {(['EUR', 'RON'] as Ccy[]).map((c) => (
        <button key={c} type="button" aria-pressed={c === ccy} onClick={() => saveSettings({ reportCcy: c })}>
          {c}
        </button>
      ))}
    </div>
  );
}

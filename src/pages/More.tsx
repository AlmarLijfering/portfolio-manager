import { Link } from 'react-router-dom';
import { MENU } from '../App';
import { Icon, PageHead, Seg } from '../components/ui';
import { usePortfolio } from '../lib/usePortfolio';
import { saveSettings } from '../lib/db';
import type { Ccy } from '../lib/types';

export default function More() {
  const { ccy } = usePortfolio();
  return (
    <>
      <PageHead title="More">
        <Seg<Ccy> value={ccy} options={[['EUR', 'EUR'], ['RON', 'RON']]} onChange={(c) => saveSettings({ reportCcy: c })} ariaLabel="Reporting currency" />
      </PageHead>
      <div className="list">
        {MENU.filter((e): e is Extract<(typeof MENU)[number], { to: string }> => 'to' in e).map((e) => (
          <Link key={e.to} to={e.to} className="list-row click" style={{ textDecoration: 'none', color: 'inherit' }}>
            <Icon name={e.icon} />
            <span className="grow title">{e.name}</span>
          </Link>
        ))}
      </div>
    </>
  );
}

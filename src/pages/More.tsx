import { Link } from 'react-router-dom';
import { DataUpdated } from '../components/DataUpdated';
import { Icon, PageHead, Seg } from '../components/ui';
import { usePortfolio } from '../lib/usePortfolio';
import { saveSettings } from '../lib/db';
import { MENU_ITEMS, useMenu, type MenuItemDef } from '../lib/menu';
import type { Ccy } from '../lib/types';

/** The menu on a phone: everything that is not in the bar at the bottom, with what it is for. */
export default function More() {
  const { ccy } = usePortfolio();
  const menu = useMenu();
  const bar = new Set(menu.bar.map((e) => e.id));
  const shown = new Set(menu.visible.map((e) => e.id));
  const groups: Array<{ id: string; label?: string; items: Array<MenuItemDef & { name: string }> }> = menu.groups.map((g) => ({ ...g, items: g.items.filter((e) => !bar.has(e.id)) }));
  const rest = MENU_ITEMS.filter((e) => !shown.has(e.id) && !e.to.startsWith('/settings')).map((e) => ({ ...e, name: e.label }));
  if (rest.length) groups.push({ id: 'rest', label: 'Not in your menu', items: rest });
  return (
    <>
      <PageHead title="More">
        <Seg<Ccy> value={ccy} options={[['EUR', 'EUR'], ['RON', 'RON']]} onChange={(c) => saveSettings({ reportCcy: c })} ariaLabel="Reporting currency" />
      </PageHead>
      {groups
        .filter((g) => g.items.length)
        .map((g) => (
          <section key={g.id} style={{ marginBottom: 16 }}>
            {g.label ? <h3 style={{ margin: '0 0 6px' }}>{g.label}</h3> : null}
            <div className="list">
              {g.items.map((e) => (
                <Link key={e.id} to={e.to} className="list-row click" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <Icon name={e.icon} />
                  <span className="grow">
                    <span className="title" style={{ display: 'block' }}>
                      {e.name}
                    </span>
                    <span className="meta">{e.desc}</span>
                  </span>
                  <Icon name="chev" size={16} />
                </Link>
              ))}
            </div>
          </section>
        ))}
      <DataUpdated light />
    </>
  );
}

import { NavLink } from 'react-router-dom';
import { useT } from '../i18n.js';
import { useAlertCount } from '../notify/AlertsProvider.jsx';
import Icon from './Icon.jsx';
const tabs = [
  ['/', 'tab.today', 'today'],
  ['/search', 'tab.search', 'search'],
  ['/brief', 'tab.brief', 'brief'],
  ['/alerts', 'tab.alerts', 'alerts'],
  ['/review', 'tab.review', 'review'],
];
export default function TabBar() {
  const t = useT();
  const alerts = useAlertCount();
  return (
    <nav className="tabbar" aria-label="Main navigation">
      {tabs.map(([to, label, icon]) => (
        <NavLink key={to} to={to} end={to === '/' || to === '/brief'}>
          <span className="tab-icon">
            <Icon name={icon} />
          </span>
          {to === '/alerts' && alerts > 0 && (
            <span className="tab-count" aria-label={`${alerts} open alerts`}>
              {alerts > 9 ? '9+' : alerts}
            </span>
          )}
          <span>{t(label)}</span>
        </NavLink>
      ))}
    </nav>
  );
}

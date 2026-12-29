// A2 - Alerts screen (sits inside the app's main screen area): every open suspected false merge, newest first, with a live / reconnecting / demo pill.
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import AlertCard from '../components/AlertCard.jsx';
import { useT } from '../i18n.js';
import { useAlerts } from '../notify/AlertsProvider.jsx';

const PILL = { live: 'alerts.live', connecting: 'alerts.reconnecting', reconnecting: 'alerts.reconnecting', demo: 'alerts.demo' };

export default function Alerts() {
  const t = useT();
  const { alerts, status, resolve } = useAlerts();
  const { hash } = useLocation();

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [hash, alerts.length]);

  return (
    <section className="alerts">
      <div className="alerts-head">
        <h1>{t('alerts.title')}</h1>
        <span className={`pill pill-${status}`}>{t(PILL[status] || 'alerts.reconnecting')}</span>
      </div>
      {alerts.length === 0 ? (
        <p className="note">{t('alerts.empty')}</p>
      ) : (
        alerts.map((alert) => <AlertCard key={alert.id} alert={alert} onResolve={resolve} />)
      )}
    </section>
  );
}

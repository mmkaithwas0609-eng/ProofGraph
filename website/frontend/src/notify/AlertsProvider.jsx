// A2 - keeps the open alerts live for every screen, notifies the phone, and shows an in-app banner.
// Wraps the whole app in main.jsx. Screens read it with useAlerts():
//   const { alerts, count, status, resolve } = useAlerts();
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { translate } from '../i18n.js';
import samples from '../mocks/alerts.json';
import { getServerUrl, loadSettings, useSettings } from '../settings.js';
import { showAlertNotification } from './notify.js';
import { createAlertStream, fetchAlerts, resolveAlert } from './stream.js';

const AlertsContext = createContext(null);
const DEMO_LIVE_AFTER_MS = 8000;

const newestFirst = (list) => [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

export function AlertsProvider({
  children,
  createStream = createAlertStream,
  notify = showAlertNotification,
  demoLiveAfterMs = DEMO_LIVE_AFTER_MS,
}) {
  const settings = useSettings();
  const [alerts, setAlerts] = useState([]);
  const [status, setStatus] = useState('connecting');
  const [banner, setBanner] = useState(null);
  const [toast, setToast] = useState('');
  const known = useRef(new Set());
  const primed = useRef(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const base = getServerUrl();
  const demo = settings.demoData || !base;

  const say = (key) => translate(loadSettings().language, key);

  const arrive = useCallback(
    (alert, { quiet = false } = {}) => {
      const isNew = !known.current.has(alert.id);
      known.current.add(alert.id);
      setAlerts((list) => newestFirst([alert, ...list.filter((a) => a.id !== alert.id)]));
      if (isNew && !quiet) {
        setBanner(alert);
        notify(alert, translate(loadSettings().language, 'alerts.notify.title'));
      }
    },
    [notify],
  );

  // The backend's full list of open alerts: anything missing was split or kept somewhere else.
  const snapshot = useCallback(
    (list) => {
      const open = new Set(list.map((a) => a.id));
      list.forEach((a) => arrive(a, { quiet: known.current.has(a.id) || !primed.current }));
      primed.current = true;
      setAlerts((now) => now.filter((a) => open.has(a.id)));
      setBanner((b) => (b && !open.has(b.id) ? null : b));
      setUpdatedAt(Date.now());
    },
    [arrive],
  );

  const leave = useCallback((id) => {
    setAlerts((list) => list.filter((a) => a.id !== id));
    setBanner((b) => (b?.id === id ? null : b));
  }, []);

  useEffect(() => {
    known.current = new Set();
    primed.current = false;
    setAlerts([]);
    if (demo) {
      setStatus('demo');
      samples.alerts.forEach((a) => arrive(a, { quiet: true }));
      const timer = setTimeout(() => arrive({ ...samples.live_demo_alert, created_at: new Date().toISOString() }), demoLiveAfterMs);
      return () => clearTimeout(timer);
    }
    let cancelled = false;
    fetchAlerts(base)
      .then((list) => {
        if (cancelled) return;
        list.forEach((a) => arrive(a, { quiet: true }));
        primed.current = true;
        setUpdatedAt(Date.now());
      })
      .catch(() => {});
    const stream = createStream({
      baseUrl: base,
      onAlert: (a) => {
        arrive(a);
        setUpdatedAt(Date.now());
      },
      onSnapshot: snapshot,
      onResolved: leave,
      onStatus: setStatus,
    });
    return () => {
      cancelled = true;
      stream.close();
    };
  }, [base, demo, arrive, leave, snapshot, createStream, demoLiveAfterMs]);

  const resolve = useCallback(
    async (id, action) => {
      try {
        if (!demo) await resolveAlert(base, id, action);
        leave(id);
        setToast(say(action === 'split' ? 'alerts.done.split' : 'alerts.done.keep'));
        return true;
      } catch {
        setToast(say('alerts.failed'));
        return false;
      } finally {
        setTimeout(() => setToast(''), 3500);
      }
    },
    [base, demo, leave],
  );

  const value = { alerts, count: alerts.length, status, resolve, toast, updatedAt };
  return (
    <AlertsContext.Provider value={value}>
      {banner && (
        <div className="alert-banner" role="alert">
          <strong>{say('alerts.notify.title')}</strong>
          <span>{banner.account_name || banner.account_id}</span>
          <Link to={`/alerts#${banner.id}`} className="btn btn-small" onClick={() => setBanner(null)}>
            {say('tab.alerts')}
          </Link>
          <button type="button" className="banner-close" aria-label="Close" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}
      {children}
      {toast && (
        <p className="toast" role="status">
          {toast}
        </p>
      )}
    </AlertsContext.Provider>
  );
}

export function useAlerts() {
  const value = useContext(AlertsContext);
  if (!value) throw new Error('useAlerts() must be used inside <AlertsProvider>');
  return value;
}

// Red dot on the Alerts tab. Returns 0 outside the provider, so screens can be tested on their own.
// For screens that also work outside the provider (and in tests): never throws.
export function useAlertsIfAny() {
  return useContext(AlertsContext) ?? { alerts: [], count: 0, updatedAt: null };
}

export function useAlertCount() {
  return useContext(AlertsContext)?.count ?? 0;
}

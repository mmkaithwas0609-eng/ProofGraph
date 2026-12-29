import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, API_URL, usingMocks } from '../api.js';
import { wantedDataset } from './dataset.js';

// One live feed of suspected false merges for the whole app: the menu badge, the pop-up,
// the dashboard and the Alerts page all read it. It listens to server-sent events and
// falls back to asking every 3 seconds if the stream is not available.
const Feed = createContext({ alerts: [], history: [], mode: 'off', revision: 0, fresh: null, refresh: () => {}, dismiss: () => {} });
export const useAlerts = () => useContext(Feed);
const POLL_MS = 3000;

export function AlertsProvider({ children }) {
  const [state, setState] = useState({ alerts: [], history: [], mode: 'connecting', revision: 0, loaded: false });
  const [fresh, setFresh] = useState(null);
  const known = useRef(null);

  const take = useCallback((alerts, extra = {}) => {
    const list = Array.isArray(alerts) ? alerts : [];
    if (known.current) {
      const added = list.filter((a) => !known.current.has(a.id));
      if (added.length) setFresh({ alert: added[0], more: added.length - 1 });
    }
    known.current = new Set(list.map((a) => a.id));
    setState((s) => ({ ...s, ...extra, alerts: list, loaded: true }));
  }, []);

  // Goes up when stored data may have changed, so other parts of the screen know to ask again.
  const changed = useCallback(() => setState((s) => ({ ...s, revision: s.revision + 1 })), []);

  const load = useCallback(
    () =>
      api.alerts().then(
        ({ data, source }) => {
          take(data?.alerts, { history: Array.isArray(data?.history) ? data.history : [] });
          return source;
        },
        () => null,
      ),
    [take],
  );

  const refresh = useCallback(() => load().then(changed), [load, changed]);

  useEffect(() => {
    let stream;
    let timer;
    let stopped = false;
    const poll = async () => {
      const source = await load();
      if (stopped) return;
      setState((s) => ({ ...s, mode: source === 'live' ? 'polling' : 'offline' }));
      timer = setTimeout(poll, source === 'live' ? POLL_MS : POLL_MS * 4);
    };
    load().then((source) => {
      if (stopped) return;
      if (usingMocks()) setState((s) => ({ ...s, mode: 'demo' }));
      else if (source !== 'live' || typeof EventSource === 'undefined') poll();
      else {
        stream = new EventSource(`${API_URL}/api/v1/alerts/stream${wantedDataset() ? `?dataset=${wantedDataset()}` : ''}`);
        stream.addEventListener('snapshot', (event) => {
          take(JSON.parse(event.data), { mode: 'live' });
          changed();
        });
        stream.onerror = () => {
          if (stream.readyState !== EventSource.CLOSED) return; // the browser is already reconnecting
          stream.close();
          poll();
        };
      }
    });
    return () => {
      stopped = true;
      stream?.close();
      clearTimeout(timer);
    };
  }, [load, take, changed]);

  const dismiss = useCallback(() => setFresh(null), []);
  return <Feed.Provider value={{ ...state, fresh, refresh, dismiss }}>{children}</Feed.Provider>;
}

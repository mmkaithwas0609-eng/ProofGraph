// A2 - the live alert stream. Opens GET /api/v1/alerts/stream (server-sent events) and calls you back:
//   onAlert(alert)      a new suspected false merge
//   onSnapshot(list)    every open alert; the backend sends it on connect and after each change,
//                       so an alert split or kept on another phone disappears here too
//   onResolved(id)      (older backends) someone split or kept one alert
//   onStatus(status)    'connecting' | 'live' | 'reconnecting'
// Every alert passes through normaliseAlert(), so the screens see one shape whatever the backend sends.
// Reconnects by itself after Wi-Fi drops (1 s, 2 s, 5 s, then every 10 s).
// Phones without EventSource fall back to asking GET /api/v1/alerts every 5 seconds.
const BACKOFF_MS = [1000, 2000, 5000, 10000];

// The backend groups the records that should not be together: groups = [[{record_id, type, name}], ...].
// The card shows the first record of each group, side by side.
export function normaliseAlert(raw) {
  if (!raw || !raw.id) return null;
  const fromGroups = (raw.groups || []).filter((g) => Array.isArray(g) && g.length).map((g) => ({ ...g[0], more: g.length - 1 }));
  const records = raw.records?.length
    ? raw.records
    : fromGroups.length
      ? fromGroups
      : (raw.record_ids || []).map((id) => ({ record_id: id }));
  return { ...raw, severity: String(raw.severity || 'medium').toLowerCase(), records };
}

export const alertList = (body) => (Array.isArray(body) ? body : body?.alerts || []).map(normaliseAlert).filter(Boolean);

export function createAlertStream({
  baseUrl,
  onAlert,
  onResolved = () => {},
  onSnapshot = null,
  onStatus = () => {},
  EventSourceImpl = globalThis.EventSource,
  fetchImpl = globalThis.fetch,
}) {
  let source = null;
  let timer = null;
  let attempt = 0;
  let closed = false;
  let pollTimer = null;
  let known = new Set();

  const parse = (raw) => {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  function open() {
    if (closed) return;
    onStatus(attempt === 0 ? 'connecting' : 'reconnecting');
    source = new EventSourceImpl(`${baseUrl}/api/v1/alerts/stream`);
    source.onopen = () => {
      attempt = 0;
      onStatus('live');
    };
    source.addEventListener('alert', (event) => {
      const alert = normaliseAlert(parse(event.data));
      if (alert) onAlert(alert);
    });
    source.addEventListener('snapshot', (event) => {
      const list = alertList(parse(event.data));
      if (onSnapshot) onSnapshot(list);
      else list.forEach((a) => onAlert(a));
    });
    source.addEventListener('resolved', (event) => {
      const data = parse(event.data);
      if (data?.id) onResolved(data.id);
    });
    source.onerror = () => {
      source.close();
      onStatus('reconnecting');
      const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
      attempt += 1;
      timer = setTimeout(open, wait);
    };
  }

  async function poll() {
    try {
      const response = await fetchImpl(`${baseUrl}/api/v1/alerts`);
      if (!response.ok) throw new Error(String(response.status));
      const list = alertList(await response.json());
      const now = new Set(list.map((a) => a.id));
      list.filter((a) => !known.has(a.id)).forEach(onAlert);
      [...known].filter((id) => !now.has(id)).forEach(onResolved);
      known = now;
      onStatus('live');
    } catch {
      onStatus('reconnecting');
    }
    if (!closed) pollTimer = setTimeout(poll, 5000);
  }

  if (typeof EventSourceImpl === 'function') open();
  else poll();

  return {
    close() {
      closed = true;
      clearTimeout(timer);
      clearTimeout(pollTimer);
      source?.close();
    },
  };
}

export async function fetchAlerts(baseUrl, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(`${baseUrl}/api/v1/alerts`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return alertList(await response.json());
}

export async function resolveAlert(baseUrl, id, action, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(`${baseUrl}/api/v1/alerts/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

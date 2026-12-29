// A2 - the rep's settings: server address, language, notifications, demo data.
// Saved in the phone's storage, so they survive closing the app.
// A1's api.js reads the server with getServerUrl().
import { useSyncExternalStore } from 'react';

const KEY = 'proofgraph.settings.v1';
const DEFAULTS = { serverUrl: '', language: 'en', notifications: true, demoData: false };
const listeners = new Set();
let cache = null;

export const LANGUAGES = [
  ['en', 'English'],
  ['hi', 'हिन्दी'],
  ['kn', 'ಕನ್ನಡ'],
];

export function isNativeApp() {
  return Boolean(globalThis.Capacitor?.isNativePlatform?.());
}

// In the browser the app is served by the laptop, so the API is the same machine on port 8001
// (the app's own backend; 8000 is left free for anything else on the laptop).
// Inside the APK the page is the phone's own localhost, so the rep must enter the laptop's address.
export function defaultServerUrl() {
  if (isNativeApp() || typeof window === 'undefined') return '';
  const { protocol, hostname } = window.location;
  if (!hostname) return '';
  return `${protocol === 'https:' ? 'https:' : 'http:'}//${hostname}:8001`;
}

// "192.168.1.20:8001" -> "http://192.168.1.20:8001"; trailing slashes removed.
export function normalizeServerUrl(input) {
  let url = String(input || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '');
}

function read() {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

export function loadSettings() {
  if (!cache) cache = read();
  return cache;
}

export function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  if ('serverUrl' in patch) next.serverUrl = normalizeServerUrl(patch.serverUrl);
  cache = next;
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked (private mode): keep the settings in memory */
  }
  if (isNativeApp()) {
    import('@capacitor/preferences').then(({ Preferences }) => Preferences.set({ key: KEY, value: JSON.stringify(next) })).catch(() => {});
  }
  listeners.forEach((fn) => fn(next));
  return next;
}

// Inside the APK the WebView's storage can be cleared by Android, so settings are also kept in
// Capacitor Preferences. main.jsx awaits this before the first screen is drawn.
export async function hydrateNativeSettings() {
  if (!isNativeApp()) return false;
  try {
    const { Preferences } = await import('@capacitor/preferences');
    const { value } = await Preferences.get({ key: KEY });
    if (value) {
      cache = { ...DEFAULTS, ...JSON.parse(value) };
      globalThis.localStorage?.setItem(KEY, value);
    }
    return true;
  } catch {
    return false;
  }
}

export function resetSettingsForTests() {
  cache = null;
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function getServerUrl() {
  return loadSettings().serverUrl || defaultServerUrl();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useSettings() {
  return useSyncExternalStore(subscribe, loadSettings, loadSettings);
}

// Ask the server if it is there. Resolves { ok, ms, detail }.
export async function testServer(url, { timeoutMs = 4000, fetchImpl = globalThis.fetch } = {}) {
  const base = normalizeServerUrl(url);
  if (!base) return { ok: false, ms: 0, detail: 'empty' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetchImpl(`${base}/api/health`, { signal: controller.signal });
    const body = response.ok ? await response.json() : null;
    return {
      ok: response.ok,
      ms: Date.now() - started,
      detail: body ? `${body.records} records, ${body.accounts} accounts` : `HTTP ${response.status}`,
    };
  } catch (error) {
    return { ok: false, ms: Date.now() - started, detail: error.name === 'AbortError' ? 'timeout' : 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

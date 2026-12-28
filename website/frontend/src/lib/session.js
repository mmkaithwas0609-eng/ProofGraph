// The signed-in user on this device. The token is only ever sent to our own backend (see api.js).
const KEY = 'proofgraph.session';
const listeners = new Set();

export function getSession() {
  try {
    const value = JSON.parse(window.localStorage.getItem(KEY));
    return value?.token && value?.user ? value : null;
  } catch {
    return null;
  }
}

export const getToken = () => (typeof window === 'undefined' ? '' : getSession()?.token || '');

export function setSession(value) {
  try {
    if (value) window.localStorage.setItem(KEY, JSON.stringify(value));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the session lasts until the page closes */
  }
  listeners.forEach((tell) => tell());
}

export function onSession(tell) {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

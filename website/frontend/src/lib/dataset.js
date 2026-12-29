// Which data the site shows: real public records, or the synthetic test set.
// `wanted` is this viewer's choice (none means the backend decides). `used` is what the last reply really held.
import { useSyncExternalStore } from 'react';

const KEY = 'proofgraph.dataset';
const listeners = new Set();
let state = { used: null, reason: '' };

export function wantedDataset() {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === 'real' || value === 'synthetic' ? value : '';
  } catch {
    return '';
  }
}

export function chooseDataset(name) {
  try {
    window.localStorage.setItem(KEY, name);
    window.localStorage.removeItem('proofgraph.recent'); // account numbers differ between datasets
  } catch {
    /* storage blocked: the choice cannot be kept */
  }
  window.location.assign(
    window.location.pathname === '/account' || window.location.pathname.startsWith('/account/') ? '/search' : window.location.pathname,
  );
}

// used: 'real' | 'synthetic' | 'saved' (the copy inside this page, when no backend answers)
export function noteDataset(used, reason = '') {
  if (!used || (used === state.used && reason === state.reason)) return;
  state = { used, reason };
  listeners.forEach((tell) => tell());
}

const subscribe = (tell) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};

export const useDataset = () => useSyncExternalStore(subscribe, () => state);

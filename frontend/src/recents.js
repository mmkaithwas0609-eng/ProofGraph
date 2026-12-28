// Accounts opened on this device, newest first. A convenience only.
const KEY = 'proofgraph.recent';

export function getRecents() {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY));
    return Array.isArray(list) ? list.filter((x) => x && x.id && x.name) : [];
  } catch {
    return [];
  }
}

export function addRecent(id, name) {
  try {
    const next = [{ id, name }, ...getRecents().filter((x) => x.id !== id)].slice(0, 4);
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked */
  }
}

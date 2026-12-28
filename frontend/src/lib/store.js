// Small per-device storage. Every access is guarded: storage can be blocked.
export function load(key, fallback) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const ACTIVITY = 'proofgraph.activity';
export const activity = () => {
  const list = load(ACTIVITY, []);
  return Array.isArray(list) ? list : [];
};
// Never pass names, phones or emails here: the log must not hold personal data.
export const logActivity = (action, detail) =>
  save(ACTIVITY, [{ time: new Date().toISOString(), action, detail }, ...activity()].slice(0, 50));

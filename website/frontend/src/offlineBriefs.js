const KEY = 'proofgraph.mobile.briefs.v1';
const LIMIT = 20;
export function readSavedBriefs() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
export function saveBrief(brief) {
  if (!brief?.account_id) return readSavedBriefs();
  const current = readSavedBriefs().filter((item) => item.account_id !== brief.account_id);
  const next = [{ ...brief, _saved_at: new Date().toISOString() }, ...current].slice(0, LIMIT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* Keep the live brief usable if storage is full or disabled. */
  }
  return next;
}
export function getSavedBrief(accountId) {
  return readSavedBriefs().find((item) => item.account_id === accountId) || null;
}
export function clearSavedBriefs() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* no-op */
  }
}

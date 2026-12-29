// A1 - one place for every call the rep screens make.
// The server address comes from A2's Settings screen (settings.js), so every screen uses the same one.
// Tries the dossier's /api/v1 paths first and falls back to the Round 2 /api paths on 404.
import { getServerUrl } from './settings.js';

async function request(path, options = {}) {
  const response = await fetch(`${getServerUrl()}${path}`, {
    headers: { Accept: 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!response.ok) {
    // The server explains refusals in {"detail": ...}; show that reason instead of a bare status code.
    let reason = '';
    try {
      const body = await response.json();
      reason = typeof body.detail === 'string' ? body.detail : body.detail?.message || '';
    } catch {
      /* not JSON */
    }
    const error = new Error(reason || `ProofGraph server returned ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function versioned(primary, legacy, options) {
  try {
    return await request(`/api/v1${primary}`, options);
  } catch (error) {
    if (error.status !== 404) throw error;
    return request(`/api${legacy}`, options);
  }
}

export const api = {
  health: () => versioned('/health', '/health'),
  // Hybrid search in one pass: keyword (BM25 + GSTIN, PAN, phone, PIN) + semantic (names) + vector
  // (character 3-grams). No language model, so it answers in milliseconds.
  search: (q) => request(`/api/v1/find?q=${encodeURIComponent(q)}`),
  metrics: () => versioned('/metrics', '/metrics'),
  // Who to approach first: recent and important customers; the top 20 have their merges checked first.
  priority: (limit = 30) => request(`/api/v1/priority?limit=${limit}`),
  // What one upload did: every row, its customer and why, priority, and the merge check.
  uploadAnalysis: (id) => request(`/api/v1/imports/${encodeURIComponent(id)}/analysis`),
  // Download links for the same analysis (Excel or CSV).
  uploadAnalysisUrl: (id, ext) => `${getServerUrl()}/api/v1/imports/${encodeURIComponent(id)}/analysis.${ext}`,
  // Which rows were merged into a customer, in joining order, with the clue that joined each one.
  mergeTrace: (id) => request(`/api/v1/account/${encodeURIComponent(id)}/merge`),
  account: (id) => versioned(`/account/${encodeURIComponent(id)}`, `/account/${encodeURIComponent(id)}`),
  review: () => versioned('/review', '/review'),
  labelReview: (aId, bId, label) =>
    versioned('/review/label', '/review/label', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ a_id: aId, b_id: bId, label }),
    }),
  // Upload (docs/IMPORT.md): preview first, then import with the chosen columns and record type.
  importPreview: (file) => {
    const body = new FormData();
    body.append('file', file);
    return request('/api/v1/import/preview', { method: 'POST', body });
  },
  importFile: (file, mapping, recordType, parentFilter) => {
    const body = new FormData();
    body.append('file', file);
    const chosen = Object.fromEntries(Object.entries(mapping || {}).filter(([, header]) => header && header.length));
    if (Object.keys(chosen).length) body.append('mapping', JSON.stringify(chosen));
    if (recordType) body.append('record_type', recordType);
    if (parentFilter) body.append('parent_filter', parentFilter);
    return request('/api/v1/import', { method: 'POST', body });
  },
  imports: () => request('/api/v1/imports'),
  // Puts the starting data back (the 600-row demo set, or the real records): removes every upload,
  // review answer and alert decision. Returns { records, accounts, alerts, review }.
  resetDemo: () => request('/api/v1/dataset/demo600', { method: 'POST' }),
  // Customers due for a reorder: stage "Repeat due", or no order for 90 days.
  today: async () => {
    const data = await versioned('/territory', '/territory');
    const rows = Array.isArray(data) ? data : data.accounts || data.due || [];
    return rows.filter((x) => /repeat due/i.test(x.stage || '') || (x.last_order_days != null && x.last_order_days >= 90));
  },
  // The clues that join two records, and the match probability they add up to.
  explainPair: (a, b) => request(`/api/v1/explain/pair?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  // Buyers worth calling, each with its proof ("79 drone bids on GeM, newest 1 day ago").
  leads: async () => {
    const data = await versioned('/leads', '/leads');
    return Array.isArray(data) ? data : data.leads || [];
  },
};

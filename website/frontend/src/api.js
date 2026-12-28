// Every backend call lives here. Screens never call fetch() themselves.
//
// Switching data (section 13 fallback):
//   in code     set USE_MOCKS to false below (Day 4)
//   in console  useMocks(true) or useMocks(false); useMocks(null) goes back to the code value
//
// Reads fall back to demo data if the backend fails. Writes never do: they either
// reach the backend or report that nothing changed.
import { mockApi, MockNotFound } from './mocks/mockApi.js';

export const USE_MOCKS = true;

const STORAGE_KEY = 'proofgraph.useMocks';
const env = import.meta.env || {};
export const API_URL = env.VITE_API_URL || '';
export const TIMEOUTS = { read: 1800, write: 20000, regenerate: 90000 };

export function usingMocks() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'true' || stored === 'false') return stored === 'true';
  } catch {
    /* storage blocked: use the code value */
  }
  if (env.VITE_USE_MOCKS === 'true') return true;
  if (env.VITE_USE_MOCKS === 'false') return false;
  return USE_MOCKS;
}

export function setUseMocks(value) {
  try {
    if (value === null || value === undefined) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, String(Boolean(value)));
  } catch {
    /* storage blocked */
  }
}

if (typeof window !== 'undefined') {
  window.useMocks = (value) => {
    setUseMocks(value);
    window.location.reload();
  };
}

export class ApiError extends Error {
  // kind: 'offline' | 'server' | 'badShape' | 'notFound' | 'rejected'
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

// ---- Shape guards: a missing field shows as empty, it never crashes a screen ----
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v, fallback = '') => (typeof v === 'string' || typeof v === 'number' ? String(v) : fallback);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strings = (v) =>
  arr(v)
    .map((x) => str(x))
    .filter(Boolean);

function need(condition) {
  if (!condition) throw new ApiError('badShape', 'The backend sent an unexpected response.');
}

const source = (s) => ({
  record_id: str(obj(s).record_id, '?'),
  type: str(obj(s).type),
  days_ago: num(obj(s).days_ago),
  reliability: num(obj(s).reliability),
  freshness: num(obj(s).freshness),
});

const record = (r) => ({ record_id: str(obj(r).record_id, '?'), type: str(obj(r).type), summary: str(obj(r).summary) });

export const shape = {
  health(d) {
    need(d && typeof d === 'object' && 'db' in d);
    return { db: Boolean(d.db), records: num(d.records), accounts: num(d.accounts), dataset_seed: num(d.dataset_seed) };
  },
  search(d) {
    need(Array.isArray(obj(d).results));
    return {
      query: str(d.query),
      took_ms: num(d.took_ms),
      results: d.results
        .map(obj)
        .filter((r) => r.account_id)
        .map((r) => ({
          account_id: str(r.account_id),
          name: str(r.name, 'Unnamed account'),
          matched_on: str(r.matched_on),
          district: str(r.district),
          identity_state: str(r.identity_state, 'Unknown'),
          records: num(r.records),
        })),
    };
  },
  account(d) {
    need(d && typeof d === 'object' && !Array.isArray(d) && 'claims' in d);
    if (!d.account_id || (!d.legal_name && arr(d.claims).length === 0)) throw new ApiError('notFound', 'No such account.');
    const identity = obj(d.identity);
    const pitch = obj(d.pitch);
    return {
      account_id: str(d.account_id),
      legal_name: str(d.legal_name, 'Unnamed account'),
      identity: {
        state: str(identity.state, 'Unknown'),
        confidence: num(identity.confidence),
        merged: Object.fromEntries(Object.entries(obj(identity.merged)).filter(([, n]) => num(n) > 0)),
      },
      stage: str(d.stage),
      lifetime_value_inr: num(d.lifetime_value_inr),
      last_order_days: num(d.last_order_days),
      pitch: { items: strings(pitch.items), build: str(pitch.build), reason: str(pitch.reason), timing: str(pitch.timing) },
      claims: arr(d.claims)
        .map(obj)
        .map((c) => ({
          fact: str(c.fact, 'Fact'),
          value: str(c.value),
          state: str(c.state, 'Unknown'),
          confidence: num(c.confidence),
          last_seen_days: num(c.last_seen_days),
          origins: num(c.origins),
          pii: Boolean(c.pii),
          sources: arr(c.sources).map(source),
        })),
    };
  },
  territory(d) {
    need(Array.isArray(obj(d).accounts));
    const f = obj(d.filter);
    return {
      filter: { pin: str(f.pin), district: str(f.district), build: str(f.build) },
      accounts: d.accounts
        .map(obj)
        .filter((a) => a.account_id)
        .map((a) => ({
          account_id: str(a.account_id),
          name: str(a.name, 'Unnamed account'),
          score: num(a.score),
          lifetime_value_inr: num(a.lifetime_value_inr),
          last_order_days: num(a.last_order_days),
          stage: str(a.stage),
          top_gap: str(a.top_gap),
        })),
    };
  },
  metrics(d) {
    need(d && typeof d === 'object' && d.proofgraph && d.naive);
    const side = (s) => ({
      match_rate: num(obj(s).match_rate),
      false_merge_rate: num(obj(s).false_merge_rate),
      tp: num(obj(s).tp),
      fp: num(obj(s).fp),
      fn: num(obj(s).fn),
    });
    return {
      identity_records: num(d.identity_records),
      true_pairs: num(d.true_pairs),
      proofgraph: side(d.proofgraph),
      naive: side(d.naive),
      errors: arr(d.errors)
        .map(obj)
        .map((e) => ({
          kind: str(e.kind),
          a: str(e.a, '?'),
          b: str(e.b, '?'),
          evidence: strings(e.evidence),
          points: num(e.points),
          probability: num(e.probability),
          in_review_queue: Boolean(e.in_review_queue),
        })),
    };
  },
  review(d) {
    need(Array.isArray(d));
    return d
      .map(obj)
      .filter((p) => obj(p.a).record_id && obj(p.b).record_id)
      .map((p) => ({
        a: record(p.a),
        b: record(p.b),
        probability: num(p.probability),
        points: num(p.points),
        evidence: {
          strong: strings(obj(p.evidence).strong),
          weak: strings(obj(p.evidence).weak),
          against: strings(obj(p.evidence).against),
        },
      }));
  },
  leads(d) {
    need(Array.isArray(d));
    return d
      .map(obj)
      .filter((l) => l.account_id)
      .map((l) => ({
        account_id: str(l.account_id),
        name: str(l.name, 'Unnamed account'),
        district: str(l.district),
        score: num(l.score),
        evidence: strings(l.evidence),
      }));
  },
  people(d) {
    need(Array.isArray(d));
    return d
      .map(obj)
      .filter((p) => p.person_key)
      .map((p) => ({
        person_key: str(p.person_key),
        name: str(p.name, 'Unnamed person'),
        records: arr(p.records)
          .map(obj)
          .map((r) => ({
            record_id: str(r.record_id, '?'),
            type: str(r.type),
            fields: strings(r.fields),
            purpose: str(r.purpose),
          })),
      }));
  },
  receipt(d) {
    need(obj(d).receipt_id);
    return {
      receipt_id: str(d.receipt_id),
      time: str(d.time),
      person_key: str(d.person_key),
      records_changed: num(d.records_changed),
      fields_erased: strings(d.fields_erased),
      kept: str(d.kept),
    };
  },
};

// ---- Transport ----
async function http(path, { method = 'GET', body, signal, timeout = TIMEOUTS.read } = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel);
  const timer = setTimeout(cancel, timeout);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      signal: controller.signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 404) throw new ApiError('notFound', 'Not found.');
    if (response.status >= 500) throw new ApiError('server', `The backend failed (error ${response.status}).`);
    if (!response.ok) throw new ApiError('rejected', `The backend rejected the request (error ${response.status}).`);
    try {
      return await response.json();
    } catch {
      if (controller.signal.aborted) throw new ApiError('offline', 'The backend took too long to answer.');
      throw new ApiError('badShape', 'The backend sent an unexpected response.');
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof ApiError) throw error;
    throw new ApiError('offline', controller.signal.aborted ? 'The backend took too long to answer.' : 'The backend is not reachable.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

function fromMock(run, check) {
  try {
    return check(run());
  } catch (error) {
    if (error instanceof MockNotFound) throw new ApiError('notFound', 'Not found.');
    throw error;
  }
}

// Resolves to { data, source: 'live' | 'demo' | 'fallback', reason }
async function read(path, mock, check, signal) {
  if (usingMocks()) return { data: fromMock(mock, check), source: 'demo' };
  try {
    return { data: check(await http(path, { signal })), source: 'live' };
  } catch (error) {
    if (signal?.aborted || !['offline', 'server', 'badShape'].includes(error.kind)) throw error;
    console.warn(`[api] ${path}: ${error.message} Showing demo data.`);
    try {
      return { data: fromMock(mock, check), source: 'fallback', reason: error.message };
    } catch {
      throw error;
    }
  }
}

async function write(path, body, mock, check, timeout = TIMEOUTS.write) {
  if (usingMocks()) return { data: fromMock(mock, check), source: 'demo' };
  return { data: check(await http(path, { method: 'POST', body, timeout })), source: 'live' };
}

const query = (params) => {
  const pairs = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return pairs.length ? `?${new URLSearchParams(pairs)}` : '';
};

async function optional(path, options) {
  if (usingMocks()) return null;
  try {
    return await http(path, options);
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    return null;
  }
}

export const api = {
  // GET /api/v1/model -> { in_use, versions: [{ version, active, metrics: { learned, rules } }] }
  // (backend/api/routes_model.py). Returns the active learned model, or null while the rules run.
  model: async ({ signal } = {}) => {
    const d = obj(await optional('/api/v1/model', { signal }));
    const versions = Array.isArray(d.versions) ? d.versions : [];
    const active = obj(versions.find((v) => obj(v).active) || versions.find((v) => obj(v).version === d.in_use));
    const m = obj(obj(active.metrics).learned);
    const learned =
      num(m.match_rate) === null
        ? null
        : { version: str(active.version), match_rate: m.match_rate, false_merge_rate: num(m.false_merge_rate) };
    return { data: learned, source: 'live' };
  },
  // POST /api/v1/import (multipart: file, mapping?, record_type?) -> { rows_added, rows_skipped, skipped }
  // Contract: docs/IMPORT.md. Columns marked "Not in this file" ('') are left out of the mapping.
  importFile: async (file, mapping, recordType) => {
    if (usingMocks()) throw new ApiError('rejected', 'Importing needs the backend.');
    const chosen = Object.fromEntries(Object.entries(mapping || {}).filter(([, header]) => header));
    const body = new FormData();
    body.append('file', file);
    if (Object.keys(chosen).length) body.append('mapping', JSON.stringify(chosen));
    if (recordType) body.append('record_type', recordType);
    const data = obj(await http('/api/v1/import', { method: 'POST', body, timeout: TIMEOUTS.regenerate }));
    return {
      data: {
        imported: num(data.rows_added),
        skipped: num(data.rows_skipped),
        skippedRows: Array.isArray(data.skipped) ? data.skipped : [],
        importId: str(data.import_id),
      },
      source: 'live',
    };
  },
  health: ({ signal } = {}) => read('/api/health', () => mockApi.health(), shape.health, signal),
  search: (q, { signal } = {}) => read(`/api/search${query({ q })}`, () => mockApi.search(q), shape.search, signal),
  account: (id, daysAhead = 0, { signal } = {}) =>
    read(
      `/api/account/${encodeURIComponent(id)}${query({ days_ahead: daysAhead || '' })}`,
      () => mockApi.account(id, daysAhead),
      shape.account,
      signal,
    ),
  territory: ({ pin, district, build } = {}, { signal } = {}) =>
    read(`/api/territory${query({ pin, district, build })}`, () => mockApi.territory({ pin, district, build }), shape.territory, signal),
  metrics: ({ signal } = {}) => read('/api/metrics', () => mockApi.metrics(), shape.metrics, signal),
  review: ({ signal } = {}) => read('/api/review', () => mockApi.review(), shape.review, signal),
  leads: ({ signal } = {}) => read('/api/leads', () => mockApi.leads(), shape.leads, signal),
  findPerson: (q, { signal } = {}) => read(`/api/privacy/person${query({ q })}`, () => mockApi.findPerson(q), shape.people, signal),
  labelPair: (aId, bId, label) =>
    write('/api/review/label', { a_id: aId, b_id: bId, label }, () => mockApi.labelPair(aId, bId, label), shape.metrics),
  erasePerson: (personKey) => write('/api/privacy/erase', { person_key: personKey }, () => mockApi.erasePerson(personKey), shape.receipt),
  // The contract does not fix this response shape, so any successful reply is accepted.
  regenerate: ({ seed, companies, noise }) =>
    write(
      '/api/dataset/regenerate',
      { seed, companies, noise },
      () => ({}),
      (d) => d,
      TIMEOUTS.regenerate,
    ),
};

// In-memory stand-in for the backend. Reloading the page restores the original demo data.
import { ACCOUNTS, LEADS, METRICS, PEOPLE, REVIEW, SOURCE_RULES } from './data.js';
import { RULES } from '../config.js';
import { cleanPin, isPin } from '../format.js';

let erased = new Set();
let labelled = new Map();
let receipts = 411;

export function resetMocks() {
  erased = new Set();
  labelled = new Map();
  receipts = 411;
}

export class MockNotFound extends Error {}

const round = (n) => Math.round(n * 100) / 100;

export function scoreClaim(claim, daysAhead = 0) {
  const sources = claim.sources.map(([record_id, type, days, origin]) => {
    const rule = SOURCE_RULES[type];
    const age = days + daysAhead;
    return {
      record_id,
      type,
      days_ago: age,
      origin: origin || record_id,
      reliability: rule.reliability,
      freshness: 0.5 ** (age / rule.halfLife),
      stale: age > rule.staleAfter,
    };
  });
  const best = new Map();
  for (const s of sources) {
    best.set(s.origin, Math.max(best.get(s.origin) || 0, s.reliability * s.freshness));
  }
  const confidence = 1 - [...best.values()].reduce((miss, p) => miss * (1 - p), 1);
  let state = 'Unknown';
  if (sources.every((s) => s.stale)) state = 'Stale';
  else if (confidence >= RULES.confirmed) state = 'Confirmed';
  else if (confidence >= RULES.probable) state = 'Probable';
  return {
    fact: claim.fact,
    value: claim.value,
    state,
    confidence: round(confidence),
    last_seen_days: Math.min(...sources.map((s) => s.days_ago)),
    origins: best.size,
    pii: claim.pii,
    sources: sources.map(({ origin, stale, freshness, ...s }) => ({ ...s, freshness: round(freshness) })),
  };
}

export function normaliseName(text) {
  return String(text)
    .toLowerCase()
    .replace(/\bm\/s\b/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(shree|shri)\b/g, 'sri')
    .replace(/\b(private limited|private|limited|pvt|ltd|llp|enterprises)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

function matchedOn(account, q) {
  const raw = q.trim().toLowerCase();
  if (!raw) return null;
  if (isPin(raw)) return account.pin === cleanPin(raw) ? 'pin' : null;
  const compact = raw.replace(/\s/g, '').toUpperCase();
  const gstins = account.claims.filter((cl) => /gstin/i.test(cl.fact)).map((cl) => cl.value.split(' ')[0]);
  if (/^\d{2}[A-Z]/.test(compact) && gstins.some((g) => g.startsWith(compact))) return 'gstin';
  const digits = raw.replace(/\D/g, '').slice(-10);
  const erasedPhone = PEOPLE.some((p) => erased.has(p.person_key) && p.phone === account.phone);
  if (/^[+\d\s-]+$/.test(raw) && digits.length >= 6 && !erasedPhone && account.phone.includes(digits)) return 'phone';
  if (raw.includes('.') && account.domain.includes(raw.replace(/^.*@/, ''))) return 'email_domain';
  const wanted = normaliseName(raw);
  if (wanted.length < 2) return null;
  const name = normaliseName(account.name);
  if (name.includes(wanted)) return 'name';
  const typo = wanted.split(' ').every((w) => name.split(' ').some((n) => w.length > 3 && editDistance(w, n) <= 1));
  return typo ? 'name' : null;
}

const territoryScore = (a) => (a.lastOrder === null ? 0 : Math.round(a.value * 0.5 ** (a.lastOrder / 60) * 10) / 10);

function metricsNow() {
  const same = [...labelled.values()].filter((v) => v === 'same').length;
  const tp = METRICS.proofgraph.tp + same;
  const fn = METRICS.proofgraph.fn - same;
  const { fp } = METRICS.proofgraph;
  return {
    identity_records: METRICS.identity_records,
    true_pairs: METRICS.true_pairs,
    proofgraph: { tp, fp, fn, match_rate: tp / (tp + fn), false_merge_rate: fp / (tp + fp) },
    naive: { ...METRICS.naive },
    errors: METRICS.errors.filter((e) => !labelled.has(`${e.a}|${e.b}`)),
  };
}

export const mockApi = {
  health: () => ({ db: true, records: 412, accounts: ACCOUNTS.length, dataset_seed: 7 }),

  search(q) {
    const results = ACCOUNTS.map((a) => ({ a, on: matchedOn(a, q) }))
      .filter((x) => x.on)
      .slice(0, 6)
      .map(({ a, on }) => ({
        account_id: a.id,
        name: a.name,
        matched_on: on,
        district: a.district,
        identity_state: a.state,
        records: Object.values(a.merged).reduce((x, y) => x + y, 0),
      }));
    return { query: q, took_ms: 1, results };
  },

  account(id, daysAhead = 0) {
    const a = ACCOUNTS.find((x) => x.id === id);
    if (!a) throw new MockNotFound('No such account');
    const people = new Set(PEOPLE.filter((p) => erased.has(p.person_key)).map((p) => p.person_key));
    return {
      account_id: a.id,
      legal_name: a.name,
      identity: { state: a.state, confidence: a.confidence, merged: a.merged },
      stage: a.stage,
      lifetime_value_inr: a.value,
      last_order_days: a.lastOrder === null ? null : a.lastOrder + daysAhead,
      pitch: a.pitch,
      claims: a.claims.filter((cl) => !people.has(cl.person)).map((cl) => scoreClaim(cl, daysAhead)),
    };
  },

  territory({ pin, district, build } = {}) {
    const wanted = (district || '').trim().toLowerCase();
    const wantedPin = pin ? cleanPin(pin) : null;
    const pinDistrict = ACCOUNTS.find((a) => a.pin === wantedPin)?.district || null;
    const accounts = ACCOUNTS.filter((a) => (wantedPin ? a.pin === wantedPin : wanted && a.district.toLowerCase() === wanted))
      .filter((a) => !build || a.pitch.build === build)
      .map((a) => ({
        account_id: a.id,
        name: a.name,
        score: territoryScore(a),
        lifetime_value_inr: a.value,
        last_order_days: a.lastOrder,
        stage: a.stage,
        top_gap: a.pitch.items[0] || null,
      }))
      .sort((x, y) => y.score - x.score);
    const found = ACCOUNTS.find((a) => a.district.toLowerCase() === wanted)?.district;
    return { filter: { pin: wantedPin, district: pinDistrict || found || district || null, build: build || null }, accounts };
  },

  metrics: () => metricsNow(),

  review: () => REVIEW.filter((p) => !labelled.has(`${p.a.record_id}|${p.b.record_id}`)),

  labelPair(a, b, label) {
    labelled.set(`${a}|${b}`, label);
    return metricsNow();
  },

  leads: () => LEADS,

  findPerson(q) {
    const raw = q.trim().toLowerCase();
    const digits = raw.replace(/\D/g, '');
    if (raw.length < 3) return [];
    return PEOPLE.filter((p) => !erased.has(p.person_key))
      .filter((p) => p.name.toLowerCase().includes(raw) || p.email.includes(raw) || (digits.length >= 6 && p.phone.includes(digits)))
      .map((p) => ({ person_key: p.person_key, name: p.name, records: p.records }));
  },

  erasePerson(key) {
    const person = PEOPLE.find((p) => p.person_key === key);
    if (!person || erased.has(key)) throw new MockNotFound('No such person');
    erased.add(key);
    receipts += 1;
    return {
      receipt_id: `DPDP-${String(receipts).padStart(6, '0')}`,
      time: new Date().toISOString(),
      person_key: key,
      records_changed: person.records.length,
      fields_erased: [...new Set(person.records.flatMap((r) => r.fields))],
      kept: 'Business identifiers (GSTIN, PAN, company name) are not personal data',
    };
  },
};

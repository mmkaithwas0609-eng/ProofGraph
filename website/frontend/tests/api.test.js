import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TIMEOUTS,
  USE_MOCKS,
  api,
  askWithDemoOnApiFailureWithTimeout,
  setUseMocks,
  shape,
  usingMocks,
} from '../src/api.js';
import { mockApi, normaliseName, resetMocks, scoreClaim } from '../src/mocks/mockApi.js';
import { ago, inr, isPin, mergeGates, pct, typeName } from '../src/format.js';
import { addRecent, getRecents } from '../src/recents.js';
import { CONTRACT } from './fixtures.js';

const reply = (body, status = 200) => Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

beforeEach(() => {
  window.localStorage.clear();
  resetMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('contract shapes', () => {
  it.each(Object.keys(CONTRACT))('keeps every section 6 field of %s', (name) => {
    const out = shape[name](CONTRACT[name]);
    // null "timing" and "build" become empty strings; everything else must survive unchanged.
    const expected = JSON.parse(JSON.stringify(CONTRACT[name]), (k, v) => (v === null && (k === 'timing' || k === 'build') ? '' : v));
    expect(out).toMatchObject(expected);
  });

  it.each(Object.keys(shape))('%s rejects a wrong response with badShape', (name) => {
    for (const bad of [null, 'oops', 42, {}]) {
      expect(() => shape[name](bad)).toThrow(expect.objectContaining({ kind: 'badShape' }));
    }
  });

  it('survives missing and mistyped fields', () => {
    const account = shape.account({ account_id: 'A', claims: [null, { sources: 'x' }], pitch: null, identity: 5 });
    expect(account.claims).toHaveLength(2);
    expect(account.claims[1]).toMatchObject({ state: 'Unknown', confidence: null, sources: [] });
    expect(account.pitch.items).toEqual([]);
    expect(shape.search({ results: [null, {}, { account_id: 'A' }] }).results).toHaveLength(1);
    expect(shape.review([{ a: {}, b: {} }, null])).toEqual([]);
    expect(shape.metrics({ proofgraph: {}, naive: {}, errors: null }).errors).toEqual([]);
  });

  it('treats an empty account as not found', () => {
    expect(() => shape.account({ account_id: '', claims: [] })).toThrow(expect.objectContaining({ kind: 'notFound' }));
  });
});

describe('USE_MOCKS switch', () => {
  it('defaults to the code value and the console override wins', () => {
    expect(usingMocks()).toBe(USE_MOCKS);
    setUseMocks(false);
    expect(usingMocks()).toBe(false);
    setUseMocks(null);
    expect(usingMocks()).toBe(USE_MOCKS);
  });

  it('does not touch the network in demo mode', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    setUseMocks(true);
    expect((await api.search('acme')).source).toBe('demo');
    await api.erasePerson('P_031');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('live mode', () => {
  beforeEach(() => setUseMocks(false));

  it('lets Ask complete after the general read timeout instead of showing the saved demo', async () => {
    vi.useFakeTimers();
    const response = {
      question: 'Who bought a flight controller?',
      mode: 'keyword_only',
      vector_model: 'nomic-embed-text',
      keyword_hits: [],
      vector_hits: [],
      fused_top8: [],
      answer_sentences: [],
      final_answer: "I can't answer this from the records.",
      groundedness: 0,
      faithfulness: 0,
      assurance: 0,
      seconds: 2,
      llm: 'qwen2.5:3b',
      llm_status: 'offline',
      fallback_used: 'keyword_only',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve(new Response(JSON.stringify(response))), TIMEOUTS.read + 500);
          }),
      ),
    );
    const pending = askWithDemoOnApiFailureWithTimeout({
      question: response.question,
      vectorModel: response.vector_model,
      demoResponse: { ...response, mode: 'demo_data', llm_status: 'demo' },
    });
    await vi.advanceTimersByTimeAsync(TIMEOUTS.read + 500);
    await expect(pending).resolves.toMatchObject({ source: 'live', data: { mode: 'keyword_only' } });
  });

  it('sends the section 6 paths, queries and bodies', async () => {
    const fetch = vi.fn((url) => {
      const path = new URL(url, 'http://localhost').pathname;
      const name = path.includes('account')
        ? 'account'
        : path.includes('label')
          ? 'metrics'
          : path.includes('person')
            ? 'people'
            : path.split('/')[2];
      return reply(name === 'privacy' ? CONTRACT.receipt : CONTRACT[name] || {});
    });
    vi.stubGlobal('fetch', fetch);
    await api.search('A & B');
    await api.account('A_017', 30);
    await api.account('A_017');
    await api.territory({ pin: '560058', build: 'Drone build' });
    await api.findPerson('rahul');
    await api.labelPair('R_1', 'R_2', 'same');
    await api.erasePerson('P_031');
    await api.regenerate({ seed: 7, companies: 60, noise: 0.3 });
    expect(fetch.mock.calls.every(([url]) => url.startsWith('/api/'))).toBe(true);
    const urls = fetch.mock.calls.map(([url]) => {
      const parsed = new URL(url, 'http://localhost');
      return `${parsed.pathname}${parsed.search}`;
    });
    expect(urls).toEqual([
      '/api/search?q=A+%26+B',
      '/api/account/A_017?days_ahead=30',
      '/api/account/A_017',
      '/api/territory?pin=560058&build=Drone+build',
      '/api/privacy/person?q=rahul',
      '/api/review/label',
      '/api/privacy/erase',
      '/api/dataset/regenerate',
    ]);
    expect(JSON.parse(fetch.mock.calls[5][1].body)).toEqual({ a_id: 'R_1', b_id: 'R_2', label: 'same' });
    expect(JSON.parse(fetch.mock.calls[6][1].body)).toEqual({ person_key: 'P_031' });
  });

  it.each([
    ['network down', () => Promise.reject(new TypeError('fail'))],
    ['server error', () => reply({}, 500)],
    ['not JSON', () => reply('<html>')],
    ['wrong shape', () => reply({ nope: 1 })],
  ])('falls back to demo data on %s', async (_, impl) => {
    vi.stubGlobal('fetch', vi.fn(impl));
    const out = await api.search('acme');
    expect(out.source).toBe('fallback');
    expect(out.reason).toBeTruthy();
    expect(out.data.results.length).toBeGreaterThan(0);
  });

  it('gives up on a hanging backend after the read timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn((url, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(new DOMException('', 'AbortError'))))),
    );
    const pending = api.leads();
    await vi.advanceTimersByTimeAsync(TIMEOUTS.read + 1);
    expect(await pending).toMatchObject({ source: 'fallback', reason: 'The backend took too long to answer.' });
  });

  it('never fakes a write when the backend is down', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('fail'))),
    );
    await expect(api.erasePerson('P_031')).rejects.toMatchObject({ kind: 'offline' });
    await expect(api.labelPair('a', 'b', 'same')).rejects.toMatchObject({ kind: 'offline' });
    await expect(api.regenerate({ seed: 1, companies: 10, noise: 0 })).rejects.toMatchObject({ kind: 'offline' });
    expect(mockApi.findPerson('rahul')).toHaveLength(1);
  });

  it('does not replace a 404 or 422 with demo data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => reply({}, 404)),
    );
    await expect(api.account('A_017')).rejects.toMatchObject({ kind: 'notFound' });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => reply({}, 422)),
    );
    await expect(api.search('x')).rejects.toMatchObject({ kind: 'rejected' });
  });

  it('reports the real error when demo data has no such account', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('fail'))),
    );
    await expect(api.account('A_999')).rejects.toMatchObject({ kind: 'offline' });
  });

  it('passes a cancelled request through without a fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url, { signal }) => (signal.aborted ? Promise.reject(new DOMException('', 'AbortError')) : reply(CONTRACT.leads))),
    );
    const controller = new AbortController();
    controller.abort();
    await expect(api.leads({ signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('demo backend', () => {
  it.each([
    ['acme', 'name'],
    ['Acmee Robotics', 'name'],
    ['M/s. ACME ROBOTICS PVT LTD', 'name'],
    ['29AAACA', 'gstin'],
    ['98450 12345', 'phone'],
    ['acmerobotics.in', 'email_domain'],
    ['560058', 'pin'],
  ])('finds Acme by %s (%s)', (q, on) => {
    expect(mockApi.search(q).results[0]).toMatchObject({ account_id: 'A_017', matched_on: on });
  });

  it('returns nothing, without error, for junk', () => {
    for (const q of ['', ' ', 'zzzz', '<script>alert(1)</script>', '%%%', '000000', '🙂🙂', 'x'.repeat(500)]) {
      expect(mockApi.search(q).results).toEqual([]);
    }
  });

  it('normalises Indian company names', () => {
    expect(normaliseName('M/s Shree Ganesh & Sons Pvt. Ltd.')).toBe('sri ganesh and sons');
  });

  it('applies the confidence formula and counts mirrored tenders once', () => {
    const one = scoreClaim({ fact: 'f', value: 'v', sources: [['R1', 'order', 180]] });
    expect(one.confidence).toBe(0.48); // 0.95 x 0.5 = 0.475
    expect(one.state).toBe('Unknown');
    const mirrored = scoreClaim({
      fact: 'f',
      value: 'v',
      sources: [
        ['R1', 'tender', 0, 'T'],
        ['R2', 'tender', 0, 'T'],
      ],
    });
    expect(mirrored).toMatchObject({ confidence: 0.75, origins: 1, state: 'Probable' });
    expect(scoreClaim({ fact: 'f', value: 'v', sources: [['R1', 'session', 15]] }).state).toBe('Stale');
  });

  it('ages claims with days_ahead', () => {
    const now = mockApi.account('A_017', 0).claims[0];
    const later = mockApi.account('A_017', 365).claims[0];
    expect(now.confidence).toBe(0.97);
    expect(later.confidence).toBeLessThan(now.confidence);
  });

  it('ranks territory by value x recency and filters by build', () => {
    const all = mockApi.territory({ district: 'bengaluru urban' }).accounts;
    expect(all.map((a) => a.score)).toEqual([...all.map((a) => a.score)].sort((a, b) => b - a));
    expect(mockApi.territory({ district: 'Bengaluru Urban', build: 'AMR build' }).accounts.map((a) => a.account_id)).toEqual(['A_018']);
    expect(mockApi.territory({ pin: '999999' }).accounts).toEqual([]);
  });

  it('a "same" label raises the match rate and clears the pair', () => {
    const before = mockApi.metrics().proofgraph.match_rate;
    const after = mockApi.labelPair('R_0201', 'R_0188', 'same').proofgraph.match_rate;
    expect(after).toBeGreaterThan(before);
    expect(mockApi.review()).toHaveLength(1);
  });

  it('erasing a person changes the brief and cannot be repeated', () => {
    expect(mockApi.account('A_017').claims.some((c) => c.pii)).toBe(true);
    expect(mockApi.erasePerson('P_031').receipt_id).toBe('DPDP-000412');
    expect(mockApi.account('A_017').claims.some((c) => c.pii)).toBe(false);
    expect(mockApi.findPerson('rahul')).toEqual([]);
    expect(mockApi.search('9845012345').results).toEqual([]);
    expect(() => mockApi.erasePerson('P_031')).toThrow();
  });
});

describe('helpers', () => {
  it('formats rates without rounding to a false 0% or 100%', () => {
    expect([pct(0.957), pct(0.0004), pct(0.9999), pct(1), pct(0), pct(null)]).toEqual(['95.7%', '<0.1%', '>99.9%', '100.0%', '0.0%', '—']);
  });
  it('formats rupees, ages, types and PINs', () => {
    expect(inr(184000)).toBe('₹1,84,000');
    expect(inr(null)).toBe('—');
    expect([ago(0), ago(1), ago(21), ago(null)]).toEqual(['today', '1 day ago', '21 days ago', 'date unknown']);
    expect([typeName('order', 2), typeName('mystery'), typeName('')]).toEqual(['orders', 'mystery', 'record']);
    expect(['560058', '560 058', '056058', '56005', '9845012345'].map(isPin)).toEqual([true, true, false, false, false]);
  });
  it('applies both merge tests', () => {
    expect(mergeGates(0.9, 2)).toEqual({ probabilityOk: true, pointsOk: true });
    expect(mergeGates(0.89, 1.5)).toEqual({ probabilityOk: false, pointsOk: false });
  });
  it('keeps four recent accounts and survives bad storage', () => {
    for (const n of [1, 2, 3, 4, 5, 3]) addRecent(`A${n}`, `Co ${n}`);
    expect(getRecents().map((r) => r.id)).toEqual(['A3', 'A5', 'A4', 'A2']);
    window.localStorage.setItem('proofgraph.recent', '{bad');
    expect(getRecents()).toEqual([]);
  });
});

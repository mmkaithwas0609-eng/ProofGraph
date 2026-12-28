import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/IntegratedApp.jsx';
import { api, setUseMocks } from '../src/api.js';
import { getSession, setSession } from '../src/lib/session.js';
import { combine, decide, logistic } from '../src/lib/scoring.js';
import { layout, layoutNetwork, Orbit } from '../src/lib/orbit.js';
import { script } from '../src/components/VoiceBrief.jsx';
import SAVED from '../src/mocks/explain.json';

let location;
function Spy() {
  location = useLocation();
  return null;
}
const open = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Spy />
    </MemoryRouter>,
  );
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const heading = (name) => screen.findByRole('heading', { level: 1, name }, { timeout: 5000 });
const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  window.localStorage.clear();
  window.scrollTo = () => {};
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.HTMLCanvasElement.prototype.getContext = () => null; // jsdom cannot paint
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setUseMocks(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the page and the backend use the same formulas', () => {
  const pairs = Object.entries(SAVED).filter(([key]) => key.startsWith('pair:'));
  const facts = Object.entries(SAVED).filter(([key]) => key.startsWith('fact:'));

  it.each(pairs)('%s: the clues add up to the backend’s z and p', (_, d) => {
    const z = d.bias + d.clues.filter((c) => c.present).reduce((n, c) => n + c.hand_weight, 0);
    expect(z).toBeCloseTo(d.z, 6);
    expect(logistic(z)).toBeCloseTo(d.p, 5);
    if (['merge', 'review', 'separate', 'blocked'].includes(d.decision)) expect(decide(d.p, d.points, d.blocked)).toBe(d.decision);
  });

  it.each(facts)('%s: the sources combine to the backend’s confidence', (_, d) => {
    const out = combine(d.sources, d.signal_only);
    expect(out.confidence).toBeCloseTo(d.confidence, 5);
    expect(out.state).toBe(d.state);
    expect([...out.counted].sort()).toEqual(
      d.sources
        .filter((s) => s.counted)
        .map((s) => s.record_id)
        .sort(),
    );
  });
});

describe('scoring lab', () => {
  it('shows the worked example and answers a what-if', async () => {
    open('/how/scoring');
    expect(await screen.findByText('Merge', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('img', { name: /z is 5.00, so p is 0.993/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Same phone/ }));
    expect(screen.getByText(/What-if: this is no longer the real pair/)).toBeTruthy();
    expect(screen.getByText('Keep apart')).toBeTruthy();
    click('Back to the real clues');
    click('Learned');
    expect(screen.getByText(/companies it never saw/)).toBeTruthy();
    click('Show the formula');
    expect(screen.getByRole('button', { name: 'Hide the formula' }).getAttribute('aria-expanded')).toBe('true');
  });
});

describe('confidence lab', () => {
  it('lowers the confidence as time passes, and can go back', async () => {
    const { container } = open('/how/confidence');
    const ahead = await screen.findByRole('slider', { name: /Look ahead/ }, { timeout: 5000 });
    const before = container.querySelector('.gauge-num').textContent;
    fireEvent.change(ahead, { target: { value: '730' } });
    expect(container.querySelector('.gauge-num').textContent).not.toBe(before);
    click('Back to the real ages');
    expect(container.querySelector('.gauge-num').textContent).toBe(before);
  });
});

describe('pipeline, graph and segments', () => {
  it('walks through the five steps', async () => {
    open('/how/pipeline');
    fireEvent.click(await screen.findByRole('button', { name: /^Match/ }, { timeout: 5000 }));
    expect(screen.getByText(/strong enough to join on their own/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /^Show/ })[0]);
    expect(screen.getByRole('link', { name: 'Open the brief' })).toBeTruthy();
  });

  it('explains a link when it is picked, and hides node kinds', async () => {
    open('/how/graph');
    const list = await screen.findByRole('list', { name: 'Links between records' }, { timeout: 5000 });
    expect(within(list).getAllByRole('button')).toHaveLength(SAVED.graph.counts.joins);
    fireEvent.click(within(list).getAllByRole('button')[0]);
    expect(screen.getByRole('link', { name: 'Open in the Scoring Lab' })).toBeTruthy();
    const nodes = () => Number(/(\d+) nodes/.exec(screen.getByRole('img', { name: /in 3D/ }).getAttribute('aria-label'))[1]);
    const before = nodes();
    click('PIN codes');
    expect(nodes()).toBe(before - SAVED.graph.nodes.filter((n) => n.kind === 'pin').length);
    click('Whole network');
    expect(await screen.findByRole('img', { name: /All 118 accounts and 600 records/ })).toBeTruthy();
    expect(location.search).toBe('?view=all');
  });

  it('switches the grouping of segments', async () => {
    open('/how/segments');
    fireEvent.click(await screen.findByRole('button', { name: 'Bars' }, { timeout: 5000 }));
    expect(await screen.findByRole('button', { name: /Nagpur/ }, { timeout: 5000 })).toBeTruthy();
    click('Build type');
    expect(await screen.findByRole('button', { name: /Factory automation/ })).toBeTruthy();
    click('Source');
    expect(await screen.findByText(/channels overlap/)).toBeTruthy();
  });

  it('places every node, records nearer the middle than their details', () => {
    const at = layout(SAVED.graph.nodes, SAVED.graph.edges);
    const far = (n) => Math.hypot(...at.get(n.id));
    SAVED.graph.nodes.forEach((n) => expect(Number.isFinite(far(n))).toBe(true));
    expect(far(SAVED.graph.nodes[0])).toBeLessThan(15);
    const records = SAVED.graph.nodes.filter((n) => n.kind === 'record' && !n.signal).map(far);
    const pins = SAVED.graph.nodes.filter((n) => n.kind === 'pin').map(far);
    expect(Math.max(...records)).toBeLessThan(Math.min(...pins));
    expect(layoutNetwork(SAVED.network.accounts).places).toHaveLength(118);
  });

  it('turns a picked node to the front', () => {
    const camera = new Orbit();
    const point = [-150, 40, -120];
    camera.face(point, 0);
    for (let i = 0; i < 300; i += 1) camera.step(0.03);
    expect(camera.see(...point)[3]).toBeGreaterThan(180);
  });
});

describe('motion switch', () => {
  it('pauses all motion and remembers it', async () => {
    open('/roadmap');
    click('Pause motion');
    expect(document.documentElement.dataset.motion).toBe('off');
    expect(window.localStorage.getItem('proofgraph.motion')).toBe('off');
    click('Play motion');
    expect(document.documentElement.dataset.motion).toBe('on');
  });
});

describe('alerts', () => {
  it('lists the open alerts, but cannot decide without the backend', async () => {
    open('/how/alerts');
    const list = await screen.findByRole('list', { name: 'Open alerts' });
    await waitFor(() => expect(within(list).getAllByRole('button', { name: 'Split' })).toHaveLength(3), { timeout: 5000 });
    expect(
      within(list)
        .getAllByRole('button')
        .every((b) => b.disabled),
    ).toBe(true);
  });

  it('splits an alert, says what changed, and pops up a new one elsewhere', async () => {
    setUseMocks(false);
    let alerts = SAVED.alerts.alerts;
    let stream;
    vi.stubGlobal(
      'EventSource',
      class {
        constructor() {
          this.on = {};
          stream = this;
        }
        addEventListener(name, run) {
          this.on[name] = run;
        }
        close() {}
      },
    );
    const fetch = vi.fn((url, init) => {
      const path = new URL(url, 'http://localhost').pathname;
      if (init?.method === 'POST') {
        alerts = alerts.slice(1);
        return json({ action: 'split', account_ids: ['A_1', 'A_2'], false_merge_rate_before: 0.0075, false_merge_rate_after: 0.006 });
      }
      if (path === '/api/v1/alerts') return json({ alerts, history: [] });
      return json({ db: true, records: 600, accounts: 118, dataset_seed: 10 });
    });
    vi.stubGlobal('fetch', fetch);
    open('/how/alerts');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Split' }, { timeout: 5000 }))[0]);
    expect(await screen.findByText(/0.75% → 0.60%/)).toBeTruthy();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Split' })).toHaveLength(2));
    cleanup();

    open('/roadmap');
    await waitFor(() => expect(stream.on.snapshot).toBeTruthy());
    act(() => stream.on.snapshot({ data: JSON.stringify(alerts) }));
    expect(screen.queryByRole('link', { name: 'Decide' })).toBeNull();
    act(() => stream.on.snapshot({ data: JSON.stringify([...alerts, { ...alerts[0], id: 'AL-NEW' }]) }));
    expect(await screen.findByRole('link', { name: 'Decide' })).toBeTruthy();
  });
});

describe('live upload', () => {
  const live = (reply) => {
    setUseMocks(false);
    vi.stubGlobal(
      'fetch',
      vi.fn((url, init) => {
        const path = new URL(url, 'http://localhost').pathname;
        if (init?.method === 'POST') return reply(init);
        if (path === '/api/v1/upload/samples') return json(SAVED.samples);
        if (path === '/api/v1/alerts') return json({ alerts: [], history: [] });
        return json({ db: true, records: 600, accounts: 118, dataset_seed: 10 });
      }),
    );
  };
  const drop = async (name) => {
    const input = await waitFor(() => {
      const box = document.querySelector('input[type="file"]');
      expect(box).toBeTruthy();
      return box;
    });
    fireEvent.change(input, { target: { files: [new File(['a,b\n1,2'], name)] } });
  };

  it('shows the before and after counts and each row', async () => {
    live((init) => {
      expect(init.body).toBeInstanceOf(FormData);
      return json({
        file_name: 'mine.csv',
        rows_in: 1,
        rows_added: 1,
        rows_skipped: 0,
        rows_matched: 1,
        accounts_created: 0,
        rows_hidden: 0,
        skipped: [],
        alerts_raised: [],
        before: { records: 600, accounts: 118, alerts: 3 },
        after: { records: 601, accounts: 118, alerts: 3 },
        rows: [{ record_id: 'IMP1', name: 'M/s Acme', clean_name: 'acme', outcome: 'matched', account_id: 'A_1', account_name: 'Acme' }],
      });
    });
    open('/how/upload');
    await drop('mine.csv');
    expect(await screen.findByText('What mine.csv changed', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Acme' })).toBeTruthy();
  });

  it('explains a refused file in plain words', async () => {
    live(() => json({ detail: 'Map a column to company_name.' }, 422));
    open('/how/upload');
    await drop('photo.png');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Use a CSV, Excel/);
    await drop('odd.csv');
    expect(await screen.findByText(/needs a column with the company name/, {}, { timeout: 5000 })).toBeTruthy();
  });
});

describe('sign-in', () => {
  it('checks the form before sending anything', async () => {
    setUseMocks(false);
    const fetch = vi.fn(() => json({}));
    vi.stubGlobal('fetch', fetch);
    open('/signin?new=1');
    await heading('Create your account');
    click('Create account');
    expect(screen.getByText('Enter your name.')).toBeTruthy();
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it('signs in, sends the token with writes, and never leaves the site', async () => {
    setUseMocks(false);
    const fetch = vi.fn((url) =>
      url.includes('/auth/signin') ? json({ token: 'T0K', user: { name: 'Asha Rep', email: 'a@b.in' } }) : json({}),
    );
    vi.stubGlobal('fetch', fetch);
    open('/signin?next=//evil.example');
    await heading('Sign in');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.in' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long enough' } });
    fireEvent.submit(screen.getByLabelText('Password').closest('form'));
    await waitFor(() => expect(location.pathname).toBe('/dashboard'));
    expect(getSession().user.name).toBe('Asha Rep');
    await api.resolveAlert('AL-1', 'keep');
    expect(fetch.mock.calls.at(-1)[1].headers.Authorization).toBe('Bearer T0K');
    act(() => setSession(null));
  });

  it('turns a 401 into a clear message', async () => {
    setUseMocks(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => json({ detail: 'Sign in to do this.' }, 401)),
    );
    await expect(api.resolveAlert('AL-1', 'keep')).rejects.toMatchObject({ kind: 'signIn', message: 'Sign in to do this.' });
  });
});

describe('landing, dashboard and simulator', () => {
  it('lets a visitor try the merge rule', async () => {
    open('/');
    await heading('Every customer fact, with its proof.');
    expect(screen.getByRole('status').textContent).toMatch(/Not sure/);
    fireEvent.click(screen.getByRole('button', { name: /Almost the same name/ }));
    expect(screen.getByRole('status').textContent).toMatch(/Merge. One customer/);
    fireEvent.click(screen.getByRole('button', { name: /Different PAN/ }));
    expect(screen.getByRole('status').textContent).toMatch(/Blocked/);
  });

  it('sends old search links and the phone app to Search', async () => {
    open('/?q=utkarsh');
    await waitFor(() => expect(location.pathname + location.search).toBe('/search?q=utkarsh'));
    cleanup();
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
    open('/');
    await waitFor(() => expect(location.pathname).toBe('/search'));
  });

  it('shows what needs a decision', async () => {
    open('/dashboard');
    await heading('Dashboard');
    expect(await screen.findByRole('link', { name: /Meridian Robotics/ }, { timeout: 5000 })).toBeTruthy();
  });

  it('opens a cluster and its proof', async () => {
    open('/simulator');
    const clusters = await screen.findAllByRole('button', { name: /records$/ }, { timeout: 5000 });
    fireEvent.click(clusters[1]);
    expect(clusters[1].getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getAllByRole('button', { name: /^GSTIN/ })[0]);
    expect(screen.getAllByText(/days old:/).length).toBeGreaterThan(0);
  });
});

describe('when the backend is down', () => {
  it('shows the saved page and says so, but never another company’s page', async () => {
    setUseMocks(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('down'))),
    );
    open('/how/scoring');
    expect(await screen.findByText('Showing saved demo data.', {}, { timeout: 5000 })).toBeTruthy();
    cleanup();
    open('/how/graph?account=A_999');
    expect(await screen.findByText('Could not load the graph', {}, { timeout: 5000 })).toBeTruthy();
  });
});

describe('voice brief', () => {
  it('says the pitch in English and Hindi', () => {
    const brief = {
      legal_name: 'Acme',
      stage: 'Repeat due',
      last_order_days: 12,
      pitch: { items: ['ESCs', 'Frame'], reason: 'Bought motors.' },
    };
    expect(script(brief, 'en-IN')).toBe('Acme. Stage: Repeat due. Last order 12 days ago. Pitch ESCs and Frame. Bought motors.');
    expect(script(brief, 'hi-IN')).toContain('ESCs और Frame');
  });
});

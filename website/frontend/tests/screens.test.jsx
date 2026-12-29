import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App.jsx';
import { setUseMocks } from '../src/api.js';
import { resetMocks } from '../src/mocks/mockApi.js';
import { groupClaims } from '../src/pages/Brief.jsx';
import { summarise } from '../src/pages/Accuracy.jsx';
import StateBadge from '../src/components/StateBadge.jsx';
import Converge from '../src/components/Converge.jsx';
import ConfidenceBar from '../src/components/ConfidenceBar.jsx';
import PitchCard from '../src/components/PitchCard.jsx';
import MetricTile from '../src/components/MetricTile.jsx';
import { ErrorBoundary } from '../src/components/States.jsx';
import { CONTRACT } from './fixtures.js';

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
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const BOX = /Company name, GSTIN/;

beforeEach(() => {
  window.HTMLCanvasElement.prototype.getContext = () => null; // jsdom cannot paint
  window.localStorage.clear();
  resetMocks();
  window.scrollTo = () => {};
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('search', () => {
  it('shows results for a name and opens the brief', async () => {
    open('/search');
    type(BOX, 'utkarsh');
    fireEvent.click(await screen.findByRole('link', { name: /Utkarsh Additive Private Limited/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Utkarsh Additive Private Limited' })).toBeTruthy();
  });

  it('sends a 6-digit PIN to Territory on submit, not while typing', async () => {
    open('/search');
    type(BOX, '560 058');
    await act(() => new Promise((r) => setTimeout(r, 350)));
    expect(location.pathname).toBe('/search');
    expect(location.search).toBe('');
    click('Search');
    expect(location.pathname + location.search).toBe('/territory?pin=560058');
    expect(await screen.findByText(/Call the top one first/)).toBeTruthy();
  });

  it('offers real names when nothing matches', async () => {
    open('/search?q=Tata%20Motors');
    expect(await screen.findByText('No account matches')).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'Garuda UAV Systems LLP' })).toBeTruthy();
    expect(screen.getByText(/GSTIN such as/)).toBeTruthy();
  });
});

describe('brief', () => {
  it('opens sources on tap and hides personal data until then', async () => {
    open('/account/A_017');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('Rahul Sharma')).toBeNull();
    const row = screen.getByRole('button', { name: /Contact person/ });
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Rahul Sharma')).toBeTruthy();
    expect(screen.getByText('9 records joined into this profile')).toBeTruthy();
  });

  it('never prints a value for an Unknown fact', async () => {
    open('/account/A_052');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('₹1.5 Cr')).toBeNull();
    expect(screen.getByRole('button', { name: /Annual turnover.*Unknown/ })).toBeTruthy();
  });

  it('recalculates confidence for a later date', async () => {
    open('/account/A_017');
    await screen.findByRole('heading', { level: 1 });
    const gstin = () => screen.getByRole('button', { name: /^GSTIN/ }).textContent;
    const before = gstin();
    click('+1 year');
    await waitFor(() => expect(gstin()).not.toBe(before));
  });

  it('handles a bad ID and an empty route', async () => {
    open('/account/NOPE');
    expect(await screen.findByText('No account matches')).toBeTruthy();
    cleanup();
    open('/account');
    expect(screen.getByText('No account open')).toBeTruthy();
  });

  it('groups claims by what they are about', () => {
    const groups = groupClaims([
      { fact: 'GSTIN' },
      { fact: 'Contact person', pii: true },
      { fact: 'Bought' },
      { fact: 'Open tender' },
      { fact: 'Something' },
    ]);
    expect(groups.map(([t]) => t)).toEqual(['Identity', 'Purchases', 'Interest and signals', 'Contacts', 'Other facts']);
  });
});

describe('territory', () => {
  it('validates input, filters by build and recovers from an empty filter', async () => {
    open('/territory');
    expect(screen.getByText('Pick an area')).toBeTruthy();
    click('Show accounts');
    expect(screen.getByRole('alert').textContent).toMatch(/Enter a PIN/);
    type('PIN code or district', '5600');
    click('Show accounts');
    expect(screen.getByRole('alert').textContent).toMatch(/6 digits/);
    type('PIN code or district', 'Pune');
    click('Show accounts');
    expect(await screen.findByText(/2 accounts in Pune/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Build'), { target: { value: '3D-printer farm' } });
    expect(await screen.findByText('No account matches')).toBeTruthy();
    click('Show all builds');
    expect(await screen.findByText(/2 accounts in Pune/)).toBeTruthy();
  });
});

describe('accuracy, review, privacy, leads, roadmap', () => {
  it('labels demo accuracy numbers as examples', async () => {
    open('/accuracy');
    expect(await screen.findByText('Example numbers, not measured results.')).toBeTruthy();
    expect(screen.getByText('✓ Meets target ≥ 95%')).toBeTruthy();
    expect(screen.getByText(/Held back because/)).toBeTruthy();
    expect(screen.getByText(/cannot be regenerated/)).toBeTruthy();
  });

  it('states plainly when naive matching finds more', () => {
    expect(summarise(CONTRACT.metrics)).toBe(
      'Naive matching finds 0.5 points more of the true matches. Of the pairs each one merges, naive gets 26.1% wrong and ProofGraph 0.4%.',
    );
    expect(summarise({ proofgraph: { match_rate: null }, naive: {} })).toBe('');
  });

  it('shows a missed target as missed', () => {
    render(<MetricTile title="Match rate" value={0.9} baseline={0.8} target={0.95} better="higher" />);
    expect(screen.getByText('✕ Misses target ≥ 95%')).toBeTruthy();
  });

  it('saves a review answer and shows the new match rate', async () => {
    open('/review');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Yes, same company' }))[0]);
    expect(await screen.findByText('Match rate 95.7% → 95.9%')).toBeTruthy();
    expect(screen.getAllByText('Same company?')).toHaveLength(1);
    click('No, different');
    expect(await screen.findByText('Nothing to review')).toBeTruthy();
  });

  it('asks before erasing, then shows the receipt', async () => {
    open('/privacy');
    type('Person’s name, email or phone', 'ra');
    click('Find');
    expect(screen.getByRole('alert').textContent).toMatch(/3 characters/);
    type('Person’s name, email or phone', 'rahul');
    click('Find');
    fireEvent.click(await screen.findByRole('button', { name: 'Erase personal data' }));
    click('Cancel');
    click('Erase personal data');
    click('Yes, erase');
    expect(await screen.findByText('DPDP-000412')).toBeTruthy();
    expect(screen.getByText(/No stored data was changed/)).toBeTruthy();
  });

  it('lists leads and labels the roadmap', async () => {
    open('/leads');
    expect(await screen.findByRole('link', { name: /Garuda/ })).toBeTruthy();
    cleanup();
    open('/roadmap');
    expect(screen.getAllByText('Coming in the finale build')).toHaveLength(5);
    expect(screen.queryAllByRole('button', { name: /offline|voice/i })).toHaveLength(0);
  });

  it('opens the More menu and handles an unknown address', async () => {
    open('/nowhere');
    expect(screen.getByText('Page not found')).toBeTruthy();
    click('More');
    expect(screen.getByRole('navigation', { name: 'More screens' })).toBeTruthy();
  });
});

describe('backend down', () => {
  beforeEach(() => {
    setUseMocks(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('down'))),
    );
  });

  it('keeps reading from saved data and says so', async () => {
    open('/account/A_017');
    expect(await screen.findByText('Showing saved demo data.')).toBeTruthy();
    expect(await screen.findByText('Backend not reachable')).toBeTruthy();
  });

  it('turns off review and erase buttons', async () => {
    open('/review');
    const yes = await screen.findAllByRole('button', { name: 'Yes, same company' });
    expect(yes.every((b) => b.disabled)).toBe(true);
    cleanup();
    open('/privacy');
    type('Person’s name, email or phone', 'rahul');
    click('Find');
    expect((await screen.findByRole('button', { name: 'Erase personal data' })).disabled).toBe(true);
  });

  it('shows an error with a retry when there is nothing saved', async () => {
    open('/account/A_999');
    expect(await screen.findByText('Could not load the brief')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('live writes', () => {
  beforeEach(() => setUseMocks(false));
  const server = (failing) =>
    vi.fn((url, init) => {
      const path = new URL(url, 'http://localhost').pathname;
      if (init.method === 'POST' && failing) return Promise.resolve(new Response('{}', { status: 500 }));
      const body =
        path === '/api/review'
          ? CONTRACT.review
          : path === '/api/privacy/person'
            ? CONTRACT.people
            : path === '/api/privacy/erase'
              ? CONTRACT.receipt
              : path === '/api/health'
                ? CONTRACT.health
                : CONTRACT.metrics;
      return Promise.resolve(new Response(JSON.stringify(body)));
    });

  it('says an answer was not saved when the backend refuses it', async () => {
    vi.stubGlobal('fetch', server(true));
    open('/review');
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, same company' }));
    expect(await screen.findByText(/Your answer was not saved/)).toBeTruthy();
  });

  it('says an erasure was not confirmed when it fails', async () => {
    vi.stubGlobal('fetch', server(true));
    open('/privacy');
    type('Person’s name, email or phone', 'rahul');
    click('Find');
    fireEvent.click(await screen.findByRole('button', { name: 'Erase personal data' }));
    click('Yes, erase');
    expect(await screen.findByText(/erasure was not confirmed/)).toBeTruthy();
  });

  it('regenerates the dataset and reloads the numbers', async () => {
    const fetch = server(false);
    vi.stubGlobal('fetch', fetch);
    open('/accuracy');
    fireEvent.click(await screen.findByRole('button', { name: 'Generate dataset' }));
    expect(await screen.findByText('New dataset loaded. Numbers updated.')).toBeTruthy();
    expect(fetch.mock.calls.filter(([u]) => u.endsWith('/api/metrics')).length).toBeGreaterThan(1);
  });
});

describe('components', () => {
  it('badge and meter cope with odd values', () => {
    render(
      <>
        <StateBadge state="constructor" />
        <ConfidenceBar value={7} />
        <ConfidenceBar value={null} />
      </>,
    );
    expect(screen.getByText('Unknown')).toBeTruthy();
    expect(screen.getAllByRole('meter').map((m) => m.getAttribute('aria-valuenow'))).toEqual(['100', '0']);
  });

  it('pitch copies, reports a blocked clipboard, and handles no pitch', async () => {
    const writeText = vi.fn().mockResolvedValueOnce().mockRejectedValueOnce(new Error('no'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<PitchCard pitch={{ items: ['LiDAR'], build: 'AMR build', reason: 'Why.', timing: '' }} />);
    click('Copy pitch');
    expect(await screen.findByText('Pitch copied')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith('Pitch LiDAR. Why.');
    click('Copy pitch');
    expect(await screen.findByText(/blocked/)).toBeTruthy();
    cleanup();
    render(<PitchCard pitch={{ items: [], build: '', reason: '', timing: '' }} />);
    expect(screen.getByText('No pitch yet')).toBeTruthy();
  });

  it('a crashing screen is contained', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Boom = () => {
      throw new Error('x');
    };
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByText('This screen hit a problem')).toBeTruthy();
  });
});

describe('motion', () => {
  const allowMotion = () => {
    window.matchMedia = () => ({ matches: false });
  };
  afterEach(() => {
    delete window.matchMedia;
  });

  it('joins the five records, and can pull them apart again', async () => {
    allowMotion();
    vi.useFakeTimers();
    const { container } = render(<Converge />);
    const figure = container.querySelector('figure');
    expect(figure.className).not.toContain('is-joined');
    await act(() => vi.advanceTimersByTimeAsync(2300));
    expect(figure.className).toContain('is-joined');
    click('Show the 5 records');
    expect(figure.className).not.toContain('is-joined');
    vi.useRealTimers();
  });

  it('counting numbers end on the exact value', async () => {
    allowMotion();
    render(<MetricTile title="Match rate" value={0.957} baseline={0.9} target={0.95} better="higher" />);
    expect(await screen.findByText('95.7%', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('a reviewed pair animates away and the saved result appears', async () => {
    allowMotion();
    open('/review');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Yes, same company' }))[0]);
    await waitFor(() => expect(screen.getAllByText('Same company?')).toHaveLength(1), { timeout: 3000 });
  });
});

describe('demo helpers', () => {
  it('"/" jumps to search from another screen, but types normally inside a field', () => {
    open('/leads');
    fireEvent.keyDown(document.body, { key: '/' });
    expect(location.pathname).toBe('/search');
    const box = screen.getByLabelText(BOX);
    box.blur();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(box);
    expect(fireEvent.keyDown(box, { key: '/' })).toBe(true);
  });

  it('sums up the territory list from what was returned', async () => {
    open('/territory?pin=560058');
    expect(await screen.findByText('₹4,25,000')).toBeTruthy();
    expect(screen.getByText('Ordered in last 40 days').nextSibling.textContent).toBe('1');
  });
});

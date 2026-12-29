import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { api, setUseMocks } from '../src/api.js';
import DataBanner from '../src/components/DataBanner.jsx';

const METRICS = {
  identity_records: 415,
  true_pairs: 672,
  proofgraph: { match_rate: 0.988, false_merge_rate: 0.007, tp: 664, fp: 5, fn: 8 },
  naive: { match_rate: 1, false_merge_rate: 0.57, tp: 672, fp: 895, fn: 0 },
  errors: [],
};
const reply = (used, status = 200, extra = {}) =>
  Promise.resolve(new Response(JSON.stringify(METRICS), { status, headers: { 'X-Dataset-Used': used, ...extra } }));

beforeEach(() => {
  window.localStorage.clear();
  setUseMocks(false);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  setUseMocks(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('which data is on screen', () => {
  it('says when the data is real', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => reply('real')),
    );
    expect((await api.metrics()).source).toBe('live');
    render(<DataBanner />);
    expect(screen.getByRole('status').textContent).toMatch(/Real public data/);
    expect(screen.getByRole('button', { name: 'Use test data' })).toBeTruthy();
  });

  it('sends the viewer’s choice to the backend', async () => {
    window.localStorage.setItem('proofgraph.dataset', 'synthetic');
    const fetch = vi.fn(() => reply('synthetic'));
    vi.stubGlobal('fetch', fetch);
    await api.metrics();
    expect(fetch.mock.calls[0][1].headers['X-Dataset']).toBe('synthetic');
  });

  it('says why when the backend had to fall back to synthetic data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => reply('synthetic', 200, { 'X-Dataset-Fallback': 'The real data could not be loaded (RealDataError).' })),
    );
    await api.metrics();
    render(<DataBanner />);
    expect(screen.getByRole('status').textContent).toMatch(/could not be loaded.*Showing synthetic test data instead/);
  });

  it('asks for synthetic data when a request on real data crashes', async () => {
    const fetch = vi.fn((_, { headers }) => (headers?.['X-Dataset'] === 'synthetic' ? reply('synthetic') : reply('real', 500)));
    vi.stubGlobal('fetch', fetch);
    const out = await api.metrics();
    expect(out.source).toBe('live');
    expect(out.data.identity_records).toBe(415);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('uses the copy saved in the page when no backend answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    expect((await api.metrics()).source).toBe('fallback');
    render(<DataBanner />);
    expect(screen.getByRole('status').textContent).toMatch(/Saved synthetic data/);
  });
});

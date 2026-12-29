import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAlertStream, resolveAlert } from '../src/notify/stream.js';

class FakeEventSource {
  static all = [];
  constructor(url) {
    this.url = url;
    this.handlers = {};
    this.closed = false;
    FakeEventSource.all.push(this);
  }
  addEventListener(name, fn) {
    this.handlers[name] = fn;
  }
  emit(name, data) {
    this.handlers[name]?.({ data: JSON.stringify(data) });
  }
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  FakeEventSource.all = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('alert stream', () => {
  it('passes alerts and resolutions on, and reports status', () => {
    const got = { alerts: [], resolved: [], status: [] };
    createAlertStream({
      baseUrl: 'http://10.0.0.5:8000',
      EventSourceImpl: FakeEventSource,
      onAlert: (a) => got.alerts.push(a.id),
      onResolved: (id) => got.resolved.push(id),
      onStatus: (s) => got.status.push(s),
    });
    const es = FakeEventSource.all[0];
    expect(es.url).toBe('http://10.0.0.5:8000/api/v1/alerts/stream');
    es.onopen();
    es.emit('alert', { id: 'AL-1', reason: 'x' });
    es.emit('resolved', { id: 'AL-1' });
    es.handlers.alert({ data: 'not json' });
    expect(got).toEqual({ alerts: ['AL-1'], resolved: ['AL-1'], status: ['connecting', 'live'] });
  });

  it('reconnects after Wi-Fi drops, waiting longer each time', () => {
    const status = [];
    const stream = createAlertStream({
      baseUrl: 'http://x',
      EventSourceImpl: FakeEventSource,
      onAlert() {},
      onResolved() {},
      onStatus: (s) => status.push(s),
    });
    FakeEventSource.all[0].onerror();
    expect(FakeEventSource.all[0].closed).toBe(true);
    vi.advanceTimersByTime(999);
    expect(FakeEventSource.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.all).toHaveLength(2);
    FakeEventSource.all[1].onerror();
    vi.advanceTimersByTime(2000);
    expect(FakeEventSource.all).toHaveLength(3);
    expect(status).toContain('reconnecting');
    stream.close();
    expect(FakeEventSource.all[2].closed).toBe(true);
  });

  it('falls back to polling when the phone has no EventSource', async () => {
    const lists = [[{ id: 'A' }], [{ id: 'A' }, { id: 'B' }], [{ id: 'B' }]];
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => lists.shift() || [] }));
    const seen = [];
    const gone = [];
    const stream = createAlertStream({
      baseUrl: 'http://x',
      EventSourceImpl: undefined,
      fetchImpl,
      onAlert: (a) => seen.push(a.id),
      onResolved: (id) => gone.push(id),
    });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(5000);
    stream.close();
    expect(seen).toEqual(['A', 'B']);
    expect(gone).toEqual(['A']);
  });

  it("posts the rep's decision", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
    await resolveAlert('http://x', 'AL 1', 'split', fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://x/api/v1/alerts/AL%201/resolve',
      expect.objectContaining({ method: 'POST', body: '{"action":"split"}' }),
    );
  });
});

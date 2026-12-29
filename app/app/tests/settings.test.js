import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultServerUrl,
  getServerUrl,
  loadSettings,
  normalizeServerUrl,
  resetSettingsForTests,
  saveSettings,
  testServer,
} from '../src/settings.js';

beforeEach(() => resetSettingsForTests());

describe('settings', () => {
  it('cleans up a typed server address', () => {
    expect(normalizeServerUrl(' 192.168.1.20:8000/ ')).toBe('http://192.168.1.20:8000');
    expect(normalizeServerUrl('https://pg.example.in//')).toBe('https://pg.example.in');
    expect(normalizeServerUrl('')).toBe('');
  });

  it('defaults to the laptop that served the page, port 8001', () => {
    expect(defaultServerUrl()).toBe(`http://${window.location.hostname}:8001`);
    expect(getServerUrl()).toBe(defaultServerUrl());
  });

  it('saves and reloads settings', () => {
    saveSettings({ serverUrl: '10.0.0.5:8000', language: 'kn' });
    resetSettingsForTests.call(null); // clears the cache and storage
    saveSettings({ language: 'hi' });
    expect(loadSettings().language).toBe('hi');
    expect(localStorage.getItem('proofgraph.settings.v1')).toContain('"hi"');
  });

  it('inside the APK there is no default server', () => {
    globalThis.Capacitor = { isNativePlatform: () => true };
    expect(defaultServerUrl()).toBe('');
    delete globalThis.Capacitor;
  });

  it('tests a server and reports records and accounts', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ records: 600, accounts: 120 }) });
    const result = await testServer('192.168.1.20:8000', { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledWith('http://192.168.1.20:8000/api/health', expect.any(Object));
    expect(result).toMatchObject({ ok: true, detail: '600 records, 120 accounts' });
  });

  it('reports an unreachable server without throwing', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await testServer('10.9.9.9', { fetchImpl })).toMatchObject({ ok: false, detail: 'unreachable' });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const schedule = vi.fn().mockResolvedValue({});
const prefs = { store: {} };
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    schedule,
    createChannel: vi.fn().mockResolvedValue(),
    addListener: vi.fn().mockResolvedValue({ remove() {} }),
    checkPermissions: vi.fn().mockResolvedValue({ display: 'prompt' }),
    requestPermissions: vi.fn().mockResolvedValue({ display: 'granted' }),
  },
}));
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: vi.fn(async ({ key }) => ({ value: prefs.store[key] ?? null })),
    set: vi.fn(async ({ key, value }) => {
      prefs.store[key] = value;
    }),
  },
}));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn().mockResolvedValue({ remove() {} }), exitApp: vi.fn() } }));

const { notificationId, requestNativePermission, initNative } = await import('../src/native.js');
const { showAlertNotification } = await import('../src/notify/notify.js');
const settings = await import('../src/settings.js');

beforeEach(() => {
  settings.resetSettingsForTests();
  globalThis.Capacitor = { isNativePlatform: () => true };
  schedule.mockClear();
});
afterEach(() => {
  delete globalThis.Capacitor;
});

describe('inside the Android APK', () => {
  it('gives each alert one stable notification number', () => {
    expect(notificationId('AL-0001')).toBe(notificationId('AL-0001'));
    expect(notificationId('AL-0001')).not.toBe(notificationId('AL-0002'));
    expect(Number.isInteger(notificationId('x'))).toBe(true);
  });

  it('sends a real Android notification on the alerts channel', async () => {
    const how = await showAlertNotification({ id: 'AL-7', account_name: 'Acme', reason: 'phone only' }, 'Possible wrong merge');
    expect(how).toBe('native');
    const n = schedule.mock.calls[0][0].notifications[0];
    expect(n).toMatchObject({
      title: 'Possible wrong merge',
      body: 'Acme: phone only',
      channelId: 'alerts',
      extra: { url: '/alerts#AL-7' },
    });
  });

  it('asks Android for permission and sets up the channel', async () => {
    expect(await requestNativePermission()).toBe('granted');
    expect(await initNative({ navigate: () => {} })).toBe(true);
  });

  it('keeps settings in Capacitor Preferences and reads them back at start', async () => {
    settings.saveSettings({ serverUrl: '192.168.1.20:8000' });
    await vi.waitFor(() => expect(prefs.store['proofgraph.settings.v1']).toContain('192.168.1.20'));
    settings.resetSettingsForTests();
    prefs.store['proofgraph.settings.v1'] = JSON.stringify({ serverUrl: 'http://10.1.1.1:8000', language: 'kn' });
    expect(await settings.hydrateNativeSettings()).toBe(true);
    expect(settings.getServerUrl()).toBe('http://10.1.1.1:8000');
    expect(settings.loadSettings().language).toBe('kn');
  });

  it('has no default server inside the APK', () => {
    expect(settings.defaultServerUrl()).toBe('');
  });
});

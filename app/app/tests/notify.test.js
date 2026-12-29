import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showAlertNotification } from '../src/notify/notify.js';
import { resetSettingsForTests, saveSettings } from '../src/settings.js';

const alert = { id: 'AL-1', account_name: 'Acme Robotics', reason: 'Only a phone is shared.', severity: 'high' };

beforeEach(() => {
  resetSettingsForTests();
  globalThis.Notification = Object.assign(vi.fn(), { permission: 'granted' });
});
afterEach(() => {
  delete globalThis.Notification;
});

describe('phone notification', () => {
  it('uses the service worker, one notification per alert', async () => {
    const showNotification = vi.fn().mockResolvedValue();
    const how = await showAlertNotification(alert, 'Possible wrong merge', { swRegistration: { showNotification } });
    expect(how).toBe('service-worker');
    const [title, options] = showNotification.mock.calls[0];
    expect(title).toBe('Possible wrong merge');
    expect(options).toMatchObject({ tag: 'AL-1', requireInteraction: true, data: { url: '/alerts#AL-1' } });
    expect(options.body).toBe('Acme Robotics: Only a phone is shared.');
  });

  it('stays quiet when the rep switched notifications off', async () => {
    saveSettings({ notifications: false });
    expect(await showAlertNotification(alert, 't', { swRegistration: { showNotification: vi.fn() } })).toBe('off');
  });

  it('stays quiet without permission', async () => {
    globalThis.Notification.permission = 'denied';
    expect(await showAlertNotification(alert, 't')).toBe('no-permission');
  });
});

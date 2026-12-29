// A2 - turn an alert into a phone notification and a short buzz.
// Inside the APK: a real Android notification (Capacitor LocalNotifications).
// In a browser: the service worker's showNotification (Android Chrome, installed iPhone app),
// falling back to `new Notification`. Respects the Settings switch and the phone's permission.
import { notifyNative } from '../native.js';
import { isNativeApp, loadSettings } from '../settings.js';

export async function showAlertNotification(alert, title, { swRegistration } = {}) {
  if (!loadSettings().notifications) return 'off';
  if (isNativeApp()) {
    globalThis.navigator?.vibrate?.([200, 100, 200]);
    return notifyNative(alert, title).catch(() => 'failed');
  }
  const N = globalThis.Notification;
  if (typeof N !== 'function' || N.permission !== 'granted') return 'no-permission';
  const options = {
    body: `${alert.account_name || alert.account_id}: ${alert.reason}`,
    tag: alert.id, // one notification per alert, never duplicates
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: `/alerts#${alert.id}` },
    requireInteraction: alert.severity === 'high',
  };
  globalThis.navigator?.vibrate?.([200, 100, 200]);
  try {
    const registration = swRegistration ?? (await globalThis.navigator?.serviceWorker?.getRegistration?.());
    if (registration?.showNotification) {
      await registration.showNotification(title, options);
      return 'service-worker';
    }
    new N(title, options);
    return 'window';
  } catch {
    return 'failed';
  }
}

// A2 - only inside the Android APK (Capacitor). In a browser every function here does nothing.
//   initNative()          notification channel, permission, notification tap -> /alerts, Android back button
//   notifyNative(...)     a real Android notification for one alert
import { isNativeApp } from './settings.js';

const CHANNEL = 'alerts';

// LocalNotifications needs a whole number id; the same alert always gets the same number (no duplicates).
export function notificationId(alertId) {
  let hash = 0;
  for (const ch of String(alertId)) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 2147483647;
}

export async function initNative({ navigate } = {}) {
  if (!isNativeApp()) return false;
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  const { App } = await import('@capacitor/app');
  await LocalNotifications.createChannel({
    id: CHANNEL,
    name: 'False-merge alerts',
    description: 'When two records look wrongly merged',
    importance: 5, // heads-up with sound
    visibility: 1,
    vibration: true,
  }).catch(() => {});
  await LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    navigate?.(notification.extra?.url || '/alerts');
  });
  await App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else App.exitApp();
  });
  return true;
}

export async function requestNativePermission() {
  if (!isNativeApp()) return 'unsupported';
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  const current = await LocalNotifications.checkPermissions();
  if (current.display === 'granted') return 'granted';
  const asked = await LocalNotifications.requestPermissions();
  return asked.display === 'granted' ? 'granted' : 'denied';
}

export async function notifyNative(alert, title) {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  await LocalNotifications.schedule({
    notifications: [
      {
        id: notificationId(alert.id),
        title,
        body: `${alert.account_name || alert.account_id}: ${alert.reason}`,
        channelId: CHANNEL,
        extra: { url: `/alerts#${alert.id}` },
      },
    ],
  });
  return 'native';
}

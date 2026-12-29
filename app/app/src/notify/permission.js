// A2 - ask the phone for permission to show notifications.
// Returns 'granted', 'denied', 'default' or 'unsupported'.
export function notificationSupport() {
  return typeof globalThis.Notification === 'function' ? globalThis.Notification.permission : 'unsupported';
}

export async function requestNotificationPermission() {
  const N = globalThis.Notification;
  if (typeof N !== 'function') return 'unsupported';
  if (N.permission !== 'default') return N.permission;
  try {
    return await N.requestPermission();
  } catch {
    return 'denied';
  }
}

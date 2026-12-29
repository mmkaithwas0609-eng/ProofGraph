// The website runs only in a browser: the Android-only calls the shared screens make do nothing here.
export function notificationId(alertId) {
  let hash = 0;
  for (const ch of String(alertId)) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 2147483647;
}
export async function initNative() {
  return false;
}
export async function requestNativePermission() {
  return 'unsupported';
}
export async function notifyNative() {
  return false;
}

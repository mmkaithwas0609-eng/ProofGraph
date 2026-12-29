// A2 - app entry: router, live alerts for every screen, base styles, the service worker that makes
// the browser version installable and offline, and the Android bridge in the APK.
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useNavigate } from 'react-router-dom';
import App from './App.jsx';
import { initNative, requestNativePermission } from './native.js';
import { AlertsProvider } from './notify/AlertsProvider.jsx';
import { hydrateNativeSettings, loadSettings } from './settings.js';
// Fonts are bundled, so the APK looks the same with no internet.
import '@fontsource-variable/anek-latin/wdth.css';
import '@fontsource-variable/anek-devanagari';
import '@fontsource-variable/anek-kannada';
import './base.css';
import './styles.css';
import './alerts.css';
// The look (the website team's original design), loaded last so it applies everywhere.
import './theme.css';

if (!globalThis.Capacitor?.isNativePlatform?.()) {
  // The APK ships its files inside the app, so only the browser version needs the service worker.
  import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {});
}

// Android APK only: notification channel, tap-to-open, back button, and the permission prompt.
function NativeBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    initNative({ navigate }).then((native) => native && loadSettings().notifications && requestNativePermission());
  }, [navigate]);
  return null;
}

hydrateNativeSettings().finally(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <BrowserRouter>
        <NativeBridge />
        <AlertsProvider>
          <App />
        </AlertsProvider>
      </BrowserRouter>
    </StrictMode>,
  );
});

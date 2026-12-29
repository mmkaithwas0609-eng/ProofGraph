import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The ProofGraph website on port 5173. `npm run dev -- --host` lets other devices on the Wi-Fi open it.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'ProofGraph',
        short_name: 'ProofGraph',
        description: 'Every customer fact, with its proof. Who to approach, why, and how every customer was merged.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
                background_color: '#08090d',
        theme_color: '#08090d',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,woff2}'],
        importScripts: ['sw-notify.js'], // tap a notification -> open the Alerts screen
        navigateFallback: '/index.html',
        // Never cache the live alert stream; cache other API answers so briefs open offline.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/') && !url.pathname.includes('/alerts/stream'),
            handler: 'NetworkFirst',
            options: { cacheName: 'proofgraph-api', networkTimeoutSeconds: 4, expiration: { maxEntries: 200 } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{js,jsx}'],
    setupFiles: './tests/setup.js',
  },
});

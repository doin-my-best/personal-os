import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/** The app lives at doinmybest.com/os (and /os on the Replit address). */
const BASE = '/os/';

export default defineConfig({
  base: BASE,
  plugins: [
    react(),
    VitePWA({
      // Updates wait for a quiet moment (see main.tsx) instead of reloading the page while it's being used.
      registerType: 'prompt',
      includeAssets: ['apple-touch-icon.png', 'favicon.svg'],
      manifest: {
        name: 'Doin’ My Best',
        short_name: 'Doin’ My Best',
        id: BASE,
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        background_color: '#1C1C1E',
        theme_color: '#FBFAF8',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Notifications: show pushes and open the right screen when one is tapped (public/push-sw.js).
        importScripts: ['push-sw.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: `${BASE}index.html`,
        navigateFallbackDenylist: [/^\/os\/api/],
        runtimeCaching: [
          {
            // Every read, sign-in state included, so the app opens from its last copy without signal.
            urlPattern: ({ url }) => url.pathname.startsWith('/os/api/'),
            handler: 'NetworkFirst',
            method: 'GET',
            options: { cacheName: 'api', networkTimeoutSeconds: 4, expiration: { maxEntries: 300, maxAgeSeconds: 7 * 86400 } },
          },
        ],
      },
    }),
  ],
  server: { port: 5173, proxy: { '/os/api': 'http://localhost:8787' } },
});

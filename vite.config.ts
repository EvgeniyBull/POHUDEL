import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  build: {
    rollupOptions: { output: { manualChunks: { indexeddb: ['dexie'] } } },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      injectRegister: null,
      includeAssets: [
        'icons/brand-128.png',
        'icons/favicon-64.png',
        'icons/apple-touch-icon.png',
      ],
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        globIgnores: ['**/pohudel-logo.png'],
        globPatterns: ['**/*.{js,css,html,png,jpg,svg,woff2,webmanifest}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [
          /^\/(?:api|rest\/v1|auth\/v1|functions\/v1|storage\/v1)(?:\/|$)/,
        ],
        // Precache static assets and the HTML shell only.
        runtimeCaching: [],
      },
      manifest: {
        id: '/',
        name: 'POHUDEL',
        short_name: 'POHUDEL',
        description: 'Personal nutrition tracking',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#101210',
        theme_color: '#101210',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
})

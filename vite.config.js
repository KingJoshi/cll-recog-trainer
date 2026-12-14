import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Pre-bundle smartcube-web-bluetooth and its CommonJS dependencies (aes-js, lz-string, rxjs)
  optimizeDeps: {
    include: [
      'smartcube-web-bluetooth',
      'aes-js',
      'lz-string',
      'rxjs'
    ],
    exclude: [
      'cubing',
      'cubing/alg',
      'cubing/bluetooth',
      'cubing/puzzles',
      'cubing/scramble',
      'cubing/search',
      'cubing/twisty',
      'scramble-display'
    ]
  },
  worker: {
    format: 'es'
  },
  build: {
    modulePreload: false,
    rollupOptions: {
      output: {
        // Keep shared pure-JS cubing core & Vite's preload helper out of the DOM entry chunk
        // so cubing's search module worker never imports `main.js` or references `document`.
        manualChunks(id) {
          // Twisty and the optional Bluetooth adapter share vector math.
          // Keep that dependency out of the device chunk on first render.
          if (id.includes('/node_modules/three/src/math/')) return 'three-math'
          if (id.includes('vite/preload-helper')) {
            return 'vite-preload'
          }
          if (
            (id.includes('/node_modules/cubing/') || id.includes('/node_modules/@cubing/')) &&
            !id.includes('/twisty') &&
            !id.includes('/bluetooth') &&
            !id.includes('chunk-LD4XJTCU') &&
            !id.includes('search-worker-entry') &&
            !id.includes('/inside-') &&
            !id.includes('-dynamic-') &&
            !id.includes('big-puzzle-orientation') &&
            !id.includes('/twips')
          ) {
            return 'cubing-core'
          }
          if (id.includes('/node_modules/cubing/') && id.includes('/bluetooth')) {
            return 'cubing-bluetooth'
          }
          if (id.includes('/node_modules/smartcube-web-bluetooth/')) {
            return 'smartcube-bluetooth'
          }
        }
      }
    }
  },
  plugins: [
    {
      name: 'legal-clean-urls',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const clean = (req.url || '').split('?')[0].replace(/\/+$/, '');
          if (clean === '/privacy' || clean === '/terms') {
            req.url = `${clean}/index.html`;
          }
          next();
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use((req, _res, next) => {
          const clean = (req.url || '').split('?')[0].replace(/\/+$/, '');
          if (clean === '/privacy' || clean === '/terms') {
            req.url = `${clean}/index.html`;
          }
          next();
        });
      }
    },
    VitePWA({
      // The app owns registration and asks Workbox to activate only at a safe point.
      injectRegister: false,
      registerType: 'prompt',
      manifest: {
        name: 'Cubing.cc',
        short_name: 'Cubing.cc',
        description: 'Ad-free, offline-ready speedcube timer, algorithm learner, smart cube analyzer & 3D drill trainer (2x2–7x7, OH, BLD & WCA events)',
        theme_color: '#2859d9',
        background_color: '#ffffff',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      },
      workbox: {
        clientsClaim: true,
        skipWaiting: false,
        importScripts: ['/sw-migrate.js'],
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        // A cold route must work with the origin completely unreachable.
        // Workbox installs the entire build atomically. Imports remain lazy.
        navigateFallbackDenylist: [/^\/api(\/|$)/, /^\/privacy/, /^\/terms/]
      }
    })
  ]
})

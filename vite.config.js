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
      registerType: 'autoUpdate',
      manifest: {
        name: 'Cubing.cc',
        short_name: 'Cubing.cc',
        description: 'Ad-free, offline-ready speedcube timer, algorithm learner, smart cube analyzer & 3D drill trainer (2x2–7x7, OH, BLD & WCA events)',
        theme_color: '#007bff',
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
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        globIgnores: [
          '**/twips*.js',
          '**/three*.js',
          '**/*-dynamic-*.js',
          '**/inside-*.js',
          '**/cubing-bluetooth-*.js',
          '**/smartcube-bluetooth-*.js',
          '**/studyView-*.js',
          '**/practiceView-*.js',
          '**/algDrillView-*.js',
          '**/notationTutorialView-*.js',
          '**/onboardingWizard-*.js',
          '**/bldGuideRenderer-*.js',
          '**/inlineCubePlayer-*.js',
          '**/cstimerImport-*.js',
          '**/cubeastImport-*.js',
          '**/settingsModal-*.js',
          '**/shortcutsModal-*.js',
          '**/solveDetailModal-*.js',
          '**/quickSimModal-*.js',
          '**/simulatorController-*.js',
          '**/replayView-*.js',
          '**/customLabelModal-*.js',
          '**/solverWorker-*.js',
          '**/crossSolver-*.js',
          '**/layerSolver-*.js',
          '**/firstLayerExplorer-*.css',
          '**/study-*.css',
          '**/settings-*.css',
          '**/simulate-*.css',
          '**/replay-*.css',
          '**/quickSim-*.css',
          '**/onboarding-*.css'
        ],
        navigateFallbackDenylist: [/^\/privacy/, /^\/terms/],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/.*\.(?:js|css)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'cubing-lazy-assets',
              expiration: {
                maxEntries: 80,
                maxAgeSeconds: 60 * 60 * 24 * 30
              }
            }
          }
        ]
      }
    })
  ]
})

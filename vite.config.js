import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json'
import { opaquePuzzleBody } from './scripts/opaque-puzzle-body.js'

// Both Workers use production bundles. Only the dev branch gets the blue cube.
const isDev = (process.env.WORKERS_CI_BRANCH ?? process.env.GITHUB_REF_NAME) === 'dev'
const iconDir = isDev ? 'dev-icons/' : ''
const appName = isDev ? 'Cubing Dev' : 'Cubing.cc'

// A release number can span several deployments. Stamp the running HTML
// so a cached page still identifies its own build when an update is waiting.
function buildId() {
  const sha = process.env.WORKERS_CI_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA
  if (/^[a-f0-9]{40}$/i.test(sha)) return sha.slice(0, 7)
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).slice(0, 7)
  } catch {
    return 'local'
  }
}

// In the middle of a deployment the server can answer with a file of another
// version. Files with a hash in their name are then missing, which already
// stops the installation. Give the others, such as the page, a hash to compare,
// so that a phone never stores a mix and keeps its version until the next check.
let outDir, pwa
const withHashes = entries => entries.map(entry => {
  if (!entry.revision) return entry
  const hash = createHash('sha256').update(readFileSync(resolve(outDir, entry.url))).digest('base64')
  return { ...entry, integrity: 'sha256-' + hash }
})

export default defineConfig({
  define: {
    'import.meta.env.APP_VERSION': JSON.stringify(pkg.version),
    'import.meta.env.APP_BUILD': JSON.stringify(buildId())
  },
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
    isDev && {
      name: 'dev-icons',
      apply: 'build',
      generateBundle() {
        // Separate URLs also let an installed PWA pick up the new artwork.
        for (const file of ['cube.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png']) {
          const fileName = iconDir + file
          this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL('./src/' + fileName, import.meta.url)) })
        }
      },
      transformIndexHtml(html) {
        return {
          html: html
            .replace('href="/favicon.ico"', 'href="/dev-icons/cube.svg"')
            .replace('href="/apple-touch-icon.png"', 'href="/dev-icons/apple-touch-icon.png"')
            .replaceAll('src="/pwa-192x192.png"', 'src="/dev-icons/cube.svg"'),
          tags: [{ tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: appName } }]
        }
      }
    },
    opaquePuzzleBody(),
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
    {
      name: 'precache-hashes',
      apply: 'build',
      configResolved(config) {
        outDir = resolve(config.root, config.build.outDir)
        pwa = config.plugins.find(plugin => plugin.name === 'vite-plugin-pwa').api
      },
      // VitePWA adds the web manifest and its icons after manifestTransforms.
      writeBundle() {
        pwa.extendManifestEntries(withHashes)
      }
    },
    VitePWA({
      // The app owns registration and asks Workbox to activate only at a safe point.
      injectRegister: false,
      registerType: 'prompt',
      manifest: {
        name: appName,
        short_name: appName,
        description: 'Ad-free, offline-ready speedcube timer, algorithm learner, smart cube analyzer & 3D drill trainer (2x2–7x7, OH, BLD & WCA events)',
        theme_color: '#2859d9',
        background_color: '#ffffff',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: iconDir + 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: iconDir + 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      },
      workbox: {
        clientsClaim: true,
        skipWaiting: false,
        importScripts: ['/sw-migrate.js'],
        manifestTransforms: [entries => ({ manifest: withHashes(entries) })],
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        // A cold route must work with the origin completely unreachable.
        // Workbox installs the entire build atomically. Imports remain lazy.
        navigateFallbackDenylist: [/^\/api(\/|$)/, /^\/privacy/, /^\/terms/]
      }
    })
  ]
})

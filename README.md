# Cubing.cc — Ad-Free Offline Speedcube Timer, Trainer & Solver

An open-source, ad-free, offline-ready Progressive Web App for WCA timing, algorithm learning, recognition & execution drills, Bluetooth smart cube solve tracking, CFOP analytics, optimal first-layer/cross analysis, and 3D move-by-move replay across **2x2–7x7, 3x3 OH, 3BLD, and WCA puzzles**.

> Inspired by learning with jperm.net and csTimer, built without ads or tracking — works completely offline as an installable PWA, with optional private Google Drive `appDataFolder` sync.

Built with vanilla ES modules, Vite, [`cubing`](https://github.com/cubing/cubing.js), [`scramble-display`](https://github.com/cubing/scramble-display), and [`smartcube-web-bluetooth`](https://github.com/poliva/smartcube-web-bluetooth).

## Supported Puzzles & Tracks

| Puzzle | Tracks & Training Focus |
| :--- | :--- |
| **2x2** | **CLL (40 cases)**, **Ortega (12 OLL + PBL cases)**, **1st Layer & Face** optimal CN solver |
| **3x3** | **Cross / Cross+1 / EO** inspection planner, **F2L (41)**, **OLL (57)**, **PLL (21)** + 2-sided recognition guide |
| **3x3 OH** | Dedicated session & puzzle-scoped preferred algorithms for Cross, F2L, OLL, and PLL |
| **4x4** | **OLL & PLL Parity** algorithms & wide/slice trainer |
| **5x5** | **L2E & Lucas Parity** algorithms |
| **FTO** (Settings → Experimental) | **Cuboss** and **Bencisco** guides, a **step-by-step walkthrough** of any scramble, and **Cuboss (12)**, **L2C (93)**, **OLP (10)**, **TCP (21)** and **1L3T (179)** algorithms |

## Modes & Key Capabilities

- **Learn** lets you start a temporary Alg Drill from a single case or a filtered list. Only **Save as Active Cases** replaces your selection. Browse full case grids or side-by-side **Grid + 3D** flashcards, preview starting AUF angles, star preferred algorithms (`★`, scoped independently per puzzle such as 3x3 vs 3x3 OH), attach custom trigger/mnemonic labels, view 2-sided PLL/OLL recognition cues, and read puzzle-specific Reference Guides.
- **Train** includes Recognition, Alg Drill, Timed Drills and Simulate. In casual recognition, **Verify** checks your answer and **Skip** moves on without counting an attempt. The current drill shows your correct answers, streak and recognition times. Run **Casual Practice** or **Timed Sprints** with dynamic track keypads, **2-Sided Recognition** view lock on 3x3 OLL/PLL, and 15-second **WCA Inspection Planning Drills** backed by optimal 2x2 Layer/Face and 3x3 Cross solvers.
- **Solve** includes a multi-session WCA timer, optional 15s inspection, 2x2 Layer and 3x3 Cross solvers, timer drills and automatic CFOP step splits. Use the spacebar or hold and release the timer on a touchscreen.
- In **Solve → New session** or **Settings → Sessions**, choose a **Plain cube** or **Smart cube**, then **Space bar** (also works by touch) or **Smart timer** (GAN or Stackmat). **No timer** uses a smart cube to start and stop automatically. A plain cube with the space bar needs no Bluetooth connection and ignores paired devices. Existing sessions keep following connected devices until you select a setup. Timed and cube-only results stay in separate sessions.
- Choose **Balanced** for the cube, timer and session averages, **Stats** for recent solves and detailed averages, or **Zen** for just the scramble and timer. The browser remembers Balanced or Stats. Press Shift+Z to enter or leave Zen. The menu beside the layout selector contains custom scrambles and session limits.
- **Train → Simulate** provides an interactive 3D algorithm & scramble timeline with playback speed control, preset scrambles, solver sequence loading, Free Face Turns, and live `window.cllSimulator` scripting hooks.
- **Bluetooth Smart Cube & GAN Timer**: Real-time turn tracking, Scramble Assistant with off-track undo recovery, Virtual Keyboard Cube fallback, automatic CFOP phase analysis, GAN Timer Pickup/Cube/Putdown splits, 3D Solve Replay Viewer, Diagnostics logging, and CSV export in **Stats & History**.
- **Quick Setup** is available in an empty trainer and in Settings. Tooltips support mouse hover and keyboard focus. Check **Settings → Sync** for offline readiness before disconnecting.
- **App updates** install automatically when you open or refresh the app and haven’t started using it. An open tab checks again when you return, reconnect, or spend 30 minutes in the app. Choose **Update now** to reload or **Later** to keep practising. Open **Settings → About** to see the running version and build ID, check for updates, or install a deferred update. Updates wait for active timers, drills, local saves and sync to finish.
- **Settings & Offline Support** includes dark/light theme, Always White Bottom (`z2`) & AUF options, a floating side panel with a **Hidden faces** toggle for stickers on the far side of the cube and a **Free Face Turns** toggle for the turn and rotation buttons under the puzzle (`x y z`, or `Uo Ro Lo Fo T` for the FTO), 2D diagram color customization (`Bright`, `High Contrast Neon`, `Competition Matte`, or custom HEX), and full offline PWA caching.
- **Optional Google Drive sync** merges solves, settings and training progress between devices. You can also export and import JSON backups offline.

## Google Drive Cloud Sync Setup

Open **Cloud Sync** and sign in with Google. This merges local training data with the selected account’s private Drive app folder. Sign out to disconnect this browser and keep local solves. **Sync Now** is disabled while your data is up to date. With auto-sync off, opening Cloud Sync checks the Drive file’s modification time so you can pull changes from another device.

On supported Cloudflare deployments the browser renews access through a Worker. With auto-sync enabled it checks for changes after edits, on startup, when the app regains focus or connectivity, and every two minutes while visible. Sync waits during solves. Closing the app stops polling.

See [Worker setup and Dev testing](docs/drive-sync.md) for Google and Cloudflare configuration, file isolation and release steps.

To use your own Google Cloud project, for example on a self-hosted domain, follow these steps.

1. In [Google Cloud Console](https://console.cloud.google.com/), enable the **Google Drive API** and create an **OAuth 2.0 Client ID** (*Web application*) with your app URL (e.g. `http://localhost:5173`) in **Authorized JavaScript origins**.
2. Set `VITE_GOOGLE_CLIENT_ID=<your-client-id>` in `.env` (see `.env.example`) before building. The app ignores client IDs saved by older versions in the browser.
3. Open **Cloud Sync** and sign in with Google. Local development and domains without Worker support use browser-only sign-in. You may need to reconnect after a reload or when access expires.

## Getting Started

```bash
npm install    # Install dependencies & apply smartcube BLE patches (postinstall)
npm run dev    # Start Vite dev server (http://localhost:5173)
npm test       # Run Node test suite (node --test test/**/*.test.js)
npm run build  # Build production bundle & Workbox service worker into dist/
npm run preview
npx playwright install chromium webkit  # One-time browser setup
npm run verify # Unit tests, production build, Chromium and WebKit checks
```

## Project Structure

```
├── index.html                  # App shell, lean header, stage & modals
├── vite.config.js              # Vite + Workbox PWA config
├── scripts/
│   ├── patch-smartcube.js      # BLE driver fixes applied via postinstall
│   └── generators/             # Algorithm & data generation helpers
├── src/
│   ├── main.js                 # Composition root wiring stores, UI & features
│   ├── studyView.js            # Learn grid, Grid+3D flashcards and guides
│   ├── practiceView.js         # Casual/Timed recognition & inspection drills
│   ├── replayView.js           # Interactive 3D solve replay modal
│   ├── crossSolver.js          # 3x3 multi-color Cross / Cross+1 / EO solver
│   ├── layerSolver.js          # 2x2 optimal 1st Layer / 1st Face CN solver
│   ├── cfopAnalyzer.js         # 3x3 CFOP step, OLL/PLL & pause analyzer
│   ├── smartCube.js            # Bluetooth Smart Cube manager
│   ├── ganTimer.js             # Bluetooth GAN Smart Timer manager
│   ├── state/                  # appStore, sessionStore, storage adapters
│   ├── services/               # scrambleService, solveStats, audioService, htmlUtils
│   ├── cube/                   # cubeUtils, cubeColors, caseSvgRenderer, bleLoader
│   ├── data/                   # algRegistry, cllData, ortegaData, f2l/oll/pll/parity/2-sided data
│   ├── ui/                     # navController, keyboardRouter, modalManager, cubeStage, casePicker, freeMoves, toast
│   ├── features/               # solve/, bluetooth/, stats/, simulator/, modals/
│   └── styles/                 # Modular @layer CSS (tokens, base, layout, components/, features/, utilities)
└── test/                       # Unit & solver verification tests (node:test)
```

## Notes & Compatibility

- Uses `cubing` (`cubing.js`) and `scramble-display` for canonical WCA puzzle definitions, math verification, and 3D WebGL rendering.
- Web Bluetooth Smart Cube & GAN Timer connections require a Web Bluetooth browser (Chrome, Edge, Opera, or Bluefy on iOS).
- Local settings, sessions, stats, tags, custom labels, and cube MAC caches persist locally in browser storage.

## License

[GNU General Public License v3.0 (GPL-3.0)](LICENSE) — free to fork, study, and modify; derivative works must also be distributed under GPL-3.0.

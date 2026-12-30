import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { AppStore, STORAGE_KEYS } from '../src/state/appStore.js';
import { syncCustomEventsToRegistry } from '../src/data/algRegistry.js';
import {
  computeQuickTogglesViewState,
  createQuickTogglesController,
  QUICK_TOGGLES_COLLAPSED_KEY
} from '../src/ui/quickTogglesController.js';
import { createFreeMovesController } from '../src/ui/freeMovesController.js';

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem(k) {
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      data.set(k, String(v));
    },
    removeItem(k) {
      data.delete(k);
    }
  };
}

function createMockElement(tagName = 'div', id = '') {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  return {
    tagName: tagName.toUpperCase(),
    id,
    hidden: false,
    open: false,
    textContent: '',
    blurred: false,
    classList: {
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      toggle(name, force) {
        const next = force !== undefined ? Boolean(force) : !classes.has(name);
        if (next) classes.add(name);
        else classes.delete(name);
        return next;
      },
      contains(name) { return classes.has(name); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    addEventListener(type, cb) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(cb);
    },
    removeEventListener(type, cb) {
      listeners.get(type)?.delete(cb);
    },
    dispatchClick({ detail = 1 } = {}) {
      const evt = { detail, preventDefault() {}, stopPropagation() {} };
      for (const cb of (listeners.get('click') || [])) cb(evt);
    },
    blur() {
      this.blurred = true;
    }
  };
}

function createMockDocument() {
  const byId = new Map();
  const dock = createMockElement('aside', 'quickTogglesDock');
  const collapseBtn = createMockElement('button', 'quickTogglesCollapseBtn');
  const listEl = createMockElement('div', 'quickTogglesList');
  const reflectionBtn = createMockElement('button', 'quickToggleReflectionBtn');
  const cubeBtn = createMockElement('button', 'quickToggleCubeBtn');
  const inspectionBtn = createMockElement('button', 'quickToggleInspectionBtn');
  const solutionsBtn = createMockElement('button', 'quickToggleSolutionsBtn');
  const statsBtn = createMockElement('button', 'quickToggleStatsBtn');
  const freeTurnsBtn = createMockElement('button', 'quickToggleFreeTurnsBtn');
  const freeMovesPanel = createMockElement('details', 'freeMovesPanel');
  const crossWidget = createMockElement('details', 'crossSolutionsWidget');
  const layerWidget = createMockElement('details', 'layerSolutionsWidget');

  for (const el of [dock, collapseBtn, listEl, reflectionBtn, cubeBtn, inspectionBtn, solutionsBtn, statsBtn, freeTurnsBtn, freeMovesPanel, crossWidget, layerWidget]) {
    byId.set(el.id, el);
  }

  return {
    byId,
    documentElement: {
      style: {
        setProperty() {},
        removeProperty() {}
      },
      setAttribute() {},
      removeAttribute() {}
    },
    querySelector() {
      return null;
    },
    getElementById(id) {
      return byId.get(id) || null;
    }
  };
}

test('the Free Face Turns toggle follows the setting and is there only with the puzzle of the main stage', () => {
  const view = (state, options) => computeQuickTogglesViewState({ currentPuzzle: 'fto', mode: 'solve', ...state }, options).freeTurns;
  assert.deepEqual([view({}).visible, view({}).active], [true, false]);
  assert.equal(view({ showFreeFaceTurns: true }).active, true);
  assert.equal(view({}, { stageShown: false }).visible, false);
  assert.equal(view({ currentPuzzle: 'sq1' }).visible, false);
  assert.equal(view({ currentPuzzle: 'clock' }).visible, false);
});

test('the Free Face Turns keypad opens and closes with a synced setting, without saving it again', () => {
  const originalDoc = globalThis.document;
  globalThis.document = createMockDocument();
  try {
    const listeners = [];
    let saves = 0;
    const appStore = {
      state: { currentPuzzle: '333', freeMovesOpen: false },
      subscribe(fn) { listeners.push(fn); },
      saveSettings() { saves++; }
    };
    const panel = createMockElement('details', 'freeMovesPanel');
    let onToggle = null;
    panel.addEventListener = (type, fn) => { if (type === 'toggle') onToggle = fn; };
    createFreeMovesController({ appStore, cubeStage: null, panelEl: panel });
    for (const open of [true, false]) {
      appStore.state.freeMovesOpen = open;
      listeners.forEach(fn => fn('hydrate', { source: 'sync' }));
      onToggle();
      assert.equal(panel.open, open);
    }
    assert.equal(saves, 0);
    // The user opens it by its title bar
    panel.open = true;
    onToggle();
    assert.deepEqual([appStore.state.freeMovesOpen, saves], [true, 1]);
  } finally {
    globalThis.document = originalDoc;
  }
});

test('computeQuickTogglesViewState adapts cleanly across puzzles, modes, and focusMode', () => {
  const s333Solve = computeQuickTogglesViewState({
    currentPuzzle: '333',
    mode: 'solve',
    showReflection: true,
    solveShowCube: true,
    solveInspection: true,
    showCrossSolutionsWidget: false,
    statsDisplayMode: 'basic',
    statsPanelVisibility: 'hidden',
    showStatsPanel: false,
    focusMode: false
  });
  assert.equal(s333Solve.dockHidden, false);
  assert.deepEqual(
    { vis: s333Solve.reflection.visible, act: s333Solve.reflection.active },
    { vis: true, act: true }
  );
  assert.deepEqual(
    { vis: s333Solve.cube.visible, act: s333Solve.cube.active },
    { vis: true, act: true }
  );
  assert.deepEqual(
    { vis: s333Solve.inspection.visible, act: s333Solve.inspection.active },
    { vis: true, act: true }
  );
  assert.equal(s333Solve.solutions.visible, true);
  assert.equal(s333Solve.solutions.kind, 'cross');
  assert.equal(s333Solve.solutions.label, 'Cross Solutions');
  assert.equal(s333Solve.solutions.active, false);
  assert.equal(s333Solve.stats.visible, true);
  assert.equal(s333Solve.stats.active, false);

  const s333OhSolve = computeQuickTogglesViewState({
    currentPuzzle: '333oh',
    mode: 'solve',
    showReflection: false,
    solveShowCube: false,
    solveInspection: false,
    showCrossSolutionsWidget: true,
    statsDisplayMode: 'advanced',
    statsPanelVisibility: 'solve-only',
    showStatsPanel: true
  });
  assert.equal(s333OhSolve.reflection.active, false);
  assert.equal(s333OhSolve.cube.active, false);
  assert.equal(s333OhSolve.inspection.visible, true);
  assert.equal(s333OhSolve.inspection.active, false);
  assert.equal(s333OhSolve.solutions.kind, 'cross');
  assert.equal(s333OhSolve.solutions.active, true);
  assert.equal(s333OhSolve.stats.active, true);

  const s222Face = computeQuickTogglesViewState({
    currentPuzzle: '222',
    mode: 'practice',
    trainSubMode: 'timed-drill',
    solveTarget: 'face',
    solveInspection: true,
    showLayerSolutionsWidget: true,
    statsDisplayMode: 'basic',
    statsPanelVisibility: 'always',
    showStatsPanel: true
  });
  assert.equal(s222Face.cube.visible, true);
  assert.equal(s222Face.inspection.visible, true);
  assert.equal(s222Face.inspection.active, true);
  assert.equal(s222Face.solutions.visible, true);
  assert.equal(s222Face.solutions.kind, 'layer');
  assert.equal(s222Face.solutions.label, '1st Face Solutions');
  assert.equal(s222Face.solutions.active, true);

  const s222TimerDrill = computeQuickTogglesViewState({
    currentPuzzle: '222',
    mode: 'practice',
    trainSubMode: 'timed-drill',
    solveTarget: 'timer-drill',
    solveInspection: true,
    showLayerSolutionsWidget: true
  });
  assert.equal(s222TimerDrill.inspection.visible, true);
  assert.equal(s222TimerDrill.solutions.visible, false);

  const s444Recog = computeQuickTogglesViewState({
    currentPuzzle: '444',
    mode: 'practice',
    trainSubMode: 'recog',
    solveInspection: true,
    statsDisplayMode: 'basic',
    statsPanelVisibility: 'solve-only',
    showStatsPanel: true
  });
  assert.equal(s444Recog.reflection.visible, true);
  assert.equal(s444Recog.cube.visible, false);
  assert.equal(s444Recog.inspection.visible, false);
  assert.equal(s444Recog.solutions.visible, false);
  assert.equal(s444Recog.stats.active, false);

  const s555Sim = computeQuickTogglesViewState({
    currentPuzzle: '555',
    mode: 'practice',
    trainSubMode: 'simulate',
    solveInspection: true
  });
  assert.equal(s555Sim.reflection.visible, true);
  assert.equal(s555Sim.cube.visible, false);
  assert.equal(s555Sim.inspection.visible, false);
  assert.equal(s555Sim.solutions.visible, false);

  const sStudy = computeQuickTogglesViewState({
    currentPuzzle: '333',
    mode: 'study',
    focusMode: true,
    solveInspection: true,
    statsDisplayMode: 'basic',
    statsPanelVisibility: 'always',
    showStatsPanel: true
  });
  assert.equal(sStudy.dockHidden, false);
  assert.equal(sStudy.cube.visible, false);
  assert.equal(sStudy.inspection.visible, false);
  assert.equal(sStudy.solutions.visible, false);
  assert.equal(sStudy.stats.active, true);

  const sFocus = computeQuickTogglesViewState({
    currentPuzzle: '333',
    mode: 'solve',
    focusMode: true
  });
  assert.equal(sFocus.dockHidden, true);

  const store = new AppStore();
  try {
    const custom = store.addCustomEvent({ name: 'Relay', scrambleType: 'none' });
    const sCustom = computeQuickTogglesViewState({
      currentPuzzle: custom.id,
      mode: 'solve',
      solveInspection: true
    });
    assert.equal(sCustom.reflection.visible, false);
    assert.equal(sCustom.cube.visible, false);
    assert.equal(sCustom.inspection.visible, true);
    assert.equal(sCustom.inspection.active, true);
    assert.equal(sCustom.solutions.visible, false);
    assert.equal(sCustom.stats.visible, true);
  } finally {
    syncCustomEventsToRegistry([]);
  }
});

test('AppStore.setShowReflection persists showReflection and notifies subscribers', () => {
  const prevStorage = globalThis.localStorage;
  const mem = createMemoryStorage();
  globalThis.localStorage = mem;
  try {
    const store = new AppStore();
    assert.equal(store.state.showReflection, true);

    const events = [];
    const unsub = store.subscribe((evt, detail) => {
      if (evt === 'reflection') events.push(detail);
    });
    try {
      store.setShowReflection(false);
      store.setShowReflection(false); // no-op when unchanged
      store.setShowReflection(true);
    } finally {
      unsub();
    }

    assert.equal(events.length, 2);
    assert.deepEqual(events[0], { showReflection: false });
    assert.deepEqual(events[1], { showReflection: true });

    store.setShowReflection(false);
    const saved = JSON.parse(mem.getItem(STORAGE_KEYS.SETTINGS));
    assert.equal(saved.showReflection, false);

    const reloaded = new AppStore();
    assert.equal(reloaded.state.showReflection, false);
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('createQuickTogglesController toggles all 5 options, persists collapse state, and syncs on external AppStore updates', () => {
  const prevDoc = globalThis.document;
  const prevStorage = globalThis.localStorage;
  const mem = createMemoryStorage();
  const mockDoc = createMockDocument();
  globalThis.document = mockDoc;
  globalThis.localStorage = mem;

  try {
    const store = new AppStore();
    store.state.currentPuzzle = '333';
    store.state.mode = 'solve';
    store.state.currentSolveScramble = "R U R' U'";

    const solverCalls = { cross: [], layer: [] };
    let statsSyncCalls = 0;
    let statsTableCalls = 0;
    let tooltipHideCalls = 0;

    const ctrl = createQuickTogglesController({
      appStore: store,
      solverWidgets: {
        updateCrossSolutions(scr) { solverCalls.cross.push(scr); },
        updateLayerSolutions(scr) { solverCalls.layer.push(scr); }
      },
      getStatsCtrl: () => ({
        syncStatsPanel() { statsSyncCalls++; },
        updateStatsTable() { statsTableCalls++; }
      }),
      getTooltipCtrl: () => ({
        hide() { tooltipHideCalls++; }
      }),
      storage: mem
    });

    ctrl.render();

    const reflBtn = mockDoc.getElementById('quickToggleReflectionBtn');
    const cubeBtn = mockDoc.getElementById('quickToggleCubeBtn');
    const inspectionBtn = mockDoc.getElementById('quickToggleInspectionBtn');
    const solBtn = mockDoc.getElementById('quickToggleSolutionsBtn');
    const statsBtn = mockDoc.getElementById('quickToggleStatsBtn');
    const collapseBtn = mockDoc.getElementById('quickTogglesCollapseBtn');
    const dock = mockDoc.getElementById('quickTogglesDock');
    const listEl = mockDoc.getElementById('quickTogglesList');

    // Initial state for clean new user: reflections ON, 3D cube ON, 15s inspection ON, solutions OFF, stats OFF
    assert.equal(reflBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(reflBtn.classList.contains('is-active'), true);
    assert.equal(cubeBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(inspectionBtn.hidden, false);
    assert.equal(inspectionBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(inspectionBtn.classList.contains('is-active'), true);
    assert.equal(solBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(statsBtn.getAttribute('aria-pressed'), 'false');

    // 1. Toggle reflections OFF
    reflBtn.dispatchClick();
    assert.equal(store.state.showReflection, false);
    assert.equal(reflBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(reflBtn.classList.contains('is-active'), false);
    assert.equal(reflBtn.blurred, true);

    // Free Face Turns ON: the keypad is open too, and one save holds both
    const turnsBtn = mockDoc.getElementById('quickToggleFreeTurnsBtn');
    assert.deepEqual([turnsBtn.hidden, turnsBtn.getAttribute('aria-pressed')], [false, 'false']);
    turnsBtn.dispatchClick();
    assert.equal(turnsBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(mockDoc.getElementById('freeMovesPanel').open, true);
    const saved = JSON.parse(mem.getItem(STORAGE_KEYS.SETTINGS));
    assert.deepEqual([saved.showFreeFaceTurns, saved.freeMovesOpen], [true, true]);
    turnsBtn.dispatchClick();
    assert.equal(store.state.showFreeFaceTurns, false);
    assert.equal(turnsBtn.getAttribute('aria-pressed'), 'false');

    // 2. Toggle 3D Cube OFF
    cubeBtn.dispatchClick();
    assert.equal(store.state.solveShowCube, false);
    assert.equal(cubeBtn.getAttribute('aria-pressed'), 'false');

    // 3. Toggle 15s Inspection OFF
    inspectionBtn.dispatchClick();
    assert.equal(store.state.solveInspection, false);
    assert.equal(inspectionBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(inspectionBtn.classList.contains('is-active'), false);
    assert.equal(inspectionBtn.blurred, true);

    // 3. Toggle Cross Solutions ON (3x3) -> opens #crossSolutionsWidget and computes solutions
    solBtn.dispatchClick();
    assert.equal(store.state.showCrossSolutionsWidget, true);
    assert.equal(store.state.crossSolutionsOpen, true);
    assert.equal(mockDoc.getElementById('crossSolutionsWidget').open, true);
    assert.deepEqual(solverCalls.cross, ["R U R' U'"]);
    assert.equal(solBtn.getAttribute('aria-pressed'), 'true');

    // Switch to 2x2 and toggle 1st Layer Solutions ON
    store.state.currentPuzzle = '222';
    store.state.solveTarget = 'full';
    ctrl.render();
    assert.equal(solBtn.getAttribute('aria-pressed'), 'false');
    solBtn.dispatchClick();
    assert.equal(store.state.showLayerSolutionsWidget, true);
    assert.equal(store.state.layerSolutionsOpen, true);
    assert.equal(mockDoc.getElementById('layerSolutionsWidget').open, true);
    assert.deepEqual(solverCalls.layer, ["R U R' U'"]);
    assert.equal(solBtn.getAttribute('aria-pressed'), 'true');

    // 4. Toggle Stats ON (including uncollapsing if collapsed) and then OFF
    store.state.statsCollapsed = true;
    statsBtn.dispatchClick();
    assert.equal(store.state.statsPanelVisibility, 'always');
    assert.equal(store.state.showStatsPanel, true);
    assert.equal(store.state.statsCollapsed, false);
    assert.equal(statsSyncCalls, 1);
    assert.equal(statsTableCalls, 1);
    assert.equal(statsBtn.getAttribute('aria-pressed'), 'true');

    statsBtn.dispatchClick();
    assert.equal(store.state.statsPanelVisibility, 'hidden');
    assert.equal(store.state.showStatsPanel, false);
    assert.equal(statsBtn.getAttribute('aria-pressed'), 'false');

    // 5. Collapse / Expand persistence
    collapseBtn.dispatchClick();
    assert.equal(ctrl.isCollapsed(), true);
    assert.equal(dock.classList.contains('is-collapsed'), true);
    assert.equal(listEl.hidden, true);
    assert.equal(collapseBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(collapseBtn.getAttribute('aria-label'), 'Open quick settings');
    assert.equal(mem.getItem(QUICK_TOGGLES_COLLAPSED_KEY), 'true');

    // Re-instantiate controller and verify collapsed state persisted
    const ctrl2 = createQuickTogglesController({ appStore: store, storage: mem });
    ctrl2.render();
    assert.equal(ctrl2.isCollapsed(), true);
    assert.equal(dock.classList.contains('is-collapsed'), true);
    assert.equal(listEl.hidden, true);

    // 6. External AppStore updates keep quick toggles synced
    store.setShowReflection(true);
    assert.equal(reflBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(reflBtn.classList.contains('is-active'), true);
    store.setSolveInspection(true);
    assert.equal(inspectionBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(inspectionBtn.classList.contains('is-active'), true);
    assert.ok(tooltipHideCalls >= 6);

    ctrl.destroy();
    ctrl2.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.localStorage = prevStorage;
  }
});

test('HTML and CSS contain a header event picker, compact solve layout and floating side panel', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const headerCss = fs.readFileSync(new URL('../src/styles/features/header.css', import.meta.url), 'utf8');
  const stageCss = fs.readFileSync(new URL('../src/styles/features/stage.css', import.meta.url), 'utf8');
  const solveCss = fs.readFileSync(new URL('../src/styles/features/solve.css', import.meta.url), 'utf8');
  const quickCss = fs.readFileSync(new URL('../src/styles/features/quickToggles.css', import.meta.url), 'utf8');
  const indexCss = fs.readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');

  assert.ok(html.includes('id="puzzleSelect"'));
  assert.ok(html.includes('id="quickTogglesDock"'));
  assert.ok(html.includes('id="quickTogglesCollapseBtn"'));
  assert.ok(html.includes('id="quickToggleReflectionBtn"'));
  assert.ok(html.includes('id="quickToggleCubeBtn"'));
  assert.ok(html.includes('id="quickToggleInspectionBtn"'));
  assert.ok(html.includes('id="quickToggleSolutionsBtn"'));
  assert.ok(html.includes('id="quickToggleStatsBtn"'));
  assert.ok(html.includes('id="quickToggleFreeTurnsBtn"'));

  assert.match(html, /<header class="app-header">[^]*?<select id="puzzleSelect"[^]*?<\/header>/);
  assert.doesNotMatch(html, /workspace-bar|puzzle-seg|>Mirrors</);
  assert.match(headerCss, /\.puzzle-select\s*\{[^}]*min-height:\s*var\(--tap\)/);

  assert.match(stageCss, /@media\s*\(max-width:\s*639\.98px\)[\s\S]*?\.stage\.mode-solve\s+\.cube-card\s+#display-container/);
  assert.match(solveCss, /@media\s*\(max-width:\s*639\.98px\)[\s\S]*?\.solve-timer-pad/);
  assert.match(quickCss, /\.quick-toggles-dock\s*\{\s*position:\s*fixed/);
  assert.match(quickCss, /flex-direction:\s*column/);
  assert.match(quickCss, /body\.is-focus-mode\s+\.quick-toggles-dock/);
  assert.ok(indexCss.includes("@import './features/quickToggles.css';"));
});

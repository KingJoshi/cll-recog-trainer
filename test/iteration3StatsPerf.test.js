import test from 'node:test';
import assert from 'node:assert/strict';

import { minOf, maxOf, computeStats } from '../src/services/solveStats.js';
import { clearSvgCache } from '../src/cube/caseSvgRenderer.js';
import { createStatsPanelController } from '../src/features/stats/statsPanelController.js';
import { createSessionLogView } from '../src/features/stats/sessionLogView.js';
import { createCasePickerController } from '../src/ui/casePickerController.js';

function installGlobals(overrides) {
  const prev = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, k in globalThis ? globalThis[k] : undefined);
    if (v === undefined) delete globalThis[k];
    else globalThis[k] = v;
  }
  return () => {
    for (const [k, oldVal] of prev.entries()) {
      if (oldVal === undefined) delete globalThis[k];
      else globalThis[k] = oldVal;
    }
  };
}

function makeFakeElement(tag = 'div') {
  const listeners = new Map();
  const classes = new Set();
  let _innerHtml = '';
  const node = {
    tagName: tag.toUpperCase(),
    className: '',
    dataset: {},
    style: {},
    attributes: {},
    childNodes: [],
    parentNode: null,
    hidden: false,
    tabIndex: 0,
    title: '',
    textContent: '',
    isConnected: true,
    classList: {
      add: (...cls) => cls.forEach(c => classes.add(c)),
      remove: (...cls) => cls.forEach(c => classes.delete(c)),
      toggle: (c, force) => {
        const next = force !== undefined ? Boolean(force) : !classes.has(c);
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c)
    },
    setAttribute: (k, v) => { node.attributes[k] = String(v); },
    getAttribute: (k) => node.attributes[k] ?? null,
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatch: (ev, eventObj = {}) => {
      for (const fn of (listeners.get(ev) || [])) fn(eventObj);
    },
    appendChild: (child) => {
      child.parentNode = node;
      node.childNodes.push(child);
      return child;
    },
    querySelector: (sel) => {
      if (sel === '.case-chip-svg') {
        return node._svgWrap || null;
      }
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === '.case-chip') {
        const chips = [];
        const walk = (n) => {
          if (n.dataset?.case) chips.push(n);
          for (const c of (n.childNodes || [])) walk(c);
        };
        walk(node);
        return chips;
      }
      if (sel === '.group-toggle') return [];
      return [];
    },
    get innerHTML() {
      return _innerHtml;
    },
    set innerHTML(val) {
      _innerHtml = String(val);
      if (val === '') node.childNodes.length = 0;
      if (_innerHtml.includes('case-chip-svg')) {
        node._svgWrap = { _html: '', set innerHTML(s) { this._html = s; }, get innerHTML() { return this._html; } };
      }
    }
  };
  return node;
}

test('minOf, maxOf, and computeStats handle 150,000 solves without RangeError', () => {
  const n = 150_000;
  const nums = new Array(n);
  const solves = new Array(n);
  for (let i = 0; i < n; i++) {
    const t = 1000 + ((i * 7919) % 5000);
    nums[i] = t;
    solves[i] = { ms: t, rawMs: t, penalty: null };
  }
  nums[54321] = 412;
  nums[99999] = 9876;
  solves[54321].ms = 412;
  solves[54321].rawMs = 412;
  solves[99999].ms = 9876;
  solves[99999].rawMs = 9876;

  assert.strictEqual(minOf(nums), 412);
  assert.strictEqual(maxOf(nums), 9876);
  assert.strictEqual(minOf([]), Infinity);
  assert.strictEqual(maxOf([]), -Infinity);

  const stats = computeStats(solves);
  assert.strictEqual(stats.best, 412);
  assert.strictEqual(stats.worst, 9876);
  assert.strictEqual(stats.validCount, n);
});

test('statsPanelController defers rendering while statsPanel is hidden or collapsed and flushes on reveal', async () => {
  let tableWrites = 0;
  const statsPanel = makeFakeElement('section');
  statsPanel.hidden = true;
  const statsToggle = makeFakeElement('button');
  const statsTableContainer = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(val) {
      tableWrites += 1;
      this._html = val;
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };

  const restore = installGlobals({
    document: {
      getElementById: (id) => {
        if (id === 'statsPanel') return statsPanel;
        if (id === 'statsToggle') return statsToggle;
        if (id === 'stats-table-container') return statsTableContainer;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener() {}
    }
  });

  try {
    const appStore = {
      state: {
        currentPuzzle: '444',
        currentTrackId: 'parity',
        solveTarget: 'full',
        statsType: 'solve',
        statsCollapsed: false,
        advancedMode: false,
        sessions: [{
          id: 's4',
          name: '4x4 Session',
          puzzle: '444',
          target: 'full',
          solves: [{ ms: 42000, rawMs: 42000, at: 1000, scramble: "R U F" }]
        }],
        activeSessionId: 's4'
      },
      getActiveSession() { return this.state.sessions[0]; },
      saveSettings() {}
    };

    const ctrl = createStatsPanelController({ appStore, modalManager: null, solveReplayViewer: null });

    // Hidden statsPanel -> skipped and marked dirty
    ctrl.updateStatsTable();
    assert.strictEqual(tableWrites, 0);

    // Unhiding + flushIfDirty renders exactly once
    statsPanel.hidden = false;
    assert.strictEqual(await ctrl.flushIfDirty(), true);
    assert.strictEqual(tableWrites, 1);
    assert.strictEqual(ctrl.flushIfDirty(), false);

    // Collapsed statsPanel -> skipped until expanded via syncStatsPanel()
    appStore.state.statsCollapsed = true;
    ctrl.updateStatsTable();
    assert.strictEqual(tableWrites, 1);

    appStore.state.statsCollapsed = false;
    ctrl.syncStatsPanel();
    assert.strictEqual(tableWrites, 2);
  } finally {
    restore();
  }
});

test('sessionLogView defers collapsed subwidgets and prevents double-render on OLL mode switch', () => {
  const session = {
    id: 's3',
    name: '3x3 Main',
    puzzle: '333',
    target: 'full',
    solves: [
      { ms: 9000, rawMs: 9000, at: 1000, scramble: "R U R'" },
      { ms: 9500, rawMs: 9500, at: 2000, scramble: "F R U" },
      { ms: 8800, rawMs: 8800, at: 3000, scramble: "U R F" }
    ]
  };
  let externalNotifyEnabled = false;
  let renderCount = 0;

  let container;
  const appStore = {
    state: {
      currentPuzzle: '333',
      currentTrackId: 'pll',
      statsType: 'log',
      advancedMode: true,
      ollMode: 'full',
      pllMode: 'full',
      chartsStatsOpen: false,
      goalCoachOpen: false,
      cfopSummaryOpen: true,
      solveLogOpen: true,
      ollCasesStatsOpen: true,
      pllCasesStatsOpen: true,
      sessionLogPage: 1,
      sessionLogPageSize: 10,
      sessions: [session],
      activeSessionId: 's3'
    },
    getActiveSession: () => session,
    saveSettings() {},
    setOllMode(next) {
      this.state.ollMode = next;
      if (externalNotifyEnabled) {
        view.render(container);
      }
    }
  };

  const view = createSessionLogView({ appStore });

  let html = '';
  const listenersBySel = new Map();
  container = {
    get innerHTML() { return html; },
    set innerHTML(val) {
      renderCount += 1;
      html = String(val);
    },
    querySelector: () => null,
    querySelectorAll(sel) {
      if (sel === '[data-stats-collapse]') {
        return ['charts', 'goalCoach'].map(key => ({
          dataset: { statsCollapse: key },
          setAttribute() {},
          closest: () => ({
            dataset: { deferredBody: 'true' },
            classList: { toggle() {} }
          }),
          addEventListener(ev, fn) {
            listenersBySel.set(`collapse:${key}:${ev}`, fn);
          }
        }));
      }
      if (sel === '[data-oll-mode]') {
        return [{
          dataset: { ollMode: '2look' },
          addEventListener(ev, fn) {
            listenersBySel.set(`ollMode:${ev}`, fn);
          }
        }];
      }
      return [];
    }
  };

  // Initial render with chartsStatsOpen: false and goalCoachOpen: false must emit deferred shells
  view.render(container);
  assert.strictEqual(renderCount, 1);
  assert.ok(html.includes('data-stats-widget="charts" data-deferred-body="true"'));
  assert.ok(html.includes('data-stats-widget="goalCoach" data-deferred-body="true"'));
  assert.ok(!html.includes('Time Distribution'), 'Deferred collapsed charts must not generate SVG body');

  // Expanding a deferred collapsed subwidget re-renders to populate its full content
  listenersBySel.get('collapse:goalCoach:click')();
  assert.strictEqual(renderCount, 2);
  assert.strictEqual(appStore.state.goalCoachOpen, true);
  assert.ok(!html.includes('data-stats-widget="goalCoach" data-deferred-body="true"'));

  // Clicking data-oll-mode when appStore synchronously triggers external render must NOT double-render
  externalNotifyEnabled = true;
  listenersBySel.get('ollMode:click')({ stopPropagation() {} });
  assert.strictEqual(renderCount, 3, 'Expected single render when appStore triggers synchronous listener update');
});

test('casePickerController defers uncached 3x3 chip SVGs when settingsCollapsed is true and hydrates on expand', async () => {
  clearSvgCache();
  const casePickerEl = makeFakeElement('div');
  const settingsPanelEl = makeFakeElement('section');
  const settingsToggleEl = makeFakeElement('button');

  const restore = installGlobals({
    document: {
      createElement: (tag) => makeFakeElement(tag),
      querySelector: () => null,
      querySelectorAll: () => []
    }
  });

  try {
    const appStore = {
      state: {
        currentPuzzle: '333',
        currentTrackId: 'pll',
        solveTarget: 'full',
        mode: 'practice',
        settingsCollapsed: true,
        currentTagFilter: 'all',
        selectedCases: new Set(['T']),
        caseAppearances: {}
      },
      ensureTrackSelection() {},
      getCaseTag: () => 'none',
      saveSettings() {}
    };

    const picker = createCasePickerController({
      appStore,
      casePickerEl,
      settingsPanelEl,
      settingsToggleEl
    });

    picker.buildCasePicker();
    await new Promise(r => setTimeout(r, 20));

    const chips = casePickerEl.querySelectorAll('.case-chip');
    assert.ok(chips.length > 0);
    // While collapsed, uncached 3x3 SVG wraps must still be empty (deferred)
    assert.strictEqual(chips[0]._svgWrap.innerHTML, '');

    // Expanding settingsPanel triggers deferred SVG population
    appStore.state.settingsCollapsed = false;
    picker.syncSettingsPanel();
    await new Promise(r => setTimeout(r, 25));

    assert.ok(chips[0]._svgWrap.innerHTML.includes('<svg'), 'Expected SVG populated upon panel expansion');
  } finally {
    restore();
  }
});

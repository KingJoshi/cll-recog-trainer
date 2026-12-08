import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { AppStore } from '../src/state/appStore.js';
import { applySolvePenalty, normalizeSolvePenalty, getSolveTime } from '../src/services/solveStats.js';
import { createTimerController } from '../src/features/solve/timerController.js';
import { createSolveDetailModal } from '../src/features/modals/solveDetailModal.js';

function createMockElement(tagName = 'div', id = '') {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  return {
    tagName: tagName.toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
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
    blur() { this.blurred = true; },
    closest() { return null; },
    querySelector() { return null; }
  };
}

function createMockDoc(ids = []) {
  const byId = new Map();
  for (const id of ids) {
    byId.set(id, createMockElement('div', id));
  }
  return {
    byId,
    documentElement: {
      style: { setProperty() {}, removeProperty() {} },
      setAttribute() {},
      removeAttribute() {}
    },
    getElementById(id) { return byId.get(id) || null; },
    querySelector() { return null; },
    addEventListener() {}
  };
}

test('normalizeSolvePenalty and applySolvePenalty set, toggle, and clear +2/DNF accurately', () => {
  assert.strictEqual(normalizeSolvePenalty('+2'), '+2');
  assert.strictEqual(normalizeSolvePenalty(2), '+2');
  assert.strictEqual(normalizeSolvePenalty('DNF'), 'DNF');
  assert.strictEqual(normalizeSolvePenalty(-1), 'DNF');
  assert.strictEqual(normalizeSolvePenalty(null), null);

  const solve = { ms: 4320, rawMs: 2320, penalty: '+2', at: 1000 };
  // Clearing via OK (null, toggle: false)
  assert.strictEqual(applySolvePenalty(solve, null, { toggle: false, now: 2000 }), null);
  assert.strictEqual(solve.penalty, null);
  assert.strictEqual(solve.rawMs, 2320);
  assert.strictEqual(solve.ms, 2320);
  assert.strictEqual(solve.updatedAt, 2000);
  assert.strictEqual(getSolveTime(solve), 2320);

  // Toggling +2 on -> +2
  assert.strictEqual(applySolvePenalty(solve, '+2', { toggle: true, now: 3000 }), '+2');
  assert.strictEqual(solve.penalty, '+2');
  assert.strictEqual(solve.ms, 4320);
  assert.strictEqual(getSolveTime(solve), 4320);

  // Toggling +2 again -> null (removes +2)
  assert.strictEqual(applySolvePenalty(solve, '+2', { toggle: true, now: 4000 }), null);
  assert.strictEqual(solve.penalty, null);
  assert.strictEqual(solve.ms, 2320);

  // Switching to DNF preserves rawMs
  assert.strictEqual(applySolvePenalty(solve, 'DNF', { toggle: true, now: 5000 }), 'DNF');
  assert.strictEqual(solve.penalty, 'DNF');
  assert.strictEqual(solve.ms, 2320);
  assert.strictEqual(getSolveTime(solve), Infinity);

  // Legacy solve without rawMs and numeric penalty 2
  const legacy = { ms: 1850, penalty: 2 };
  assert.strictEqual(applySolvePenalty(legacy, null, { toggle: false, now: 6000 }), null);
  assert.strictEqual(legacy.rawMs, 1850);
  assert.strictEqual(legacy.ms, 1850);
  assert.strictEqual(legacy.penalty, null);
});

test('Timer pad OK / +2 / DNF buttons and toggleLastSolvePenalty clear and toggle +2 on the latest solve', () => {
  const prevDoc = globalThis.document;
  const mockDoc = createMockDoc([
    'solveSurface',
    'solveTimerPad',
    'solvePenaltyOkBtn',
    'solvePenaltyPlus2Btn',
    'solvePenaltyDnfBtn',
    'solveDeleteLastBtn'
  ]);
  globalThis.document = mockDoc;

  try {
    const store = new AppStore();
    const s1 = { uid: 's1', puzzle: '222', target: 'cll', rawMs: 1940, ms: 3940, penalty: '+2', at: 1000 };
    store.setSolves([s1]);
    store.state.lastSolve = s1;

    let panelRenders = 0;
    let statsUpdates = 0;
    const timerCtrl = createTimerController({
      appStore: store,
      solveReplayViewer: { open: () => {} },
      getSolvePanel: () => ({ renderSolvePanel() { panelRenders++; } }),
      getStatsCtrl: () => ({ updateStatsTable() { statsUpdates++; } })
    });

    // Click OK button -> removes +2
    const okBtn = mockDoc.getElementById('solvePenaltyOkBtn');
    okBtn.dispatchClick();
    assert.strictEqual(store.state.lastSolve.penalty, null);
    assert.strictEqual(store.state.lastSolve.ms, 1940);
    assert.strictEqual(store.getSolves()[0].penalty, null);
    assert.strictEqual(okBtn.blurred, true);
    assert.strictEqual(panelRenders, 1);
    assert.strictEqual(statsUpdates, 1);

    // Click +2 button -> adds +2, click again -> removes +2
    const p2Btn = mockDoc.getElementById('solvePenaltyPlus2Btn');
    p2Btn.dispatchClick();
    assert.strictEqual(store.state.lastSolve.penalty, '+2');
    assert.strictEqual(store.state.lastSolve.ms, 3940);

    timerCtrl.toggleLastSolvePenalty('+2');
    assert.strictEqual(store.state.lastSolve.penalty, null);
    assert.strictEqual(store.state.lastSolve.ms, 1940);

    // Click DNF button -> sets DNF, click OK -> clears DNF
    const dnfBtn = mockDoc.getElementById('solvePenaltyDnfBtn');
    dnfBtn.dispatchClick();
    assert.strictEqual(store.state.lastSolve.penalty, 'DNF');
    okBtn.dispatchClick();
    assert.strictEqual(store.state.lastSolve.penalty, null);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('SolveDetailModal OK / +2 / DNF buttons update any solve in history and refresh views', () => {
  const prevDoc = globalThis.document;
  const mockDoc = createMockDoc([
    'solveDetailModal',
    'solveModalTitle',
    'solveModalTime',
    'solveModalScramble',
    'solveModalDate',
    'solveModalNoteInput',
    'solveModalPenaltyOkBtn',
    'solveModalPenaltyPlus2Btn',
    'solveModalPenaltyDnfBtn'
  ]);
  globalThis.document = mockDoc;

  try {
    const store = new AppStore();
    const olderSolve = { uid: 'old-1', puzzle: '222', target: 'cll', rawMs: 2150, ms: 4150, penalty: '+2', at: 1000, scramble: "R U R' U'" };
    const latestSolve = { uid: 'new-2', puzzle: '222', target: 'cll', rawMs: 1800, ms: 1800, penalty: null, at: 2000, scramble: "F R U R' U' F'" };
    store.setSolves([olderSolve, latestSolve]);
    store.state.lastSolve = latestSolve;

    let panelRenders = 0;
    let statsUpdates = 0;
    let sessionSelectUpdates = 0;
    const modal = createSolveDetailModal({
      appStore: store,
      modalManager: { open() {}, close() {} },
      solveReplayViewer: { open() {} },
      getSolvePanel: () => ({ renderSolvePanel() { panelRenders++; } }),
      getStatsCtrl: () => ({ updateStatsTable() { statsUpdates++; } }),
      getSessionModal: () => ({ populateSessionSelect() { sessionSelectUpdates++; } })
    });

    modal.open(olderSolve, 1);

    const timeEl = mockDoc.getElementById('solveModalTime');
    const okBtn = mockDoc.getElementById('solveModalPenaltyOkBtn');
    const p2Btn = mockDoc.getElementById('solveModalPenaltyPlus2Btn');
    const dnfBtn = mockDoc.getElementById('solveModalPenaltyDnfBtn');

    assert.strictEqual(timeEl.textContent, '4.15 (+2)');
    assert.strictEqual(okBtn.getAttribute('aria-pressed'), 'false');
    assert.strictEqual(p2Btn.getAttribute('aria-pressed'), 'true');
    assert.strictEqual(p2Btn.classList.contains('active'), true);

    // Click OK -> removes +2 on the older solve
    okBtn.dispatchClick();
    assert.strictEqual(olderSolve.penalty, null);
    assert.strictEqual(olderSolve.ms, 2150);
    assert.strictEqual(timeEl.textContent, '2.15');
    assert.strictEqual(okBtn.getAttribute('aria-pressed'), 'true');
    assert.strictEqual(okBtn.classList.contains('active'), true);
    assert.strictEqual(p2Btn.getAttribute('aria-pressed'), 'false');
    assert.strictEqual(p2Btn.classList.contains('active'), false);
    assert.strictEqual(panelRenders, 1);
    assert.strictEqual(statsUpdates, 1);
    assert.strictEqual(sessionSelectUpdates, 1);

    // Toggle +2 on -> +2, then toggle +2 off -> OK
    p2Btn.dispatchClick();
    assert.strictEqual(olderSolve.penalty, '+2');
    assert.strictEqual(timeEl.textContent, '4.15 (+2)');
    p2Btn.dispatchClick();
    assert.strictEqual(olderSolve.penalty, null);
    assert.strictEqual(timeEl.textContent, '2.15');

    // Toggle DNF on -> DNF
    dnfBtn.dispatchClick();
    assert.strictEqual(olderSolve.penalty, 'DNF');
    assert.strictEqual(timeEl.textContent, 'DNF (2.15)');
    assert.strictEqual(dnfBtn.getAttribute('aria-pressed'), 'true');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('index.html includes timer-pad and solve-modal penalty action buttons', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of [
    'solveLastActions',
    'solvePenaltyOkBtn',
    'solvePenaltyPlus2Btn',
    'solvePenaltyDnfBtn',
    'solveDeleteLastBtn',
    'solveModalPenaltyOkBtn',
    'solveModalPenaltyPlus2Btn',
    'solveModalPenaltyDnfBtn'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing #${id} in index.html`);
  }
});

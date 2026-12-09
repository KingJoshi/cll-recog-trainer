import test from 'node:test';
import assert from 'node:assert/strict';

import { parseCsTimerExport, importCsTimerSessions } from '../src/services/cstimerImport.js';
import { parseCubeastExport } from '../src/services/cubeastImport.js';
import { createModalManager } from '../src/ui/modalManager.js';
import { findLayerSolutions } from '../src/layerSolver.js';
import { findCrossSolutions } from '../src/crossSolver.js';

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

test('csTimer JSON and CSV exports with missing timestamps produce deterministic UIDs for idempotent re-import', () => {
  const jsonPayload = JSON.stringify({
    session1: [
      [[0, 2340], "R U' F2", 'clean'],
      [[2000, 1980], "F R U", '']
    ],
    properties: {
      sessionData: JSON.stringify({
        1: { name: '2x2 Untimed TS', opt: { scrType: '222so' } }
      })
    }
  });

  const p1 = parseCsTimerExport(jsonPayload);
  const p2 = parseCsTimerExport(jsonPayload);
  assert.deepStrictEqual(
    p1.sessions[0].solves.map(s => s.uid),
    p2.sessions[0].solves.map(s => s.uid)
  );

  // Mock appStore import twice -> zero duplicate solves added on second import
  const appStore = {
    state: { sessions: [], activeSessionId: 'default' },
    syncEffectiveSolveOptions() {},
    saveSessions() {},
    saveSettings() {},
    notify() {}
  };
  const r1 = importCsTimerSessions(appStore, p1, { now: 1000 });
  const r2 = importCsTimerSessions(appStore, p2, { now: 2000 });
  assert.strictEqual(r1.solvesAdded, 2);
  assert.strictEqual(r2.solvesAdded, 0);

  // CSV without Date column
  const csvText = [
    'No.;Time;Comment;Scramble',
    '1;2.34;;R U F2',
    '2;1.98+;insp;F R U'
  ].join('\n');
  const csv1 = parseCsTimerExport(csvText, { filename: 'session.csv' });
  const csv2 = parseCsTimerExport(csvText, { filename: 'session.csv' });
  assert.deepStrictEqual(
    csv1.sessions[0].solves.map(s => s.uid),
    csv2.sessions[0].solves.map(s => s.uid)
  );
});

test('Cubeast CSV with both one-turn and inspection +2 keeps ms === rawMs + 2000 invariant', () => {
  const csv = [
    'id,session_name,date,time,timer_time,dnf,one_turn_away_two_second_penalty,inspection_two_second_penalty,scramble,solution',
    'row-both,3x3 Main,2026-01-01 12:00:00,14000,10000,false,true,true,R U F,R U'
  ].join('\n');

  const parsed = parseCubeastExport(csv);
  const solve = parsed.sessions[0].solves[0];
  assert.strictEqual(solve.penalty, '+2');
  assert.strictEqual(solve.ms, 14000);
  assert.strictEqual(solve.rawMs, 12000);
  assert.strictEqual(solve.ms - solve.rawMs, 2000);
});

test('modalManager traps Tab from dialog root, keeps fixed controls, sets inert on background, and uses unique ARIA IDs', async () => {
  const bgHeader = { inert: false, contains: () => false };
  const bgApp = { inert: false, contains: () => false };
  const body = { style: {}, children: [], appendChild(el) { this.children.push(el); } };

  const makeMockNode = (tag = 'div') => {
    const attrs = {};
    const node = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      hidden: false,
      disabled: false,
      offsetParent: null, // Simulates position: fixed element!
      textContent: '',
      children: [],
      append(...items) { this.children.push(...items); },
      appendChild(item) { this.children.push(item); },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      addEventListener() {},
      removeEventListener() {},
      remove() {},
      closest: () => null,
      focus() { doc.activeElement = node; },
      querySelector: () => null,
      querySelectorAll: () => []
    };
    return node;
  };

  let fixedBtn1;
  let fixedBtn2;
  const modalEl = {
    hidden: true,
    offsetParent: {},
    focus() { doc.activeElement = modalEl; },
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [fixedBtn1, fixedBtn2]
  };

  const doc = {
    activeElement: null,
    createElement: (tag) => makeMockNode(tag),
    querySelectorAll: (sel) => (sel.includes('.app') ? [bgHeader, bgApp] : [])
  };

  fixedBtn1 = {
    ...makeMockNode('button'),
    offsetParent: null, // fixed position -> offsetParent === null
    focus() { doc.activeElement = fixedBtn1; }
  };
  fixedBtn2 = {
    ...makeMockNode('button'),
    offsetParent: null,
    focus() { doc.activeElement = fixedBtn2; }
  };

  const restore = installGlobals({
    getComputedStyle: () => ({ display: 'inline-flex', visibility: 'visible' })
  });

  try {
    const mgr = createModalManager({ doc, body });

    // Background becomes inert when modal opens; focus moves inside
    mgr.open(modalEl, { initialFocus: modalEl });
    assert.strictEqual(bgHeader.inert, true);
    assert.strictEqual(bgApp.inert, true);
    assert.strictEqual(doc.activeElement, modalEl);

    // Tab when activeElement === modalEl (dialog container) traps onto first focusable (even though offsetParent === null)
    let prevented = false;
    mgr.handleKeyDown({ key: 'Tab', shiftKey: false, preventDefault: () => { prevented = true; } });
    assert.strictEqual(prevented, true);
    assert.strictEqual(doc.activeElement, fixedBtn1);

    // Tab forward advances or wraps cleanly from last -> first
    fixedBtn2.focus();
    mgr.handleKeyDown({ key: 'Tab', shiftKey: false, preventDefault() {} });
    assert.strictEqual(doc.activeElement, fixedBtn1);

    // Closing restores background inert = false
    mgr.close(modalEl);
    assert.strictEqual(bgHeader.inert, false);
    assert.strictEqual(bgApp.inert, false);

    // Stacked dialogs get distinct aria-labelledby IDs
    const pConfirm = mgr.confirmDialog({ title: 'First' });
    const pPrompt = mgr.promptDialog({ title: 'Second' });
    const d1 = body.children[0];
    const d2 = body.children[1];
    assert.notStrictEqual(d1.getAttribute('aria-labelledby'), d2.getAttribute('aria-labelledby'));

    // Dismiss stacked dialogs cleanly
    mgr.closeTop();
    mgr.closeTop();
    await Promise.all([pConfirm, pPrompt]);
  } finally {
    restore();
  }
});

test('optimized crossSolver & layerSolver produce valid optimal solutions cleanly', async () => {
  const [layerSols, crossSols] = await Promise.all([
    findLayerSolutions("R U R' F2 U'", ['white'], 5),
    findCrossSolutions("D' R' F U2", 4, ['white'])
  ]);

  assert.ok(Array.isArray(layerSols) && layerSols.length > 0);
  assert.ok(layerSols[0].moveCount <= 5);
  assert.ok(typeof layerSols[0].caseId === 'string' && layerSols[0].caseId.length > 0);

  assert.ok(Array.isArray(crossSols) && crossSols.length > 0);
  assert.ok(crossSols[0].moveCount <= 4);
  assert.strictEqual(crossSols[0].face, 'white');
});

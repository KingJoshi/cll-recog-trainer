import test from 'node:test';
import assert from 'node:assert/strict';

import { StackmatTimerManager } from '../src/stackmatTimer.js';
import { GanTimerManager } from '../src/ganTimer.js';
import { SmartCubeManager } from '../src/smartCube.js';
import { AlgDrillView } from '../src/features/practice/algDrillView.js';
import { PracticeView } from '../src/practiceView.js';
import { parseMoveToken, ScrambleTracker } from '../src/scrambleTracker.js';
import { createTimerController } from '../src/features/solve/timerController.js';
import { AppStore } from '../src/state/appStore.js';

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

test('StackmatTimerManager & GanTimerManager abort in-flight connect() cleanly on disconnect()', async () => {
  // Part A: Stackmat aborts during pending getUserMedia and stops returned tracks without attaching audio
  let resolveMic;
  let trackStopped = false;
  let audioCtxCreated = false;
  const mgr = new StackmatTimerManager({
    navigatorObj: {
      mediaDevices: {
        getUserMedia: () => new Promise(resolve => { resolveMic = resolve; })
      }
    },
    audioContextFactory: class FakeAudioCtx {
      constructor() {
        audioCtxCreated = true;
      }
      close() { return Promise.resolve(); }
    }
  });

  const stackConnPromise = mgr.connect();
  assert.strictEqual(mgr.status, 'connecting');
  mgr.disconnect({ manual: true });
  assert.strictEqual(mgr.status, 'disconnected');

  resolveMic({
    getAudioTracks: () => [{ stop: () => { trackStopped = true; } }],
    getTracks: () => [{ stop: () => { trackStopped = true; } }]
  });
  await stackConnPromise;
  assert.strictEqual(mgr.status, 'disconnected');
  assert.strictEqual(trackStopped, true);
  assert.strictEqual(audioCtxCreated, false);

  // Part B: GanTimerManager aborts during pending connectGanTimer() and disconnects late conn without subscribing
  let resolveGan;
  let ganDisconnected = false;
  let ganSubscribed = false;
  const ganMgr = new GanTimerManager({
    connectGanTimerFn: () => new Promise(resolve => { resolveGan = resolve; })
  });

  const ganConnPromise = ganMgr.connect();
  assert.strictEqual(ganMgr.status, 'connecting');
  await Promise.resolve();
  ganMgr.disconnect();
  assert.strictEqual(ganMgr.status, 'disconnected');

  resolveGan({
    device: { name: 'GAN Timer', addEventListener() {} },
    disconnect: () => { ganDisconnected = true; return Promise.resolve(); },
    events$: {
      subscribe: () => {
        ganSubscribed = true;
        return { unsubscribe() {} };
      }
    }
  });
  await ganConnPromise;
  assert.strictEqual(ganMgr.status, 'disconnected');
  assert.strictEqual(ganDisconnected, true);
  assert.strictEqual(ganSubscribed, false);
});

test('SmartCubeManager guards async setScramble, virtual input typing, and BLE stream error/complete', async () => {
  let streamHandlers = null;
  let connDisconnected = false;
  let activeEl = { tagName: 'BODY', isContentEditable: false };

  const restore = installGlobals({
    document: {
      get activeElement() { return activeEl; }
    }
  });

  try {
    // 1. Virtual cube ignores moves when focus is inside an <input> / <textarea>
    const scVirtual = new SmartCubeManager();
    scVirtual.status = 'connected';
    scVirtual.isVirtual = true;
    const movesSeen = [];
    scVirtual.addEventListener('move', (e) => movesSeen.push(e.detail.move));

    activeEl = { tagName: 'INPUT', isContentEditable: false };
    scVirtual._onAlgLeaf({ latestAlgLeaf: { toString: () => 'R' }, timeStamp: 100 });
    activeEl = { tagName: 'DIV', isContentEditable: true };
    scVirtual._onAlgLeaf({ latestAlgLeaf: { toString: () => 'U' }, timeStamp: 120 });
    assert.strictEqual(movesSeen.length, 0);

    activeEl = { tagName: 'BODY', isContentEditable: false };
    scVirtual._onAlgLeaf({ latestAlgLeaf: { toString: () => 'F' }, timeStamp: 140 });
    assert.deepStrictEqual(movesSeen, ['F']);

    // 2. Async setScramble clears stale currentPattern & solvedPatterns immediately
    const sc = new SmartCubeManager();
    sc.currentPattern = { stale: true };
    sc.solvedPatterns = [{ isIdentical: () => true }];
    // Calling setScramble for an uncached puzzle clears stale pattern before awaiting puzzle load
    const setPromise = sc.setScramble("R U", '444');
    assert.strictEqual(sc.currentPattern, null);
    assert.deepStrictEqual(sc.solvedPatterns, []);
    await setPromise;

    // 3. BLE events$ stream error & complete trigger disconnect cleanly (even mid-connect or connected)
    const scBle = new SmartCubeManager({
      connectSmartCubeFn: async () => ({
        deviceName: 'Test Cube',
        events$: {
          subscribe: (handlers) => {
            streamHandlers = handlers;
            return { unsubscribe() {} };
          }
        },
        disconnect: async () => { connDisconnected = true; }
      })
    });
    await scBle.connect();
    assert.strictEqual(scBle.status, 'connected');
    assert.strictEqual(typeof streamHandlers?.error, 'function');
    assert.strictEqual(typeof streamHandlers?.complete, 'function');

    streamHandlers.complete();
    assert.strictEqual(scBle.status, 'disconnected');

    await scBle.connect();
    assert.strictEqual(scBle.status, 'connected');
    streamHandlers.error(new Error('GATT lost'));
    assert.strictEqual(scBle.status, 'disconnected');
    scBle.disconnect();
    assert.strictEqual(connDisconnected, false); // Already cleaned up by _onDisconnect
  } finally {
    restore();
  }
});

test('AlgDrillView completeManualRep ignores calls during done and setup phases', () => {
  const view = new AlgDrillView({
    container: { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] },
    appStore: { state: { currentPuzzle: '222', currentTrackId: 'cll' } }
  });
  view.currentCase = { id: 'H1', shortName: 'H1' };
  view.currentAlg = "R U R' U R U2 R'";

  try {
    // Calling during setup must NOT record a rep
    view.phase = 'setup';
    view.execStartedAt = 100;
    view.completeManualRep(250);
    assert.strictEqual(view.repHistory.length, 0);

    // Executing normal rep records exactly 1 rep and moves to 'done'
    view.phase = 'alg';
    view.execStartedAt = 100;
    view.completeManualRep(450);
    assert.strictEqual(view.repHistory.length, 1);
    assert.strictEqual(view.phase, 'done');

    // Calling again during 480ms 'done' window must NOT record a duplicate rep
    view.completeManualRep(460);
    assert.strictEqual(view.repHistory.length, 1);
  } finally {
    view.deactivate();
  }
});

test('PracticeView guards verifyCasualGuess without currentCase and invalidates in-flight sprint on finishSprint', async () => {
  const container = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  let resolveSprintScramble;
  const pv = new PracticeView({
    container,
    onGenerateScramble: () => new Promise(resolve => { resolveSprintScramble = resolve; }),
    onApplyScrambleToDisplay() {}
  });
  pv.currentCase = null;
  pv.guessCase = 'H1';
  pv.answered = false;

  // Should silently no-op instead of penalizing streak / rendering Incorrect
  pv.verifyCasualGuess();
  assert.strictEqual(pv.answered, false);

  // Sprint finish bumps _gen so late advanceSprintScramble resolution does not overwrite state
  pv.practiceMode = 'timed';
  pv.sprintRunning = true;
  pv.sprintSession = { durationMs: 60_000, startedAt: Date.now() - 1000, attempts: 0, correct: 0, wrong: 0, perGroup: {} };
  const advancePromise = pv.advanceSprintScramble();
  pv.finishSprint();
  assert.strictEqual(pv.sprintRunning, false);

  resolveSprintScramble({ scramble: "R U", caseObj: { id: 'U1', name: 'U1' } });
  await advancePromise;
  assert.strictEqual(pv.currentCase, null, 'Late sprint scramble must not assign currentCase after finishSprint');
});

test('parseMoveToken and ScrambleTracker support WCA wide moves (Rw/Uw) and slice moves (M/E/S)', () => {
  assert.deepStrictEqual(parseMoveToken('Rw'), { face: 'r', amount: 1, raw: 'Rw' });
  assert.deepStrictEqual(parseMoveToken("Uw'"), { face: 'u', amount: 3, raw: "Uw'" });
  assert.deepStrictEqual(parseMoveToken('M2'), { face: 'M', amount: 2, raw: 'M2' });
  assert.deepStrictEqual(parseMoveToken("E'"), { face: 'E', amount: 3, raw: "E'" });
  assert.deepStrictEqual(parseMoveToken('S'), { face: 'S', amount: 1, raw: 'S' });
  // Lowercase wide notation still works identically
  assert.deepStrictEqual(parseMoveToken('u2'), { face: 'u', amount: 2, raw: 'u2' });

  const tracker = new ScrambleTracker("Rw U2 M'");
  assert.strictEqual(tracker.moves.length, 3);
  tracker.applyMove('Rw');
  // Rw (x rotation) shifts user U onto physical hardware F
  tracker.applyMove('F2');
  tracker.applyMove("M'");
  assert.strictEqual(tracker.isComplete(), true);
});

test('TimerController clears inspection interval on 17s DNF and ignores pointerup while Spacebar-armed', () => {
  const docListeners = new Map();
  const overlay = {
    hidden: true,
    className: '',
    classList: {
      add() {},
      remove() {}
    },
    addEventListener() {}
  };
  const overlayTime = { textContent: '' };
  const overlayHint = { textContent: '' };
  const timerPad = {
    classList: { add() {}, remove() {}, contains: () => false },
    addEventListener() {}
  };

  let fakeNow = 1000;
  const intervals = new Map();
  let nextTimerId = 1;
  let clearedCount = 0;

  const restore = installGlobals({
    HTMLElement: class HTMLElement {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    performance: { now: () => fakeNow },
    setInterval: (fn) => {
      const id = nextTimerId++;
      intervals.set(id, fn);
      return id;
    },
    clearInterval: (id) => {
      if (intervals.delete(id)) clearedCount += 1;
    },
    document: {
      activeElement: null,
      documentElement: { style: { setProperty() {} }, dataset: {} },
      getElementById: (id) => {
        if (id === 'solveSurface' || id === 'solveTimerPad') return timerPad;
        if (id === 'solveOverlay') return overlay;
        if (id === 'solveOverlayTime') return overlayTime;
        if (id === 'solveOverlayHint') return overlayHint;
        return null;
      },
      querySelector: () => null,
      addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, []);
        docListeners.get(ev).push(fn);
      }
    }
  });

  let ctrl;
  try {
    const appStore = new AppStore();
    appStore.state.mode = 'solve';
    appStore.state.currentPuzzle = '333';
    appStore.state.solveTarget = 'full';
    appStore.state.solveInspection = true;
    appStore.state.inspectionAudioMode = 'off';

    ctrl = createTimerController({
      appStore,
      solveReplayViewer: null,
      nowFn: () => fakeNow
    });

    // Part A: Inspection interval clears automatically once 17s DNF threshold passes
    ctrl.onSolveKeyDown({ code: 'Space', repeat: false, preventDefault() {} });
    assert.strictEqual(ctrl.getSolveState(), 'inspecting');
    assert.strictEqual(intervals.size, 1);

    const [intervalFn] = [...intervals.values()];
    fakeNow = 19_500; // > 17s elapsed
    intervalFn();
    assert.strictEqual(overlayTime.textContent, 'DNF');
    assert.strictEqual(intervals.size, 0, 'Inspection interval must clear after entering DNF');
    assert.ok(clearedCount >= 1);
    ctrl.cancelSolve();

    // Part B: Accidental pointerup while armed via Spacebar must NOT start the solve
    appStore.state.solveInspection = false;
    ctrl.onSolveKeyDown({ code: 'Space', repeat: false, preventDefault() {} });
    assert.strictEqual(ctrl.getSolveState(), 'armed');

    for (const fn of (docListeners.get('pointerup') || [])) {
      fn({ pointerId: 1 });
    }
    assert.strictEqual(ctrl.getSolveState(), 'armed', 'pointerup should not launch a Spacebar-armed solve');
    ctrl.cancelSolve();
  } finally {
    ctrl?.cancelSolve();
    restore();
  }
});

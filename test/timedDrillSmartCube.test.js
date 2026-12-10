import test from 'node:test';
import assert from 'node:assert/strict';

import { AppStore } from '../src/state/appStore.js';
import { smartCube, getSolvedPatterns } from '../src/smartCube.js';
import { createTimerController, isInstantTimedDrillMode } from '../src/features/solve/timerController.js';
import { initTwoByTwoAnalyzer } from '../src/twoByTwoAnalyzer.js';
import { conjugateTokensToHardwareMoves, formatMove } from '../src/scrambleTracker.js';

test('isInstantTimedDrillMode matches timed-drill case/step drills and excludes full solve and timer-drill', () => {
  assert.strictEqual(
    isInstantTimedDrillMode({ mode: 'practice', trainSubMode: 'timed-drill', solveTarget: 'cll' }),
    true
  );
  assert.strictEqual(
    isInstantTimedDrillMode({ mode: 'practice', trainSubMode: 'timed-drill', solveTarget: 'pll' }),
    true
  );
  assert.strictEqual(
    isInstantTimedDrillMode({ mode: 'practice', trainSubMode: 'timed-drill', solveTarget: 'timer-drill' }),
    false
  );
  assert.strictEqual(
    isInstantTimedDrillMode({ mode: 'solve', trainSubMode: 'timed-drill', solveTarget: 'full' }),
    false
  );
  assert.strictEqual(
    isInstantTimedDrillMode({ mode: 'practice', trainSubMode: 'recog', solveTarget: 'cll' }),
    false
  );
  assert.strictEqual(
    isInstantTimedDrillMode({ mode: 'study', trainSubMode: 'timed-drill', solveTarget: 'cll' }),
    false
  );
});

test('2x2 CLL Timed Drill starts immediately on scramble completion, folds pre-move recog into Recog, and stops immediately on solved', async () => {
  await initTwoByTwoAnalyzer();
  await getSolvedPatterns('222');

  const prevStatus = smartCube.status;
  const prevName = smartCube.deviceName;
  const prevPattern = smartCube.currentPattern;
  const prevSolvedPatterns = smartCube.solvedPatterns;
  const prevHwScramble = smartCube.currentHardwareScramble;
  const prevPerfNow = performance.now;

  let nowMs = 10000;
  performance.now = () => nowMs;
  smartCube.status = 'connected';
  smartCube.deviceName = 'TestMoYu222';

  let stage = 'scrambling';
  const scUi = {
    getSmartCubeStage: () => stage,
    setSmartCubeStage: (next) => { stage = next; },
    updateSmartCubeIndicator: () => {},
    clearScrambleCorrectionDelay: () => {},
    resetScrambleTracker: () => {},
    renderSmartScrambleAssistant: () => {}
  };

  const store = new AppStore();
  store.state.mode = 'practice';
  store.state.trainSubMode = 'timed-drill';
  store.state.currentPuzzle = '222';
  store.state.currentTrackId = 'cll';
  store.state.solveTarget = 'cll';
  store.state.currentCaseId = 'T1';
  store.state.solveInspection = false;
  store.state.postSolveCooldownSec = 3;

  const scramble = "z2 U R U2 R' U' R U' R' U'";
  store.state.currentSolveScramble = scramble;
  store.state.scrambleMoves = scramble;
  store.state.scramble = scramble;

  const timerCtrl = createTimerController({
    appStore: store,
    solveReplayViewer: { open: () => {} },
    getSmartCubeUi: () => scUi,
    nowFn: () => nowMs
  });

  try {
    await smartCube.setScramble(scramble, '222');
    assert.strictEqual(smartCube.isCubeSolved(), false);

    // 1. Instant start right after scramble completion (no inspection)
    stage = 'solving';
    timerCtrl.startSolveImmediatelyFromScramble();
    assert.strictEqual(timerCtrl.getSolveState(), 'running');
    assert.strictEqual(timerCtrl.isTimerDriven(), false);

    // 2. Pre-first-move gyro rotation at t=10400 must be ignored so it doesn't shorten recog
    nowMs = 10400;
    assert.strictEqual(timerCtrl.recordSmartRotation('y'), null);
    assert.strictEqual(timerCtrl.getTrackedMoveCount(), 0);

    // 3. User recognizes CLL for 850ms, then executes: U (pre-AUF) + R U R' U R U2 R' + U' (post-AUF) under z2
    const scrTokens = scramble.split(/\s+/);
    const scrHw = conjugateTokensToHardwareMoves(scrTokens, { is2x2: true });
    const solTokens = ['z2', 'U', 'R', 'U', "R'", 'U', 'R', 'U2', "R'", "U'"];
    const solHw = conjugateTokensToHardwareMoves(solTokens, {
      is2x2: true,
      initialSensor222Map: scrHw.finalSensor222Map
    });

    let solvedDuringMoves = false;
    for (let i = 0; i < solHw.moves.length; i++) {
      nowMs = 10850 + i * 150;
      const mv = formatMove(solHw.moves[i].face, solHw.moves[i].amount);
      const res = smartCube.handleMove(mv, nowMs);
      timerCtrl.recordRunningMove(mv, false);
      if (i < solHw.moves.length - 1) {
        assert.strictEqual(res.isSolved, false);
      } else {
        assert.strictEqual(res.isSolved, true);
        solvedDuringMoves = true;
        timerCtrl.handleSmartCubeSolved();
      }
    }

    assert.strictEqual(solvedDuringMoves, true);
    assert.strictEqual(timerCtrl.getSolveState(), 'idle');

    const last = store.state.lastSolve;
    assert.ok(last);
    assert.strictEqual(last.pickupMs, undefined);
    assert.strictEqual(last.putdownMs, undefined);
    assert.strictEqual(last.inspectionMs, undefined);
    assert.strictEqual(last.rawMs, 2050);
    assert.strictEqual(last.ms, 2050);
    assert.strictEqual(last.penalty, null);
    assert.ok(last.twoByTwo);
    assert.strictEqual(last.twoByTwo.cllCase?.id, 'S1');
    assert.strictEqual(last.twoByTwo.layerColor, 'White');
    assert.strictEqual(last.twoByTwo.cllCase?.recogMs, 1000);
    assert.strictEqual(last.twoByTwo.cllCase?.execMs, 900);
    assert.strictEqual(last.twoByTwo.aufSummary?.ms, 150);

    // 4. Next rep starts immediately within 1000ms even with 3s post-solve cooldown configured
    nowMs += 1000;
    assert.strictEqual(timerCtrl.isInPostSolveCooldown(), true);
    await smartCube.setScramble(scramble, '222');
    timerCtrl.startSolveImmediatelyFromScramble();
    assert.strictEqual(timerCtrl.getSolveState(), 'running');
    assert.strictEqual(timerCtrl.isInPostSolveCooldown(), false);
  } finally {
    timerCtrl.cancelSolve();
    performance.now = prevPerfNow;
    smartCube.status = prevStatus;
    smartCube.deviceName = prevName;
    smartCube.currentPattern = prevPattern;
    smartCube.solvedPatterns = prevSolvedPatterns;
    smartCube.currentHardwareScramble = prevHwScramble;
  }
});

test('Spacebar start in CLL Timed Drill with Smart Cube connected auto-stops on solved without pickup/putdown', async () => {
  await getSolvedPatterns('222');

  const prevStatus = smartCube.status;
  const prevName = smartCube.deviceName;
  const prevPattern = smartCube.currentPattern;
  const prevSolvedPatterns = smartCube.solvedPatterns;
  const prevHwScramble = smartCube.currentHardwareScramble;
  const prevPerfNow = performance.now;

  let nowMs = 50000;
  performance.now = () => nowMs;
  smartCube.status = 'connected';
  smartCube.deviceName = 'TestMoYu222';

  let stage = 'ready';
  const scUi = {
    getSmartCubeStage: () => stage,
    setSmartCubeStage: (next) => { stage = next; },
    updateSmartCubeIndicator: () => {},
    clearScrambleCorrectionDelay: () => {},
    resetScrambleTracker: () => {},
    renderSmartScrambleAssistant: () => {}
  };

  const store = new AppStore();
  store.state.mode = 'practice';
  store.state.trainSubMode = 'timed-drill';
  store.state.currentPuzzle = '222';
  store.state.currentTrackId = 'cll';
  store.state.solveTarget = 'cll';
  store.state.currentCaseId = 'T1';
  store.state.solveInspection = false;
  store.state.currentSolveScramble = "R U R' U'";

  const timerCtrl = createTimerController({
    appStore: store,
    solveReplayViewer: { open: () => {} },
    getSmartCubeUi: () => scUi,
    nowFn: () => nowMs
  });

  try {
    await smartCube.setScramble("R U R' U'", '222');
    timerCtrl.armSolve();
    assert.strictEqual(timerCtrl.getSolveState(), 'armed');

    nowMs = 50200;
    timerCtrl.onSolveKeyUp({ code: 'Space', preventDefault: () => {} });
    assert.strictEqual(timerCtrl.getSolveState(), 'running');
    assert.strictEqual(timerCtrl.isTimerDriven(), false);

    const solveMoves = ['U', 'R', "U'", "R'"];
    for (let i = 0; i < solveMoves.length; i++) {
      nowMs = 50800 + i * 150;
      const res = smartCube.handleMove(solveMoves[i], nowMs);
      timerCtrl.recordRunningMove(solveMoves[i], false);
      if (res.isSolved) timerCtrl.handleSmartCubeSolved();
    }

    assert.strictEqual(timerCtrl.getSolveState(), 'idle');
    const last = store.state.lastSolve;
    assert.ok(last);
    assert.strictEqual(last.pickupMs, undefined);
    assert.strictEqual(last.putdownMs, undefined);
    assert.strictEqual(last.rawMs, 1050);
  } finally {
    timerCtrl.cancelSolve();
    performance.now = prevPerfNow;
    smartCube.status = prevStatus;
    smartCube.deviceName = prevName;
    smartCube.currentPattern = prevPattern;
    smartCube.solvedPatterns = prevSolvedPatterns;
    smartCube.currentHardwareScramble = prevHwScramble;
  }
});

test('Session timingMode enforces Spacebar/Timer vs Smart Cube auto-start', async () => {
  await getSolvedPatterns('222');

  const prevStatus = smartCube.status;
  const prevName = smartCube.deviceName;
  const prevPattern = smartCube.currentPattern;
  const prevSolvedPatterns = smartCube.solvedPatterns;
  const prevHwScramble = smartCube.currentHardwareScramble;
  const prevPerfNow = performance.now;

  let nowMs = 60000;
  performance.now = () => nowMs;
  smartCube.status = 'connected';
  smartCube.deviceName = 'TestMoYu222';

  let stage = 'ready';
  const scUi = {
    getSmartCubeStage: () => stage,
    setSmartCubeStage: (next) => { stage = next; },
    updateSmartCubeIndicator: () => {},
    clearScrambleCorrectionDelay: () => {},
    resetScrambleTracker: () => {},
    renderSmartScrambleAssistant: () => {}
  };

  const store = new AppStore();
  store.state.mode = 'solve';
  store.state.currentPuzzle = '222';
  store.state.solveTarget = 'full';
  store.state.solveInspection = false;

  const timerCtrl = createTimerController({
    appStore: store,
    solveReplayViewer: { open: () => {} },
    getSmartCubeUi: () => scUi,
    nowFn: () => nowMs
  });

  try {
    // 1. No Timer ("cube") session blocks Spacebar arming when Smart Cube is connected
    const sess = store.getActiveSession();
    sess.timingMode = 'cube';
    timerCtrl.armSolve();
    assert.strictEqual(timerCtrl.getSolveState(), 'idle', 'No Timer session must block Spacebar arming with Smart Cube connected');

    // 2. With Timer ("timer") session allows Spacebar arming and records pickupMs + timingMode: "timer"
    sess.timingMode = 'timer';
    await smartCube.setScramble("R U R' U'", '222');
    timerCtrl.armSolve();
    assert.strictEqual(timerCtrl.getSolveState(), 'armed');

    nowMs = 60150;
    timerCtrl.onSolveKeyUp({ code: 'Space', preventDefault: () => {} });
    assert.strictEqual(timerCtrl.getSolveState(), 'running');
    assert.strictEqual(timerCtrl.isTimerDriven(), true);

    nowMs = 60400; // 250ms pickup
    timerCtrl.recordRunningMove('U', false);
    nowMs = 61000;
    timerCtrl.stopSolve(false);

    assert.strictEqual(store.state.lastSolve.timingMode, 'timer');
    assert.strictEqual(store.state.lastSolve.pickupMs, 250);
  } finally {
    timerCtrl.cancelSolve();
    performance.now = prevPerfNow;
    smartCube.status = prevStatus;
    smartCube.deviceName = prevName;
    smartCube.currentPattern = prevPattern;
    smartCube.solvedPatterns = prevSolvedPatterns;
    smartCube.currentHardwareScramble = prevHwScramble;
  }
});

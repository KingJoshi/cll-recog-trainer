import test from "node:test";
import assert from "node:assert/strict";
import { AppStore } from "../src/state/appStore.js";
import { mergeSessionLists, resolveSessionForTarget } from "../src/state/sessionStore.js";
import { computeSessionDelta, applySessionDeltas } from "../src/services/syncDeltaLog.js";
import { mergeSyncPayloads } from "../src/services/syncMerge.js";
import { getSessionDevices } from "../src/features/solve/sessionDevices.js";
import { createTimerController } from "../src/features/solve/timerController.js";
import { createSmartCubeController } from "../src/features/bluetooth/smartCubeController.js";
import { createGanTimerController } from "../src/features/bluetooth/ganTimerController.js";
import { createStackmatTimerController } from "../src/features/bluetooth/stackmatTimerController.js";
import { stackmatTimer } from "../src/stackmatTimer.js";
import { smartCube } from "../src/smartCube.js";
import { ganTimer } from "../src/ganTimer.js";

test("all five setups route only the selected inputs even when both devices are connected", t => {
  const appStore = new AppStore();
  const state = appStore.state;
  Object.assign(state, { mode: "solve", solveTarget: "full", solveInspection: false, currentPuzzle: "333" });
  const timer = createTimerController({ appStore, getSmartCubeUi: () => cube });
  const cube = createSmartCubeController({ appStore, getTimerCtrl: () => timer });
  createGanTimerController({ appStore, getTimerCtrl: () => timer, getSmartCubeCtrl: () => cube });
  state.experimentalFeatures = { stackmatG5: true };
  createStackmatTimerController({ appStore, getTimerCtrl: () => timer, getSmartCubeCtrl: () => cube });
  const prevCube = smartCube.status;
  const prevTimer = ganTimer.status;
  const prevMat = stackmatTimer.status;
  t.after(() => {
    smartCube.status = prevCube;
    ganTimer.status = prevTimer;
    stackmatTimer.status = prevMat;
    timer.cancelSolve();
  });
  let now = 10000;
  t.mock.method(performance, "now", () => now);
  // An unrelated, unsolved smart cube must never penalize a plain-cube solve.
  t.mock.method(smartCube, "evaluateFinishState", () => appStore.getActiveSession().inputMode.startsWith("plain") ? "DNF" : "solved");
  const space = { code: "Space", key: " ", preventDefault() {} };
  const move = (move, isSolved = false) => smartCube.dispatchEvent(new CustomEvent("move", { detail: { move, isSolved } }));
  const signal = (state, device = ganTimer) => device.dispatchEvent(new CustomEvent("timerstate", { detail: { state, ts: now, recordedMs: 3400 } }));
  smartCube.status = ganTimer.status = stackmatTimer.status = "connected";

  for (const inputMode of ["plain-space", "plain-hardware", "smart-space", "smart-hardware", "smart-auto"]) {
    const smart = inputMode.startsWith("smart");
    const auto = inputMode === "smart-auto";
    const hardware = inputMode.endsWith("hardware");
    const timingMode = auto ? "cube" : "timer";
    const session = { id: inputMode, puzzle: "333", target: "full", inputMode, timingMode, solves: [] };
    state.sessions.push(session);
    state.activeSessionId = session.id;
    cube.setSmartCubeStage(smart ? "ready" : "needs_reset");
    now += 10000;
    if (hardware || auto) {
      timer.onSolveKeyDown(space);
      timer.onSolveKeyUp(space);
      assert.equal(timer.getSolveState(), "idle", inputMode);
    }
    signal("RUNNING");
    assert.equal(timer.getSolveState(), hardware ? "running" : "idle", inputMode);
    if (!hardware && !auto) {
      timer.onSolveKeyDown(space);
      timer.onSolveKeyUp(space);
    }
    now += 250;
    move("R");
    assert.equal(timer.getSolveState(), "running", inputMode);
    assert.equal(timer.getTrackedMoveCount(), smart ? 1 : 0, inputMode);
    if (hardware || auto) timer.onSolveKeyDown(space);
    else signal("STOPPED");
    signal("STOPPED", stackmatTimer);
    assert.equal(timer.getSolveState(), "running", inputMode);
    now += 2900;
    move("R'", true);
    assert.equal(timer.getSolveState(), auto ? "idle" : "running", inputMode);
    now += 250;
    if (hardware) signal("STOPPED");
    else if (!auto) timer.onSolveKeyDown(space);
    assert.equal(session.solves.length, 1, inputMode);
    const [solve] = session.solves;
    assert.equal(solve.timingMode, timingMode);
    assert.equal(solve.inputSource, auto ? "Smart Cube" : hardware ? "GAN Smart Timer" : "Spacebar");
    assert.equal(solve.moves?.length || 0, smart ? 2 : 0);
    assert.equal(solve.rawMs, auto ? 2900 : 3400);
    assert.notEqual(solve.penalty, "DNF", inputMode);
    if (smart && !auto) assert.deepEqual([solve.pickupMs, solve.cubeMs, solve.putdownMs], [250, 2900, 250]);
  }

  state.activeSessionId = "plain-hardware";
  now += 10000;
  signal("RUNNING", stackmatTimer);
  signal("STOPPED");
  assert.equal(timer.getSolveState(), "running");
  now += 3400;
  signal("STOPPED", stackmatTimer);
  assert.equal(state.lastSolve.inputSource, "Stackmat G5");
  assert.equal(state.lastSolve.rawMs, 3400);
});

test("session inputs survive local merge, Drive merge and deltas without changing timing history", () => {
  const old = { id: "desk", puzzle: "333", target: "full", name: "Desk", timingMode: "timer", updatedAt: 1, solves: [] };
  const next = { ...old, inputMode: "plain-space", updatedAt: 2 };
  const payload = session => ({ schemaVersion: 1, updatedAt: session.updatedAt, settings: {}, sessions: [session] });
  const delta = computeSessionDelta(old, next);
  assert.equal(applySessionDeltas(old, [delta]).inputMode, "plain-space");
  for (const [a,b] of [[old,next],[next,old]]) {
    assert.equal(mergeSessionLists([a], [b])[0].inputMode, "plain-space");
    assert.equal(mergeSyncPayloads(payload(a), payload(b)).merged.sessions[0].inputMode, "plain-space");
  }
  const invalid = { ...old, timingMode: "cube", inputMode: "plain-space" };
  assert.equal(mergeSessionLists([invalid])[0].inputMode, undefined);
  assert.equal(getSessionDevices(invalid).cube, "smart");
  const hardware = { ...old, id: "mat", inputMode: "plain-hardware", lastUsedAt: 100 };
  const desk = list => resolveSessionForTarget(list, hardware.id, "333", "full", {
    timingMode: "timer", inputMode: "plain-space"
  });
  assert.equal(desk([hardware, next]).session.id, next.id);
  assert.equal(desk([hardware]).session.inputMode, "plain-space");
});

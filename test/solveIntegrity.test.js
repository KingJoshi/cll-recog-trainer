import test from "node:test";
import assert from "node:assert/strict";
import { reconcileSession, resolveSessionForTarget, getEffectiveSessionTimingMode } from "../src/state/sessionStore.js";
import { captureSolve, buildSolveRecord } from "../src/features/solve/solveRecord.js";

const a = { uid: "a", at: 1, ms: 5000 };
const b = { uid: "b", at: 2, ms: 6000 };
const session = (...solves) => ({ id: "session", solves });

test("a concurrent append preserves the penalty and a different field on the same solve", () => {
  const local = session({ ...a, ms: 7000, penalty: "+2" });
  const disk = session({ ...a, comment: "PLL skip" }, b);
  const expected = [{ ...local.solves[0], comment: "PLL skip" }, b];
  for (const [first, second] of [[local, disk], [disk, local]]) {
    assert.deepEqual(reconcileSession(session(a), first, second).solves, expected);
  }
});

test("deletion wins over a stale edit without losing a concurrent append", () => {
  const edit = session({ ...a, penalty: "DNF" }, b);
  for (const [local, disk] of [[session(), edit], [edit, session()]]) {
    assert.deepEqual(reconcileSession(session(a), local, disk).solves, [b]);
  }
});

test("disconnected implicit drills use timer, explicit cube sessions stay separate", () => {
  const drill = { ...session(), puzzle: "222", target: "cll" };
  assert.equal(getEffectiveSessionTimingMode(drill, false), "timer");
  assert.equal(getEffectiveSessionTimingMode(drill, true), "cube");
  drill.timingMode = "cube";
  assert.equal(getEffectiveSessionTimingMode(drill, false), "cube");
  const resolve = list => resolveSessionForTarget(list, drill.id, "222", "cll", { timingMode: "timer" });
  const manual = resolve([drill]);
  assert.equal(manual.action, "created");
  assert.equal(manual.session.timingMode, "timer");
  assert.equal(resolve([drill, manual.session]).session, manual.session);
  assert.equal(drill.timingMode, "cube");
});

test("solve context freezes session, target, case and actual input at start", () => {
  for (const source of ["Touch", "Mouse", "Spacebar", "GAN Smart Timer", "Stackmat", "Smart Cube"]) {
    const state = { activeSessionId: "first", currentPuzzle: "222", solveTarget: "cll", currentCaseId: "T1", scramble: "R U" };
    const context = captureSolve(state, {
      fromSmartCube: source === "Smart Cube",
      timerDriven: source === "Stackmat" || source === "GAN Smart Timer", timerSource: source
    });
    Object.assign(state, { activeSessionId: "other", currentCaseId: "T2", solveTarget: "full", scramble: "F" });
    const solve = buildSolveRecord(context, { rawMs: 1045.2 });
    assert.equal(context.sessionId, "first");
    assert.equal(solve.target, "cll");
    assert.equal(solve.id, "T1");
    assert.equal(solve.scramble, "R U");
    assert.equal(solve.inputSource, source);
    assert.equal(solve.timingMode, source === "Smart Cube" ? "cube" : "timer");
  }
});

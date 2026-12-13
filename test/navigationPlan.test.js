import test from "node:test";
import assert from "node:assert/strict";
import { planNavigation } from "../src/ui/navigationPlan.js";

test("entering timed drills prefers a studied track, restoration honors the saved target", () => {
  const state = Object.freeze({ currentPuzzle: "222", mode: "practice", trainSubMode: "timed-drill", currentTrackId: "cll", solveTarget: "layer" });
  assert.equal(planNavigation(state, { preferTrack: true }).solveTarget, "cll");
  assert.equal(planNavigation(state).solveTarget, "layer");
  assert.equal(planNavigation({ ...state, solveTarget: "full" }).solveTarget, "cll");
  assert.equal(planNavigation({ ...state, mode: "solve" }).solveTarget, "full");
});

test("algorithm drills normalize an incompatible track before rendering", () => {
  const plan = planNavigation({ currentPuzzle: "222", mode: "practice", trainSubMode: "alg-drill", currentTrackId: "face" });
  assert.notEqual(plan.currentTrackId, "face");
});

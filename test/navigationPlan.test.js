import test from "node:test";
import assert from "node:assert/strict";
import { planNavigation, puzzleOptionsFor } from "../src/ui/navigationPlan.js";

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

test("event picker honors visible events, active puzzle and experimental settings", () => {
  const state = {
    experimentalFeatures: { extraPuzzles: false, customEvents: false },
    visibleEvents: ["555", "pyram", "222"],
    currentPuzzle: "333oh",
    customEvents: [{ id: "custom_one", name: "One Look" }]
  };
  assert.deepEqual(puzzleOptionsFor(state).map(item => item.label), ["2x2", "3x3 OH", "5x5"]);
  const experimental = { ...state, experimentalFeatures: { extraPuzzles: true, customEvents: true } };
  assert.deepEqual(puzzleOptionsFor(experimental).map(item => item.label),
    ["2x2", "3x3 OH", "5x5", "Pyraminx β", "One Look β"]);
  assert.deepEqual(puzzleOptionsFor({ visibleEvents: ["pyram"] }).map(item => item.id),
    ["222", "333", "333oh", "444", "555"]);
});

import test from "node:test";
import assert from "node:assert/strict";

import {
  TOTAL_LAYER_CASES,
  EXPLORER_GROUP_TABS,
  renderTopBottomMapSvg as svgRenderTopBottom,
  renderRFaceSideSvg as svgRenderRFace,
  renderBottomOutcomeSvg,
  parseSetupAndAlg
} from "../src/features/study/firstLayerSvgDiagrams.js";
import {
  FIRST_FACE_EXAMPLES as ffExamples,
  renderFirstFaceStudyHtml as ffRenderHtml,
  bindFirstFaceStudyEvents as ffBindEvents,
  teardownFirstFace3d,
  syncFirstFaceSpeed
} from "../src/features/study/firstFaceStudyView.js";
import {
  getGridCardAlgMode,
  teardownGrid3d,
  teardownFirstLayerExplorer3d as ctrlTeardown,
  syncFirstLayerExplorerSpeed as ctrlSyncSpeed,
  mountFirstLayerExplorer3d as ctrlMountExplorer3d
} from "../src/features/study/firstLayer3dController.js";
import {
  FIRST_FACE_EXAMPLES,
  renderTopBottomMapSvg,
  renderRFaceSideSvg,
  renderFirstFaceStudyHtml,
  bindFirstFaceStudyEvents,
  createFirstLayerExplorerState,
  renderFirstLayerStudyHtml,
  teardownFirstLayerExplorer3d,
  syncFirstLayerExplorerSpeed,
  mountFirstLayerExplorer3d,
  bindFirstLayerStudyEvents
} from "../src/features/study/firstLayerExplorer.js";
import { FIRST_LAYER_BAR_PURE_CASES } from "../src/data/firstLayerBottomData.js";

test("firstLayerExplorer re-exports identical references from its decomposed submodules", () => {
  assert.equal(FIRST_FACE_EXAMPLES, ffExamples);
  assert.equal(renderTopBottomMapSvg, svgRenderTopBottom);
  assert.equal(renderRFaceSideSvg, svgRenderRFace);
  assert.equal(renderFirstFaceStudyHtml, ffRenderHtml);
  assert.equal(bindFirstFaceStudyEvents, ffBindEvents);
  assert.equal(teardownFirstLayerExplorer3d, ctrlTeardown);
  assert.equal(syncFirstLayerExplorerSpeed, ctrlSyncSpeed);
  assert.equal(mountFirstLayerExplorer3d, ctrlMountExplorer3d);
  assert.equal(typeof bindFirstLayerStudyEvents, "function");
});

test("firstLayerSvgDiagrams renders valid SVGs and parses setup + algorithm moves", () => {
  assert.ok(TOTAL_LAYER_CASES >= 100);
  assert.equal(EXPLORER_GROUP_TABS.length, 3);
  const sample = FIRST_LAYER_BAR_PURE_CASES[0];
  assert.ok(renderTopBottomMapSvg(sample).includes("<svg"));
  assert.ok(renderRFaceSideSvg(sample).includes("<svg"));
  assert.ok(renderBottomOutcomeSvg("solved").includes("<svg"));
  assert.ok(renderBottomOutcomeSvg("bar").includes("<svg"));
  assert.ok(renderBottomOutcomeSvg("diag").includes("<svg"));

  const parsed = parseSetupAndAlg("R U'", "U R'");
  assert.equal(parsed.setupMoves[0], "z2");
  assert.ok(parsed.algMoves.length >= 2);
  assert.equal(parsed.combinedMoves.length, parsed.setupMoves.length + parsed.algMoves.length);
});

test("firstFaceStudyView and firstLayer3dController render cleanly and teardown safely without DOM", () => {
  const ffHtml = renderFirstFaceStudyHtml();
  assert.ok(ffHtml.includes("1st Face vs. 1st Layer"));
  assert.ok(ffHtml.includes("6 Essential 1st Face Patterns"));

  assert.doesNotThrow(() => {
    teardownFirstFace3d();
    teardownGrid3d();
    teardownFirstLayerExplorer3d();
    syncFirstFaceSpeed(1.5);
    syncFirstLayerExplorerSpeed(1.5);
  });
  assert.equal(getGridCardAlgMode("nonexistent"), null);

  const state = createFirstLayerExplorerState();
  assert.equal(state.subTab, "quiz");
  const quizHtml = renderFirstLayerStudyHtml(state, 1);
  assert.ok(quizHtml.includes("flb-case-card"));

  state.subTab = "explorer";
  const expHtml = renderFirstLayerStudyHtml(state, 1);
  assert.ok(expHtml.includes("flbDetail3dWrap"));

  state.subTab = "guide";
  const guideHtml = renderFirstLayerStudyHtml(state, 1);
  assert.ok(guideHtml.includes("flb-guide-sim-btn"));
});

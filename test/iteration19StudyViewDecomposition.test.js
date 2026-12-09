import test from "node:test";
import assert from "node:assert/strict";

import { renderStudyGuideViewHtml } from "../src/features/study/studyGuideRenderer.js";
import {
  TWO_LOOK_PLL_STUDY_IDS as twoSidedPllIds,
  renderTwoSidedViewHtml,
  createStudyTwoSidedController
} from "../src/features/study/studyTwoSidedView.js";
import { createStudyMiniPlayer } from "../src/features/study/studyMiniPlayer.js";
import {
  StudyView,
  TWO_LOOK_PLL_STUDY_IDS,
  TWO_LOOK_OLL_STUDY_IDS
} from "../src/studyView.js";
import { getTrack } from "../src/data/algRegistry.js";

test("studyView preserves exact TWO_LOOK exports and delegates guide/twosided/miniplayer cleanly", () => {
  assert.equal(TWO_LOOK_PLL_STUDY_IDS, twoSidedPllIds);
  assert.equal(TWO_LOOK_OLL_STUDY_IDS.size, 10);

  const guideHtml = renderStudyGuideViewHtml({
    currentPuzzle: "333",
    currentTrackId: "cross",
    track: getTrack("333", "cross")
  });
  assert.ok(guideHtml.includes("Edge Orientation"));

  const bldGuide = renderStudyGuideViewHtml({
    currentPuzzle: "333bf",
    currentTrackId: "bld-edges",
    track: getTrack("333bf", "bld-edges")
  });
  assert.ok(bldGuide.includes("<") && bldGuide.length > 100);

  const sv = new StudyView({
    container: { innerHTML: "", querySelectorAll: () => [], querySelector: () => null },
    getSelectedCaseIds: () => new Set(),
    getAlwaysWhiteBottom: () => true,
    getShowReflection: () => true
  });

  const pllTrack = getTrack("333", "pll");
  const pll2Sided = renderTwoSidedViewHtml({
    currentPuzzle: "333",
    currentTrackId: "pll",
    track: pllTrack,
    getPllMode: () => "2look",
    getOllMode: () => "full",
    renderGroupFilterBar: () => "",
    getGroupedSections: () => [],
    getTrackBaseCases: () => []
  });
  assert.ok(pll2Sided.includes("2-Look · 6 Cases"));

  assert.equal(sv.activeDisplay3d, null);
  assert.doesNotThrow(() => {
    sv.syncPlaybackSpeed(1.5);
    sv.applyReflection();
    sv.deactivate();
  });
});

test("createStudyTwoSidedController and createStudyMiniPlayer initialize and tear down safely in non-DOM mode", () => {
  const twoSided = createStudyTwoSidedController({
    getContainer: () => null,
    getCurrentPuzzle: () => "333",
    getCurrentTrackId: () => "pll",
    getRenderToken: () => 1
  });
  assert.equal(twoSided.state.gen, 0);
  twoSided.teardown();
  assert.equal(twoSided.state.gen, 1);

  const mini = createStudyMiniPlayer({
    getContainer: () => null,
    getCurrentPuzzle: () => "222",
    getCurrentTrackId: () => "cll",
    getRenderToken: () => 1
  });
  assert.equal(mini.getActiveDisplay3d(), null);
  const sentinel = { player: { tempoScale: 1 } };
  mini.setActiveDisplay3d(sentinel);
  assert.equal(mini.getActiveDisplay3d(), sentinel);
  mini.syncSpeed(1.25);
  assert.equal(sentinel.player.tempoScale, 1.25);
  mini.teardown();
  assert.equal(mini.getActiveDisplay3d(), null);
});

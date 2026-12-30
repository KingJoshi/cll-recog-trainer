// Navigation scramble generation, case-selection application, and Timer Drill presets

import { PUZZLES, getTrack } from '../data/algRegistry.js';
import { buildFtoCaseScramble } from '../data/ftoData.js';
import { caseById, isTimerViewMode } from '../state/appStore.js';
import {
  generateWcaScrambleForPuzzle,
  chooseWeightedCaseId,
  buildCaseScramble,
  applyTrainingBottomOrientation,
  describeTrainingBottomOrientation,
  stripSolveCubeRotations
} from '../services/scrambleService.js';

export const TIMER_DRILL_PRESETS = {
  "righty": {
    id: "righty",
    name: "Righty",
    scramble: "U R U' R'",
    solution: "R U R' U'",
    display: "U R U' R'",
    moves: "U R U' R' R U R' U'",
    expectedMoves: 4
  },
  "lefty": {
    id: "lefty",
    name: "Lefty",
    scramble: "U' L' U L",
    solution: "L' U' L U",
    display: "U' L' U L",
    moves: "U' L' U L L' U' L U",
    expectedMoves: 4
  },
  "inv-righty": {
    id: "inv-righty",
    name: "Inverse Righty",
    scramble: "R U R' U'",
    solution: "U R U' R'",
    display: "R U R' U'",
    moves: "R U R' U' U R U' R'",
    expectedMoves: 4
  },
  "sledge": {
    id: "sledge",
    name: "Sledgehammer",
    scramble: "F R' F' R",
    solution: "R' F R F'",
    display: "F R' F' R",
    moves: "F R' F' R R' F R F'",
    expectedMoves: 4
  },
  "hedge": {
    id: "hedge",
    name: "Hedgeslammer",
    scramble: "R' F R F'",
    solution: "F R' F' R",
    display: "R' F R F'",
    moves: "R' F R F' F R' F' R",
    expectedMoves: 4
  }
};

// The same triggers on an FTO. Every turn keeps its place in the list, so that one setting serves all puzzles.
const FTO_TIMER_DRILL_PRESETS = {
  "righty": { id: "righty", name: "Righty", scramble: "U R U' R'", solution: "R U R' U'" },
  "lefty": { id: "lefty", name: "Lefty", scramble: "U' L' U L", solution: "L' U' L U" },
  "inv-righty": { id: "inv-righty", name: "Inverse Righty", scramble: "R U R' U'", solution: "U R U' R'" },
  "sledge": { id: "sledge", name: "Sledge", scramble: "L R' L' R", solution: "R' L R L'" },
  "hedge": { id: "hedge", name: "Hedge", scramble: "B' R B R'", solution: "R B' R' B" }
};
for (const preset of Object.values(FTO_TIMER_DRILL_PRESETS)) {
  preset.display = preset.scramble;
  preset.moves = `${preset.scramble} ${preset.solution}`;
  preset.expectedMoves = 4;
}

export function getTimerDrillPresets(puzzle) {
  return puzzle === "fto" ? FTO_TIMER_DRILL_PRESETS : TIMER_DRILL_PRESETS;
}

export function resolveTimerDrillPreset(key, puzzle = null) {
  if (puzzle === "fto") {
    return FTO_TIMER_DRILL_PRESETS[key === "lefty-inv" ? "lefty" : key] || FTO_TIMER_DRILL_PRESETS["righty"];
  }
  if (key && TIMER_DRILL_PRESETS[key]) return TIMER_DRILL_PRESETS[key];
  if (key === "lefty-inv") return TIMER_DRILL_PRESETS["lefty"];
  return TIMER_DRILL_PRESETS["righty"];
}

export function createNavScrambleOrchestrator({
  appStore,
  cubeStage,
  casePickerCtrl,
  solveScrambleSubtext = null,
  getSolvePanelView = () => null,
  getSolverWidgets = () => null,
  getStatsCtrl = () => null,
  updateSolveOrientationLabel = () => {}
} = {}) {
  let scrambleGenToken = 0;

  function invalidateScrambleGeneration() {
    return ++scrambleGenToken;
  }

  function getSrsWeightOpts(trackId) {
    const s = appStore.state;
    const puzzleStats = s.stats?.[s.currentPuzzle]?.[trackId];
    const recogStats = puzzleStats || (s.currentPuzzle === "222" && trackId === "cll" ? s.stats : null);
    return {
      caseTags: s.caseTags || null,
      recogStats: recogStats || null
    };
  }

  /** An active case of the track, preferring cases that were shown less or missed more. */
  function chooseTrackCase(track) {
    const s = appStore.state;
    const active = track.cases.filter(c => s.selectedCases.has(c.id));
    const pool = active.length > 0 ? active : track.cases;
    const id = chooseWeightedCaseId(pool.map(c => c.id), s.caseAppearances, appStore.getSolves(), getSrsWeightOpts(track.id));
    appStore.saveCaseAppearances();
    return track.caseById.get(id) || pool[0];
  }

  function applyFtoCaseScramble(caseObj) {
    const s = appStore.state;
    const scramble = buildFtoCaseScramble(caseObj, { allowAUF: s.allowAUF });
    s.currentCaseId = caseObj.id;
    s.currentCaseScramble = scramble;
    s.scramble = scramble;
    s.scrambleMoves = scramble;
    cubeStage?.applyScrambleToDisplay?.(scramble, { view: caseObj });
    return scramble;
  }

  function applyCaseSelectionScramble(caseObj, scr, subtext = null, orientText = null) {
    const s = appStore.state;
    const solvePanel = getSolvePanelView();
    const is333 = s.currentPuzzle === "333" || s.currentPuzzle === "333oh";
    const is222Case = s.currentPuzzle === "222" && ["lbl", "cll", "eg1", "eg2", "ortega"].includes(s.currentTrackId);
    const displayScr = (is333 || is222Case)
      ? applyTrainingBottomOrientation(scr, s.trainingBottomFaces)
      : scr;
    s.currentCaseId = caseObj.id;
    s.currentCaseScramble = scr;
    s.scramble = displayScr;
    cubeStage?.applyScrambleToDisplay?.(displayScr);
    if (isTimerViewMode(s)) {
      solvePanel?.updateSolveScrambleDisplay?.(displayScr);
      s.scrambleMoves = scr;
      if (solveScrambleSubtext && subtext) {
        solveScrambleSubtext.hidden = false;
        solveScrambleSubtext.textContent = subtext;
      }
      updateSolveOrientationLabel(orientText || describeTrainingBottomOrientation(displayScr, s.solveTarget));
      if (is333) getSolverWidgets()?.updateCrossSolutions?.(scr);
    } else {
      s.scrambleMoves = scr;
    }
  }

  /** Fetch an async WCA scramble and ignore stale resolutions after rapid puzzle/mode switches. */
  function requestAsyncWcaScramble(token, expectedPuzzle, expectedTimerActive, onExtraUpdate = null) {
    const s = appStore.state;
    const expectedMode = s.mode;
    const expectedSubMode = s.trainSubMode;
    const solvePanel = getSolvePanelView();
    const scrTextEl = typeof document !== "undefined" ? document.getElementById("solveScrambleText") : null;
    if (expectedTimerActive && scrTextEl) {
      scrTextEl.textContent = "Generating scramble...";
    }
    let fallback = false;
    generateWcaScrambleForPuzzle(expectedPuzzle, () => { fallback = true; }).then(wcaScr => {
      if (
        token !== scrambleGenToken ||
        appStore.state.currentPuzzle !== expectedPuzzle ||
        appStore.state.mode !== expectedMode ||
        appStore.state.trainSubMode !== expectedSubMode
      ) return;
      setPracticeNotice(fallback);
      const finalScr = expectedMode === "solve" ? stripSolveCubeRotations(wcaScr, expectedPuzzle) : wcaScr;
      cubeStage?.applyScrambleToDisplay?.(finalScr);
      if (expectedTimerActive) {
        solvePanel?.updateSolveScrambleDisplay?.(finalScr, { fallback });
        updateSolveOrientationLabel();
        onExtraUpdate?.(finalScr);
      } else {
        s.scramble = finalScr;
        s.scrambleMoves = finalScr;
        s.currentSolveScramble = finalScr;
        s.currentCaseId = null;
      }
    });
  }

  function setPracticeNotice(visible) {
    const notice = typeof document !== "undefined" && document.getElementById("practiceScrambleNotice");
    if (notice) notice.hidden = !visible;
  }

  function regenerateScramble() {
    setPracticeNotice(false);
    const token = ++scrambleGenToken;
    const s = appStore.state;
    const expectedPuzzle = s.currentPuzzle;
    const timerActive = isTimerViewMode(s);
    const solvePanel = getSolvePanelView();
    const widgets = getSolverWidgets();
    const hasCases = s.selectedCases.size > 0;

    if (s.mode === "solve") {
      s.solveTarget = "full";
      s.currentCaseId = null;
      s.currentCaseScramble = null;
    }

    if (solveScrambleSubtext) {
      solveScrambleSubtext.hidden = true;
      solveScrambleSubtext.textContent = "";
    }
    updateSolveOrientationLabel();
    solvePanel?.renderTimerDrillBanner?.();

    if (timerActive && s.solveTarget === "timer-drill") {
      const preset = resolveTimerDrillPreset(s.timerDrillPreset, s.currentPuzzle);
      s.timerDrillPreset = preset.id;
      s.currentCaseId = null;
      s.currentCaseScramble = preset.solution;
      cubeStage?.applyScrambleToDisplay?.(preset.scramble);
      solvePanel?.updateSolveScrambleDisplay?.(preset.scramble);
      updateSolveOrientationLabel("(4-move scramble → reverse to solve)");
      if (solveScrambleSubtext) {
        solveScrambleSubtext.hidden = false;
        solveScrambleSubtext.textContent = `Timer Drill (${preset.name}): Scramble ${preset.scramble} → Reverse to solve: ${preset.solution}`;
      }
      getStatsCtrl()?.updateStatsTable?.();
      return;
    }

    if (s.currentPuzzle === "fto") {
      const trackId = timerActive ? s.solveTarget : s.currentTrackId;
      const track = getTrack("fto", trackId);
      if (!track?.cases?.length) {
        requestAsyncWcaScramble(token, expectedPuzzle, timerActive);
      } else {
        if (s.currentTrackId !== trackId) {
          s.currentTrackId = trackId;
          appStore.loadTrackSelection("fto", trackId);
          casePickerCtrl?.buildCasePicker?.();
          casePickerCtrl?.renderSelection?.();
        }
        const caseObj = chooseTrackCase(track);
        const scramble = applyFtoCaseScramble(caseObj);
        if (timerActive) {
          solvePanel?.updateSolveScrambleDisplay?.(scramble);
          updateSolveOrientationLabel(describeTrainingBottomOrientation(scramble, s.solveTarget));
          if (solveScrambleSubtext) {
            solveScrambleSubtext.hidden = false;
            solveScrambleSubtext.textContent = `${track.shortName}: ${caseObj.name} (${caseObj.group})`;
          }
        }
      }
      getStatsCtrl()?.updateStatsTable?.();
      return;
    }

    if (s.currentPuzzle === "333" || s.currentPuzzle === "333oh") {
      if (timerActive && ["pll", "oll", "f2l", "coll", "cmll", "wv"].includes(s.solveTarget)) {
        const track = getTrack(s.currentPuzzle, s.solveTarget);
        if (track && track.cases.length > 0) {
          if (s.currentTrackId !== s.solveTarget) {
            s.currentTrackId = s.solveTarget;
            appStore.loadTrackSelection(s.currentPuzzle, s.solveTarget);
          }
          const active = track.cases.filter(c => s.selectedCases.has(c.id));
          const pool = active.length > 0 ? active : track.cases;
          const c = pool[Math.floor(Math.random() * pool.length)];
          const labelPrefixMap = { pll: "PLL Case", oll: "OLL Case", f2l: "F2L Case", coll: "COLL Case", cmll: "CMLL Case", wv: "WV Case" };
          const labelPrefix = labelPrefixMap[s.solveTarget] || "Case";
          const labelName = s.solveTarget === "pll" ? c.name : c.id;
          applyCaseSelectionScramble(c, c.setup, `${labelPrefix}: ${labelName} (${c.group})`);
          getStatsCtrl()?.updateStatsTable?.();
          return;
        }
      }

      if (!timerActive) {
        const track = getTrack(s.currentPuzzle, s.currentTrackId);
        if (track && track.cases.length > 0) {
          const active = track.cases.filter(c => s.selectedCases.has(c.id));
          const pool = active.length > 0 ? active : track.cases;
          const c = pool[Math.floor(Math.random() * pool.length)];
          applyCaseSelectionScramble(c, c.setup || c.scramble);
          getStatsCtrl()?.updateStatsTable?.();
          return;
        }
      }

      requestAsyncWcaScramble(token, expectedPuzzle, timerActive, (wcaScr) => {
        widgets?.updateCrossSolutions?.(wcaScr);
      });
      getStatsCtrl()?.updateStatsTable?.();
      return;
    }

    if (s.currentPuzzle === "444" || s.currentPuzzle === "555") {
      const pLabel = s.currentPuzzle === "444" ? "4x4" : "5x5";
      if ((timerActive && s.solveTarget === "parity") || (!timerActive && hasCases)) {
        const track = getTrack(s.currentPuzzle, "parity");
        if (track && track.cases.length > 0) {
          if (timerActive && s.currentTrackId !== "parity") {
            s.currentTrackId = "parity";
            appStore.loadTrackSelection(s.currentPuzzle, "parity");
          }
          const active = track.cases.filter(c => s.selectedCases.has(c.id));
          const pool = active.length > 0 ? active : track.cases;
          const c = pool[Math.floor(Math.random() * pool.length)];
          const scr = (c.scrambles && c.scrambles.length > 0)
            ? c.scrambles[Math.floor(Math.random() * c.scrambles.length)]
            : (c.setup || c.scramble);
          applyCaseSelectionScramble(c, scr, timerActive ? `${pLabel} Parity Case: ${c.name} (${c.group})` : null);
        }
      } else {
        requestAsyncWcaScramble(token, expectedPuzzle, timerActive);
      }
      getStatsCtrl()?.updateStatsTable?.();
      return;
    }

    const activePDef = PUZZLES[expectedPuzzle];
    if (activePDef?.solveOnly || activePDef?.hideSimulate) {
      if (activePDef.isCustomEvent && (!activePDef.wcaEvent || activePDef.wcaEvent === "none")) {
        s.scramble = "";
        s.scrambleMoves = "";
        s.currentSolveScramble = "";
        s.currentCaseId = null;
        cubeStage?.applyScrambleToDisplay?.("");
        solvePanel?.updateSolveScrambleDisplay?.("No scramble (Timer only)");
        updateSolveOrientationLabel("");
      } else {
        updateSolveOrientationLabel(s.mode === "solve" ? "" : "(WCA orientation)");
        requestAsyncWcaScramble(token, expectedPuzzle, timerActive);
      }
      getStatsCtrl()?.updateStatsTable?.();
      return;
    }

    // 2x2x2
    const is222CaseTarget = timerActive && ["lbl", "cll", "eg1", "eg2"].includes(s.solveTarget);
    if (timerActive && !is222CaseTarget) {
      if (s.solveTarget === "face") widgets?.setLayerSolutionMode?.("face");
      else if (s.solveTarget === "layer") widgets?.setLayerSolutionMode?.("layer");
      requestAsyncWcaScramble(token, "222", true, (wcaScr) => {
        widgets?.updateLayerSolutions?.(wcaScr);
      });
      getStatsCtrl()?.updateStatsTable?.();
      return;
    }

    if (timerActive && is222CaseTarget) {
      const targetTrack = getTrack("222", s.solveTarget);
      if (s.currentTrackId !== s.solveTarget && targetTrack) {
        s.currentTrackId = s.solveTarget;
        appStore.loadTrackSelection("222", s.solveTarget);
        casePickerCtrl?.buildCasePicker?.();
        casePickerCtrl?.renderSelection?.();
      }
      const activeCases = targetTrack?.cases?.filter(c => s.selectedCases.has(c.id)) || [];
      const pool = activeCases.length > 0 ? activeCases : (targetTrack?.cases || []);
      if (pool.length > 0) {
        const chosenId = chooseWeightedCaseId(pool.map(c => c.id), s.caseAppearances, appStore.getSolves(), getSrsWeightOpts(s.solveTarget));
        appStore.saveCaseAppearances();
        const caseObj = (chosenId && targetTrack.caseById.get(chosenId)) || pool[0];
        const res = buildCaseScramble({
          caseObj,
          alwaysWhiteBottom: s.alwaysWhiteBottom,
          trainingBottomFaces: s.trainingBottomFaces,
          allowAUF: s.allowAUF,
          isStudy: false
        });
        s.currentCaseId = caseObj.id;
        s.currentCaseScramble = res.selectedScramble;
        s.scramble = res.scramble;
        cubeStage?.applyScrambleToDisplay?.(s.scramble);
        solvePanel?.updateSolveScrambleDisplay?.(s.scramble);
        s.scrambleMoves = res.scrambleMoves;
        updateSolveOrientationLabel(describeTrainingBottomOrientation(s.scramble, s.solveTarget));
        if (solveScrambleSubtext) {
          solveScrambleSubtext.hidden = false;
          solveScrambleSubtext.textContent = caseObj.shortName || caseObj.name || caseObj.id;
        }
        widgets?.updateLayerSolutions?.(s.scrambleMoves);
      }
      getStatsCtrl()?.updateStatsTable?.();
      return;
    }

    if (hasCases) {
      const ids = [...s.selectedCases];
      const chosenId = chooseWeightedCaseId(ids, s.caseAppearances, appStore.getSolves(), getSrsWeightOpts(s.currentTrackId));
      appStore.saveCaseAppearances();
      const track = getTrack(s.currentPuzzle, s.currentTrackId);
      const caseObj = chosenId ? (track?.caseById?.get(chosenId) || caseById.get(chosenId)) : null;
      const res = buildCaseScramble({
        caseObj,
        alwaysWhiteBottom: s.alwaysWhiteBottom,
        trainingBottomFaces: s.trainingBottomFaces,
        allowAUF: s.allowAUF,
        isStudy: s.mode === "study"
      });
      s.currentCaseId = caseObj?.id || null;
      s.currentCaseScramble = res.selectedScramble;
      s.scramble = res.scramble;
      cubeStage?.applyScrambleToDisplay?.(s.scramble);
      s.scrambleMoves = res.scrambleMoves;
    } else {
      s.currentCaseId = null;
      s.currentCaseScramble = null;
      s.scramble = "";
      s.scrambleMoves = "";
      s.currentSolveScramble = "";
      cubeStage?.applyScrambleToDisplay?.("");
      solvePanel?.updateSolveScrambleDisplay?.("");
    }

    if (s.mode === "study") {
      cubeStage?.resetCubeOrientation?.();
    }
    getStatsCtrl()?.updateStatsTable?.();
  }

  async function generatePracticeScramble(trackId = appStore.state.currentTrackId) {
    const token = ++scrambleGenToken;
    const s = appStore.state;
    const track = getTrack(s.currentPuzzle, trackId);

    if (s.currentPuzzle === "fto" && track?.cases?.length) {
      const caseObj = chooseTrackCase(track);
      const scramble = applyFtoCaseScramble(caseObj);
      return { scramble, fullScramble: scramble, caseObj };
    }

    if (track && track.cases && track.cases.length > 0) {
      const active = track.cases.filter(c => s.selectedCases.has(c.id));
      const pool = active.length > 0 ? active : track.cases;
      let caseObj = null;

      if (s.currentPuzzle === "222" && ["lbl", "cll", "eg1", "eg2"].includes(track.id)) {
        const chosenId = chooseWeightedCaseId(pool.map(c => c.id), s.caseAppearances, appStore.getSolves(), getSrsWeightOpts(track.id));
        appStore.saveCaseAppearances();
        caseObj = (chosenId && (track.caseById.get(chosenId) || caseById.get(chosenId))) || pool[0];
        const res = buildCaseScramble({
          caseObj,
          alwaysWhiteBottom: s.alwaysWhiteBottom,
          trainingBottomFaces: s.trainingBottomFaces,
          allowAUF: s.allowAUF,
          isStudy: false
        });
        s.currentCaseId = caseObj?.id || null;
        s.currentCaseScramble = res.selectedScramble;
        s.scrambleMoves = res.scrambleMoves;
        s.scramble = res.scramble;
        cubeStage?.applyScrambleToDisplay?.(s.scramble);
        return { scramble: res.scrambleMoves || res.scramble, fullScramble: res.scramble, caseObj };
      }

      const chosenId = chooseWeightedCaseId(pool.map(c => c.id), s.caseAppearances, appStore.getSolves(), getSrsWeightOpts(track.id));
      appStore.saveCaseAppearances();
      caseObj = (chosenId && (track.caseById?.get(chosenId) || caseById.get(chosenId))) || pool[Math.floor(Math.random() * pool.length)];
      const scr = (caseObj.scrambles && caseObj.scrambles.length > 0)
        ? caseObj.scrambles[Math.floor(Math.random() * caseObj.scrambles.length)]
        : (caseObj.setup || caseObj.scramble || "");
      const is333 = s.currentPuzzle === "333" || s.currentPuzzle === "333oh";
      const displayScr = is333
        ? applyTrainingBottomOrientation(scr, s.trainingBottomFaces)
        : scr;
      s.currentCaseId = caseObj.id;
      s.currentCaseScramble = scr;
      s.scrambleMoves = scr;
      s.scramble = displayScr;
      cubeStage?.applyScrambleToDisplay?.(displayScr);
      return { scramble: scr, fullScramble: displayScr, caseObj };
    }

    let fallback = false;
    const wcaScr = await generateWcaScrambleForPuzzle(s.currentPuzzle, () => { fallback = true; });
    if (token !== scrambleGenToken) return { scramble: "", caseObj: null };
    setPracticeNotice(fallback);
    s.scramble = wcaScr;
    s.scrambleMoves = wcaScr;
    s.currentSolveScramble = wcaScr;
    s.currentCaseId = null;
    cubeStage?.applyScrambleToDisplay?.(wcaScr);
    return { scramble: wcaScr, caseObj: null };
  }

  return {
    invalidateScrambleGeneration,
    applyCaseSelectionScramble,
    requestAsyncWcaScramble,
    regenerateScramble,
    generatePracticeScramble
  };
}

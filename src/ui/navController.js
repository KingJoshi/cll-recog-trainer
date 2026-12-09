// Top-level navigation controller: Puzzle switcher, Mode tabs, Track/Focus bar, Stage visibility, and Scramble coordination

import { PUZZLES, getTrack, getDefaultTrack, getSolveTargetsForPuzzle, getSolveTargetInfo, getSolveTargetLabel } from '../data/algRegistry.js';
import { MODES, VALID_PUZZLES, isTimerViewMode, isSimulateViewMode, DEFAULT_VISIBLE_EVENTS, isBetaTrack, isBetaPuzzle, isExperimentalEnabled, isTrackEnabled, isPuzzleEnabled } from '../state/appStore.js';
import { pickMostRecentSession } from '../state/sessionStore.js';
import { escapeHtml } from '../services/htmlUtils.js';
import { showToast } from './toastService.js';
import {
  applyTrainingBottomOrientation,
  hasSolveCubeRotation,
  stripSolveCubeRotations
} from '../services/scrambleService.js';
import {
  TIMER_DRILL_PRESETS,
  resolveTimerDrillPreset,
  createNavScrambleOrchestrator
} from './navScrambleOrchestrator.js';

export { TIMER_DRILL_PRESETS, resolveTimerDrillPreset };

export function createNavController({
  appStore,
  cubeStage,
  freeMovesCtrl,
  casePickerCtrl,
  getStudyView = () => null,
  getNotationView = () => null,
  getPracticeView = () => null,
  getAlgDrillView = () => null,
  getSolvePanelView = () => null,
  getTimerCtrl = () => null,
  getSolverWidgets = () => null,
  getStatsCtrl = () => null,
  getSmartCubeCtrl = () => null,
  getSimulatorCtrl = () => null,
  getSessionModal = () => null,
  getQuickTogglesCtrl = () => null
} = {}) {
  const trackBar = typeof document !== "undefined" ? document.getElementById("trackBar") : null;
  const trainSubmodeBar = typeof document !== "undefined" ? document.getElementById("trainSubmodeBar") : null;
  const settingsPanel = typeof document !== "undefined" ? document.getElementById("settingsPanel") : null;
  const stage = typeof document !== "undefined" ? document.querySelector(".stage") : null;
  const cubeCard = typeof document !== "undefined" ? document.querySelector(".cube-card") : null;
  const emptyState = typeof document !== "undefined" ? document.getElementById("empty-state") : null;
  const displayContainer = typeof document !== "undefined" ? document.getElementById("display-container") : null;
  const resetOrientationBtn = typeof document !== "undefined" ? document.getElementById("resetOrientationBtn") : null;
  const studyViewContainer = typeof document !== "undefined" ? document.getElementById("studyViewContainer") : null;
  const notationViewContainer = typeof document !== "undefined" ? document.getElementById("notationViewContainer") : null;
  const practiceViewContainer = typeof document !== "undefined" ? document.getElementById("practiceViewContainer") : null;
  const algDrillContainer = typeof document !== "undefined" ? document.getElementById("algDrillContainer") : null;
  const simulatePanel = typeof document !== "undefined" ? document.getElementById("simulatePanel") : null;
  const solveScramble = typeof document !== "undefined" ? document.getElementById("solveScramble") : null;
  const solveScrambleSubtext = typeof document !== "undefined" ? document.getElementById("solveScrambleSubtext") : null;
  const solveScrambleOrient = typeof document !== "undefined" ? document.getElementById("solveScrambleOrient") : null;
  const solveSurface = typeof document !== "undefined" ? document.getElementById("solveSurface") : null;
  const solveTimes = typeof document !== "undefined" ? document.getElementById("solveTimes") : null;
  const layerSolutionsWidget = typeof document !== "undefined" ? document.getElementById("layerSolutionsWidget") : null;
  const crossSolutionsWidget = typeof document !== "undefined" ? document.getElementById("crossSolutionsWidget") : null;
  const statsPanel = typeof document !== "undefined" ? document.getElementById("statsPanel") : null;
  const freeMovesWrap = typeof document !== "undefined" ? document.querySelector(".free-moves-wrap") : null;
  const puzzleSwitcher = typeof document !== "undefined" ? document.getElementById("puzzleSwitcher") : null;
  const puzzleSelect = typeof document !== "undefined" ? document.getElementById("puzzleSelect") : null;
  const onboardingBtn = typeof document !== "undefined" ? document.getElementById("onboardingBtn") : null;
  const modeButtons = typeof document !== "undefined" ? Array.from(document.querySelectorAll(".mode-btn")) : [];
  const puzzleButtons = typeof document !== "undefined" ? Array.from(document.querySelectorAll(".puzzle-btn")) : [];

  const scrambleOrchestrator = createNavScrambleOrchestrator({
    appStore,
    cubeStage,
    casePickerCtrl,
    solveScrambleSubtext,
    getSolvePanelView,
    getSolverWidgets,
    getStatsCtrl,
    updateSolveOrientationLabel
  });
  const regenerateScramble = () => scrambleOrchestrator.regenerateScramble();
  const generatePracticeScramble = (trackId) => scrambleOrchestrator.generatePracticeScramble(trackId);

  function getAllPuzzleButtons() {
    return puzzleSwitcher ? Array.from(puzzleSwitcher.querySelectorAll(".puzzle-btn")) : puzzleButtons;
  }

  function renderPuzzleButtons() {
    const s = appStore.state;
    const allowExtraPuzzles = isExperimentalEnabled(s, "extraPuzzles");
    const allowCustomEvents = isExperimentalEnabled(s, "customEvents");
    const rawVisible = Array.isArray(s.visibleEvents) && s.visibleEvents.length
      ? s.visibleEvents
      : (s.showExtraWcaEvents ? VALID_PUZZLES : DEFAULT_VISIBLE_EVENTS);
    const visibleSet = new Set(
      allowExtraPuzzles ? rawVisible : rawVisible.filter(id => DEFAULT_VISIBLE_EVENTS.includes(id))
    );
    if (visibleSet.size === 0) DEFAULT_VISIBLE_EVENTS.forEach(id => visibleSet.add(id));
    if (puzzleSwitcher && typeof document !== "undefined") {
      puzzleSwitcher.querySelectorAll(".puzzle-btn-custom").forEach(btn => btn.remove());
      if (allowCustomEvents) {
        for (const ev of (s.customEvents || [])) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "puzzle-btn puzzle-btn-custom";
          btn.dataset.puzzle = ev.id;
          btn.innerHTML = `${escapeHtml(ev.shortName || ev.name)}<sup class="beta-sup" aria-label="Experimental">β</sup>`;
          btn.setAttribute("data-tooltip", `Custom event (Experimental): ${ev.name}`);
          puzzleSwitcher.appendChild(btn);
        }
      }
    }
    getAllPuzzleButtons().forEach(btn => {
      const pid = btn.dataset.puzzle;
      if (!btn.classList.contains("puzzle-btn-custom")) {
        btn.hidden = (!allowExtraPuzzles && isBetaPuzzle(pid)) || (!visibleSet.has(pid) && pid !== s.currentPuzzle);
      }
      const active = pid === s.currentPuzzle;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    if (puzzleSelect && typeof document !== "undefined") {
      puzzleSelect.innerHTML = "";
      getAllPuzzleButtons()
        .filter(btn => !btn.hidden)
        .forEach(btn => {
          const opt = document.createElement("option");
          opt.value = btn.dataset.puzzle || "";
          opt.textContent = (btn.textContent || "").trim();
          puzzleSelect.appendChild(opt);
        });
      puzzleSelect.value = s.currentPuzzle;
    }
  }

  function updateSolveOrientationLabel(label = null) {
    if (!solveScrambleOrient) return;
    if (appStore.state.mode === "solve") {
      solveScrambleOrient.textContent = "";
      solveScrambleOrient.hidden = true;
      return;
    }
    const text = String(label || "").trim();
    solveScrambleOrient.textContent = text;
    solveScrambleOrient.hidden = !text;
  }

  function ensureTimedDrillTargetAndSession() {
    const s = appStore.state;
    const drills = getSolveTargetsForPuzzle(s.currentPuzzle).filter(
      item => item.id !== "full" && isTrackEnabled(s, s.currentPuzzle, item.id)
    );
    if (!drills.length) return false;
    let nextTarget = s.solveTarget;
    if (!nextTarget || nextTarget === "full" || !drills.some(item => item.id === nextTarget)) {
      nextTarget = drills.find(i => i.id !== "timer-drill")?.id || drills[0].id;
    }
    const activeSess = appStore.getActiveSession?.();
    if (s.solveTarget !== nextTarget || (activeSess && (activeSess.target || "full") !== nextTarget)) {
      appStore.selectOrCreateSessionForTarget(nextTarget);
      if (PUZZLES[s.currentPuzzle]?.tracks?.some(t => t.id === nextTarget)) {
        s.currentTrackId = nextTarget;
        appStore.loadTrackSelection(s.currentPuzzle, nextTarget);
        casePickerCtrl?.buildCasePicker?.();
        casePickerCtrl?.renderSelection?.();
      }
      if (s.currentPuzzle === "222" && (nextTarget === "face" || nextTarget === "layer")) {
        getSolverWidgets()?.setLayerSolutionMode?.(nextTarget);
      }
      getSessionModal()?.populateSessionSelect?.();
      return true;
    }
    return false;
  }

  function renderTrackBar() {
    const s = appStore.state;
    const isSolveOnly = Boolean(PUZZLES[s.currentPuzzle]?.solveOnly);
    const isHideSimulate = Boolean(PUZZLES[s.currentPuzzle]?.hideSimulate);
    if (trainSubmodeBar) {
      trainSubmodeBar.hidden = Boolean(isSolveOnly || isHideSimulate || s.mode !== "practice");
      trainSubmodeBar.querySelectorAll("[data-train-submode]").forEach(btn => {
        const active = btn.dataset.trainSubmode === s.trainSubMode;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
    }

    if (!trackBar) return;
    if (isSimulateViewMode(s) || s.mode === "solve" || s.mode === "notation") {
      if (s.mode === "solve" && s.solveTarget !== "full") {
        s.solveTarget = "full";
      }
      trackBar.hidden = true;
      return;
    }
    trackBar.hidden = false;
    const pData = PUZZLES[s.currentPuzzle];
    if (!pData || !pData.tracks) {
      trackBar.innerHTML = "";
      return;
    }

    if (s.mode === "practice" && s.trainSubMode === "timed-drill") {
      const items = getSolveTargetsForPuzzle(s.currentPuzzle).filter(item =>
        item.id !== "full" && isTrackEnabled(s, s.currentPuzzle, item.id)
      );
      if (!items.length) {
        trackBar.hidden = true;
        return;
      }
      if (!items.some(item => item.id === s.solveTarget)) {
        ensureTimedDrillTargetAndSession();
      }

      trackBar.classList.toggle("is-dense", items.length >= 6);
      trackBar.innerHTML = items.map(item => {
        const active = item.id === s.solveTarget;
        const tipAttr = item.description ? `data-tooltip="${escapeHtml(item.description)}"` : "";
        const betaSup = isBetaTrack(s.currentPuzzle, item.id)
          ? '<sup class="beta-sup" aria-label="Experimental">β</sup>'
          : "";
        return `<button type="button" class="track-btn ${active ? "active" : ""}" data-solve-target="${item.id}" aria-pressed="${active}" ${tipAttr}>
          <span class="track-btn-full">${escapeHtml(item.name)}${betaSup}</span>
          <span class="track-btn-short">${escapeHtml(item.shortName || item.name)}${betaSup}</span>
        </button>`;
      }).join("");

      trackBar.querySelectorAll(".track-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          const tgt = btn.dataset.solveTarget;
          if (tgt) setSolveTarget(tgt);
        });
      });
      return;
    }

    const isAlgDrill = s.mode === "practice" && s.trainSubMode === "alg-drill";
    const visibleTracks = (s.mode === "practice"
      ? pData.tracks.filter(t => !t.studyOnly && (!isAlgDrill || (t.cases && t.cases.length > 0)))
      : s.mode === "study"
        ? pData.tracks.filter(t => !t.practiceOnly)
        : pData.tracks
    ).filter(t => isTrackEnabled(s, s.currentPuzzle, t.id));
    if (!visibleTracks.some(t => t.id === s.currentTrackId) && visibleTracks.length > 0) {
      const preferred = visibleTracks.find(t => t.id === PUZZLES[s.currentPuzzle]?.defaultTrack) || visibleTracks[0];
      s.currentTrackId = preferred.id;
      appStore.loadTrackSelection(s.currentPuzzle, s.currentTrackId);
    }

    trackBar.classList.toggle("is-dense", visibleTracks.length >= 6);
    trackBar.innerHTML = visibleTracks.map(t => {
      const active = t.id === s.currentTrackId;
      const tipAttr = t.description ? `data-tooltip="${escapeHtml(t.description)}"` : "";
      const betaSup = isBetaTrack(s.currentPuzzle, t.id)
        ? '<sup class="beta-sup" aria-label="Experimental">β</sup>'
        : "";
      return `<button type="button" class="track-btn ${active ? "active" : ""}" data-track="${t.id}" aria-pressed="${active}" ${tipAttr}>
        <span class="track-btn-full">${escapeHtml(t.name)}${betaSup}</span>
        <span class="track-btn-short">${escapeHtml(t.shortName || t.name)}${betaSup}</span>
      </button>`;
    }).join("");

    trackBar.querySelectorAll(".track-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        setTrack(btn.dataset.track);
      });
    });
  }

  function renderStage({ skipActiveViewRender = false } = {}) {
    const s = appStore.state;
    const isSolveOnly = Boolean(PUZZLES[s.currentPuzzle]?.solveOnly);
    const isHideSimulate = Boolean(PUZZLES[s.currentPuzzle]?.hideSimulate);
    if (isSolveOnly && s.mode !== "solve" && s.mode !== "notation") {
      s.mode = "solve";
      s.solveTarget = "full";
    } else if (isHideSimulate && isSimulateViewMode(s)) {
      s.mode = "solve";
      if (s.trainSubMode === "simulate") s.trainSubMode = "recog";
      s.solveTarget = "full";
    }
    const hasCases = s.selectedCases.size > 0;

    modeButtons.forEach(btn => {
      const m = btn.dataset.mode;
      btn.hidden = Boolean(
        (isSolveOnly && m !== "solve") ||
        (isHideSimulate && m === "simulate")
      );
      btn.setAttribute("aria-pressed", String(m === s.mode));
    });

    const notationMode = s.mode === "notation";
    const simulating = isSimulateViewMode(s);
    const studying = s.mode === "study";
    const solving = isTimerViewMode(s);
    const algDrilling = s.mode === "practice" && s.trainSubMode === "alg-drill";
    const practicing = s.mode === "practice" && !solving && !algDrilling && !simulating && !notationMode;

    if (studyViewContainer) studyViewContainer.hidden = !studying;
    if (notationViewContainer) notationViewContainer.hidden = !notationMode;
    if (practiceViewContainer) practiceViewContainer.hidden = !practicing;
    if (algDrillContainer) algDrillContainer.hidden = !algDrilling;

    if (simulatePanel) simulatePanel.hidden = !simulating;
    if (simulating) {
      if (emptyState) emptyState.hidden = true;
      if (displayContainer) displayContainer.hidden = false;
    }

    if (!skipActiveViewRender) {
      if (studying) getStudyView()?.render?.();
      if (notationMode) getNotationView()?.render?.();
      if (practicing) getPracticeView()?.render?.();
      if (algDrilling) getAlgDrillView()?.render?.();
    }

    const hasTrackCases = Boolean(getTrack(s.currentPuzzle, s.currentTrackId)?.cases?.length);
    const solveUsesCases = Boolean(getSolveTargetInfo(s.currentPuzzle, s.solveTarget)?.usesCases);
    if (settingsPanel) {
      settingsPanel.hidden = notationMode || simulating || (solving ? !solveUsesCases : !hasTrackCases);
    }
    const activePDef = PUZZLES[s.currentPuzzle];
    const customNoScramble = Boolean(activePDef?.isCustomEvent && (!activePDef.wcaEvent || activePDef.wcaEvent === "none"));
    const hideCubeInSolve = solving && (!s.solveShowCube || customNoScramble);
    if (cubeCard) {
      cubeCard.hidden = notationMode || studying || hideCubeInSolve || (!hasCases && hasTrackCases && practicing);
    }
    if (emptyState && practicing) {
      emptyState.hidden = !hasTrackCases || hasCases;
    } else if (emptyState) {
      emptyState.hidden = true;
    }
    if (resetOrientationBtn && cubeCard) {
      resetOrientationBtn.hidden = cubeCard.hidden;
    }

    const statsMode = s.statsDisplayMode || (s.showStatsPanel === false ? "none" : (s.advancedMode ? "advanced" : "basic"));
    if (solveScramble) solveScramble.hidden = !solving;
    if (solveSurface) solveSurface.hidden = !solving;
    if (solveTimes) {
      solveTimes.hidden = !solving || statsMode !== "advanced" || (appStore.getSolves?.().length || 0) === 0;
    }
    if (layerSolutionsWidget) {
      layerSolutionsWidget.hidden = (s.showLayerSolutionsWidget === false) || !(solving || simulating) || s.currentPuzzle !== "222" || (solving && s.solveTarget === "timer-drill");
    }
    if (crossSolutionsWidget) {
      crossSolutionsWidget.hidden = (s.showCrossSolutionsWidget === false) || !(solving || simulating) || (s.currentPuzzle !== "333" && s.currentPuzzle !== "333oh") || (solving && s.solveTarget === "timer-drill");
    }
    const panelVis = s.statsPanelVisibility || (s.showStatsPanel === false ? "hidden" : "always");
    if (statsPanel) {
      statsPanel.hidden =
        statsMode === "none" ||
        s.showStatsPanel === false ||
        panelVis === "hidden" ||
        (panelVis === "solve-only" && !solving);
      if (!statsPanel.hidden) {
        getStatsCtrl()?.flushIfDirty?.();
      }
    }
    if (freeMovesWrap) {
      freeMovesWrap.hidden = s.showFreeFaceTurns !== true;
    }

    const sidebarEmpty = Boolean((!cubeCard || cubeCard.hidden) && (!solveTimes || solveTimes.hidden));
    if (onboardingBtn) {
      onboardingBtn.classList.toggle("active", notationMode);
      onboardingBtn.setAttribute("aria-pressed", String(notationMode));
    }
    if (stage) {
      stage.classList.toggle("mode-solve", solving);
      stage.classList.toggle("mode-study", studying);
      stage.classList.toggle("mode-notation", notationMode);
      stage.classList.toggle("mode-practice", practicing || algDrilling);
      stage.classList.toggle("mode-alg-drill", algDrilling);
      stage.classList.toggle("mode-simulate", simulating);
      stage.classList.toggle("mode-timed", false);
      stage.dataset.mode = s.mode;
      stage.dataset.trainSubmode = s.trainSubMode || "recog";
      stage.dataset.puzzle = s.currentPuzzle;
      stage.classList.toggle("solve-cube-hidden", hideCubeInSolve);
      stage.classList.toggle("solve-sidebar-empty", solving && sidebarEmpty);
    }
    if (typeof document !== "undefined" && document.body) {
      document.body.dataset.puzzle = s.currentPuzzle;
      document.body.dataset.mode = s.mode;
      document.body.classList.toggle("is-focus-mode", Boolean(s.focusMode && solving));
      document.body.classList.toggle("is-desktop-multipane", s.desktopMultiPane !== false);
    }
    getQuickTogglesCtrl()?.render?.();
  }

  function restoreOrRegenerateTimerScramble() {
    const s = appStore.state;
    const solvePanel = getSolvePanelView();
    const widgets = getSolverWidgets();
    if (s.mode === "solve") {
      s.solveTarget = "full";
      if (!s.currentSolveScramble || s.currentCaseId != null || hasSolveCubeRotation(s.currentSolveScramble, s.currentPuzzle)) {
        regenerateScramble();
        return;
      }
      const displayScr = stripSolveCubeRotations(s.currentSolveScramble, s.currentPuzzle);
      s.currentSolveScramble = displayScr;
      solvePanel?.updateSolveScrambleDisplay?.(displayScr);
      updateSolveOrientationLabel();
      cubeStage?.applyScrambleToDisplay?.(displayScr);
      cubeStage?.applyReflection?.();
      if (s.currentPuzzle === "333" || s.currentPuzzle === "333oh") {
        widgets?.updateCrossSolutions?.(s.scrambleMoves || displayScr);
      } else if (s.currentPuzzle === "222") {
        widgets?.updateLayerSolutions?.(s.scrambleMoves || displayScr);
      }
      return;
    }
    if (!s.currentSolveScramble) {
      regenerateScramble();
      return;
    }
    const is333Case = (s.currentPuzzle === "333" || s.currentPuzzle === "333oh") && ["f2l", "oll", "pll", "coll", "cmll", "wv"].includes(s.solveTarget);
    const hasLeadingRot = /^\s*[xyz][2']?\b/i.test(s.currentSolveScramble);
    const displayScr = (is333Case && !hasLeadingRot)
      ? applyTrainingBottomOrientation(s.currentSolveScramble, s.trainingBottomFaces)
      : s.currentSolveScramble;
    solvePanel?.updateSolveScrambleDisplay?.(displayScr);
    cubeStage?.applyScrambleToDisplay?.(displayScr);
    cubeStage?.applyReflection?.();
    if (s.currentPuzzle === "333" || s.currentPuzzle === "333oh") {
      widgets?.updateCrossSolutions?.(s.scrambleMoves || displayScr);
    } else if (s.currentPuzzle === "222") {
      widgets?.updateLayerSolutions?.(s.scrambleMoves || displayScr);
    }
  }

  function setTrainSubMode(subMode, { skipSimInit = false } = {}) {
    const s = appStore.state;
    if (PUZZLES[s.currentPuzzle]?.solveOnly || PUZZLES[s.currentPuzzle]?.hideSimulate) return false;
    const next = ["timed-drill", "alg-drill", "simulate"].includes(subMode) ? subMode : "recog";
    if (s.mode === "practice" && s.trainSubMode === next) return false;
    scrambleOrchestrator.invalidateScrambleGeneration();

    const timerCtrl = getTimerCtrl();
    if (timerCtrl?.getSolveState?.() !== "idle") {
      timerCtrl?.cancelSolve?.();
    }
    const prevMode = s.mode;
    const prevSubMode = s.trainSubMode;
    if (prevMode === "study") getStudyView()?.deactivate?.();
    if (prevMode === "notation") getNotationView()?.teardown?.();
    if (prevMode === "practice" && prevSubMode === "alg-drill") getAlgDrillView()?.deactivate?.();
    if (prevMode === "practice" && !isTimerViewMode(s) && !isSimulateViewMode(s)) getPracticeView()?.deactivate?.();
    if (isSimulateViewMode(s)) getSimulatorCtrl()?.simTeardown?.();
    cubeStage?.setTwoSidedCameraLock?.(false);

    if (s.trainSubMode === "simulate" && next !== "simulate") {
      getSimulatorCtrl()?.simTeardown?.();
    }
    if (next !== "recog") {
      getPracticeView()?.deactivate?.();
    }
    if (next !== "alg-drill") {
      getAlgDrillView()?.deactivate?.();
    }

    s.trainSubMode = next;
    appStore.resetCaseAppearances();

    if (s.mode === "practice") {
      if (next === "timed-drill") {
        s.statsType = "log";
        ensureTimedDrillTargetAndSession();
      } else {
        s.statsType = "recog";
        if (next === "alg-drill") {
          const curTrack = getTrack(s.currentPuzzle, s.currentTrackId);
          if (!curTrack || !curTrack.cases?.length) {
            const firstCaseTrack = (PUZZLES[s.currentPuzzle]?.tracks || []).find(
              t => !t.studyOnly && t.cases?.length > 0 && isTrackEnabled(s, s.currentPuzzle, t.id)
            );
            if (firstCaseTrack) {
              s.currentTrackId = firstCaseTrack.id;
              appStore.loadTrackSelection(s.currentPuzzle, s.currentTrackId);
              casePickerCtrl?.buildCasePicker?.();
              casePickerCtrl?.renderSelection?.();
            }
          }
        }
      }
    }

    appStore.saveSettings();
    appStore.notify("trainSubMode", { trainSubMode: next });
    renderTrackBar();
    renderStage();
    getStatsCtrl()?.renderStatsToggle?.();
    getStatsCtrl()?.updateStatsTable?.();
    getSolvePanelView()?.renderSolvePanel?.();
    getSmartCubeCtrl()?.updateBluetoothUI?.();

    if (s.mode === "practice") {
      if (next === "simulate") {
        if (!skipSimInit) {
          getSimulatorCtrl()?.simInit?.();
        } else {
          getSimulatorCtrl()?.populateSimCaseSelect?.();
          getSimulatorCtrl()?.attachSimPlayerListeners?.();
        }
      } else if (next === "timed-drill") {
        regenerateScramble();
      } else if (next === "alg-drill") {
        getAlgDrillView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
      } else {
        getPracticeView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
      }
    }
    return true;
  }

  function transitionModeAndTarget(tgt) {
    const s = appStore.state;
    const timerCtrl = getTimerCtrl();
    if (timerCtrl?.getSolveState?.() !== "idle") {
      timerCtrl?.cancelSolve?.();
    }

    const wantMode = tgt === "full" ? "solve" : "practice";
    const wantSubMode = tgt === "full" ? s.trainSubMode : "timed-drill";
    const modeChanged = s.mode !== wantMode || (wantMode === "practice" && s.trainSubMode !== wantSubMode);
    if (modeChanged) {
      scrambleOrchestrator.invalidateScrambleGeneration();
      if (s.mode === "study") getStudyView()?.deactivate?.();
      if (s.mode === "practice" && s.trainSubMode === "alg-drill") getAlgDrillView()?.deactivate?.();
      if (s.mode === "practice" && !isTimerViewMode(s)) getPracticeView()?.deactivate?.();
      if (s.mode === "notation") getNotationView()?.teardown?.();
      if (isSimulateViewMode(s)) getSimulatorCtrl()?.simTeardown?.();
      cubeStage?.setTwoSidedCameraLock?.(false);
      s.mode = wantMode;
      s.trainSubMode = wantSubMode;
      s.statsType = "log";
    }
    return modeChanged;
  }

  function applyTargetUiAndTrack(tgt) {
    const s = appStore.state;
    const pData = PUZZLES[s.currentPuzzle];
    s.solveTarget = tgt;
    if (tgt === "full") {
      s.currentCaseId = null;
      s.currentCaseScramble = null;
    }
    let needsSettingsSave = false;
    if (pData?.tracks?.some(t => t.id === tgt) && s.currentTrackId !== tgt) {
      s.currentTrackId = tgt;
      appStore.loadTrackSelection(s.currentPuzzle, tgt);
      casePickerCtrl?.buildCasePicker?.();
      casePickerCtrl?.renderSelection?.();
      needsSettingsSave = true;
    } else if (pData?.tracks?.some(t => t.id === tgt)) {
      appStore.loadTrackSelection(s.currentPuzzle, tgt);
      casePickerCtrl?.buildCasePicker?.();
      casePickerCtrl?.renderSelection?.();
    }
    if (s.currentPuzzle === "222" && (tgt === "face" || tgt === "layer")) {
      getSolverWidgets()?.setLayerSolutionMode?.(tgt);
      needsSettingsSave = true;
    }
    return needsSettingsSave;
  }

  function syncModeForTarget(rawTarget = "full", { sessionName = "" } = {}) {
    const s = appStore.state;
    const pData = PUZZLES[s.currentPuzzle];
    let tgt = rawTarget || "full";
    if (pData?.solveOnly || pData?.hideSimulate) tgt = "full";
    if (!getSolveTargetInfo(s.currentPuzzle, tgt)) tgt = "full";
    if (tgt !== "full" && !isTrackEnabled(s, s.currentPuzzle, tgt)) {
      showToast("Enable this track in Settings → Experimental to drill it.", "warning", 2600);
      return false;
    }

    const modeChanged = transitionModeAndTarget(tgt);
    applyTargetUiAndTrack(tgt);
    if (modeChanged) {
      if (s.mode === "practice") {
        appStore.notify("trainSubMode", { trainSubMode: s.trainSubMode });
      }
      const suffix = sessionName ? ` for "${sessionName}"` : "";
      if (tgt === "full") {
        showToast(`Switched to Solve mode${suffix}`, "info", 2400);
      } else {
        showToast(`Switched to Timed Drills (${getSolveTargetLabel(s.currentPuzzle, tgt)})${suffix}`, "info", 2600);
      }
      getStatsCtrl()?.renderStatsToggle?.();
      getSmartCubeCtrl()?.updateBluetoothUI?.();
    }
    appStore.saveSettings();
    return true;
  }

  function setSolveTarget(tgt) {
    const s = appStore.state;
    const pData = PUZZLES[s.currentPuzzle];
    if (!tgt || !getSolveTargetInfo(s.currentPuzzle, tgt)) return false;
    if (!isTrackEnabled(s, s.currentPuzzle, tgt)) {
      showToast("Enable this track in Settings → Experimental to access it.", "warning", 2600);
      return false;
    }
    if ((pData?.solveOnly || pData?.hideSimulate) && tgt !== "full") return false;

    const modeChanged = transitionModeAndTarget(tgt);

    const res = appStore.selectOrCreateSessionForTarget(tgt);
    if (res?.action === "switched") {
      showToast(`Switched to session "${res.session.name}"`, "info", 2200);
    } else if (res?.action === "created") {
      showToast(`Created session "${res.session.name}" for ${getSolveTargetLabel(s.currentPuzzle, tgt)}`, "info", 2600);
    }
    const needsSettingsSave = applyTargetUiAndTrack(tgt);
    if (modeChanged || needsSettingsSave) {
      if (modeChanged && s.mode === "practice") {
        appStore.notify("trainSubMode", { trainSubMode: s.trainSubMode });
      }
      appStore.saveSettings();
    }
    getSessionModal()?.populateSessionSelect?.();
    renderTrackBar();
    renderStage();
    getStatsCtrl()?.renderStatsToggle?.();
    getSolvePanelView()?.renderSolvePanel?.();
    getStatsCtrl()?.updateStatsTable?.();
    getSmartCubeCtrl()?.updateBluetoothUI?.();
    regenerateScramble();
    return true;
  }

  function setTrack(trackId) {
    const s = appStore.state;
    const track = getTrack(s.currentPuzzle, trackId);
    if (!track) return;
    if (!isTrackEnabled(s, s.currentPuzzle, trackId)) {
      showToast("Enable this track in Settings → Experimental to access it.", "warning", 2600);
      return;
    }
    scrambleOrchestrator.invalidateScrambleGeneration();
    s.currentTrackId = trackId;

    appStore.loadTrackSelection(s.currentPuzzle, trackId);
    casePickerCtrl?.buildCasePicker?.();
    casePickerCtrl?.renderSelection?.();

    if (s.mode === "study") {
      getStudyView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else if (s.mode === "practice" && s.trainSubMode === "alg-drill") {
      getAlgDrillView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else if (s.mode === "practice" && !isTimerViewMode(s)) {
      getPracticeView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    }

    appStore.saveSettings();
    if (isTimerViewMode(s)) {
      if (["cross", "face", "layer", "lbl", "pll", "oll", "f2l", "coll", "cmll", "wv", "cll", "eg1", "eg2", "parity"].includes(trackId)) {
        s.solveTarget = trackId;
      }
      if (s.currentPuzzle === "222" && (trackId === "face" || trackId === "layer")) {
        getSolverWidgets()?.setLayerSolutionMode?.(trackId);
      }
      regenerateScramble();
    }
    const didTrackViewSet =
      s.mode === "study" ||
      (s.mode === "practice" && s.trainSubMode === "alg-drill") ||
      (s.mode === "practice" && !isTimerViewMode(s));
    renderTrackBar();
    renderStage({ skipActiveViewRender: didTrackViewSet });
    getStatsCtrl()?.updateStatsTable?.();
  }

  function setMode(next, { skipSimInit = false } = {}) {
    const s = appStore.state;
    if (PUZZLES[s.currentPuzzle]?.solveOnly && next !== "solve" && next !== "notation") {
      next = "solve";
    }
    if (PUZZLES[s.currentPuzzle]?.hideSimulate && next === "simulate") {
      return;
    }
    if (next === "simulate") {
      if (s.mode === "practice") {
        setTrainSubMode("simulate", { skipSimInit });
        return;
      }
      s.trainSubMode = "simulate";
      next = "practice";
    } else if (next === "timed") {
      next = "practice";
      getPracticeView()?.setPracticeMode?.("timed");
    }
    if (!MODES.includes(next) || next === s.mode) return;
    scrambleOrchestrator.invalidateScrambleGeneration();

    const timerCtrl = getTimerCtrl();
    if (timerCtrl?.getSolveState?.() !== "idle") {
      timerCtrl?.cancelSolve?.();
    }

    const prevMode = s.mode;
    const prevSimulating = isSimulateViewMode(s);
    if (prevMode === "study" && next !== "study") {
      getStudyView()?.deactivate?.();
    }
    if (prevMode === "notation" && next !== "notation") {
      getNotationView()?.teardown?.();
    }
    if (prevMode === "practice" && (next !== "practice" || s.trainSubMode !== "recog")) {
      getPracticeView()?.deactivate?.();
      cubeStage?.setTwoSidedCameraLock?.(false);
    }
    if (prevMode === "practice" && next !== "practice" && s.trainSubMode === "alg-drill") {
      getAlgDrillView()?.deactivate?.();
    }
    if (prevSimulating && (next !== "practice" || s.trainSubMode !== "simulate")) {
      getSimulatorCtrl()?.simTeardown?.();
    }

    const prevTarget = s.solveTarget;
    s.mode = next;
    appStore.resetCaseAppearances();

    if (s.mode === "solve") {
      s.statsType = "log";
      s.solveTarget = "full";
      if (prevTarget !== "full" || s.currentCaseId != null || hasSolveCubeRotation(s.currentSolveScramble, s.currentPuzzle)) {
        s.currentSolveScramble = "";
        s.scramble = "";
        s.scrambleMoves = "";
        s.currentCaseId = null;
        s.currentCaseScramble = null;
      }
      const activeSess = appStore.getActiveSession?.();
      if (activeSess && (activeSess.target || "full") !== "full") {
        appStore.selectOrCreateSessionForTarget("full");
      }
      getSessionModal()?.populateSessionSelect?.();
    } else if (s.mode === "practice") {
      if (PUZZLES[s.currentPuzzle]?.hideSimulate) {
        s.trainSubMode = "recog";
      }
      if (s.trainSubMode === "timed-drill") {
        s.statsType = "log";
        ensureTimedDrillTargetAndSession();
      } else {
        s.statsType = "recog";
        if (s.trainSubMode !== "simulate") {
          const curTrack = getTrack(s.currentPuzzle, s.currentTrackId);
          if (!curTrack || curTrack.studyOnly || !isTrackEnabled(s, s.currentPuzzle, curTrack.id)) {
            const practiceTracks = (PUZZLES[s.currentPuzzle]?.tracks || []).filter(t => !t.studyOnly && isTrackEnabled(s, s.currentPuzzle, t.id));
            const defTrack = practiceTracks.find(t => t.id === PUZZLES[s.currentPuzzle]?.defaultTrack);
            s.currentTrackId = defTrack?.id || practiceTracks[0]?.id || getDefaultTrack(s.currentPuzzle)?.id || s.currentTrackId;
            appStore.loadTrackSelection(s.currentPuzzle, s.currentTrackId);
          }
        }
      }
    } else if (s.mode === "study") {
      const curTrack = getTrack(s.currentPuzzle, s.currentTrackId);
      if (!curTrack || curTrack.practiceOnly || !isTrackEnabled(s, s.currentPuzzle, curTrack.id)) {
        const studyTracks = (PUZZLES[s.currentPuzzle]?.tracks || []).filter(t => !t.practiceOnly && isTrackEnabled(s, s.currentPuzzle, t.id));
        const defTrack = studyTracks.find(t => t.id === PUZZLES[s.currentPuzzle]?.defaultTrack);
        s.currentTrackId = defTrack?.id || studyTracks[0]?.id || getDefaultTrack(s.currentPuzzle)?.id || s.currentTrackId;
        appStore.loadTrackSelection(s.currentPuzzle, s.currentTrackId);
      }
    }

    const didModeViewUpdate =
      s.mode === "study" ||
      (s.mode === "practice" && !isTimerViewMode(s) && !isSimulateViewMode(s)) ||
      (s.mode === "practice" && s.trainSubMode === "alg-drill");
    appStore.saveSettings();
    renderTrackBar();
    renderStage({ skipActiveViewRender: didModeViewUpdate });
    getStatsCtrl()?.renderStatsToggle?.();
    getStatsCtrl()?.updateStatsTable?.();
    getSolvePanelView()?.renderSolvePanel?.();
    getSmartCubeCtrl()?.updateBluetoothUI?.();

    if (isSimulateViewMode(s)) {
      if (!skipSimInit) {
        getSimulatorCtrl()?.simInit?.();
      } else {
        getSimulatorCtrl()?.populateSimCaseSelect?.();
        getSimulatorCtrl()?.attachSimPlayerListeners?.();
      }
    } else if (isTimerViewMode(s)) {
      if (s.mode === "practice" && s.trainSubMode === "timed-drill") {
        regenerateScramble();
      } else {
        restoreOrRegenerateTimerScramble();
      }
    } else if (s.mode === "study") {
      cubeStage?.resetCubeOrientation?.();
      getStudyView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else if (s.mode === "practice" && s.trainSubMode === "alg-drill") {
      getAlgDrillView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else if (s.mode === "practice") {
      getPracticeView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    }
  }

  function setPuzzle(puzzleId) {
    if (!VALID_PUZZLES.includes(puzzleId) && !PUZZLES[puzzleId]) return;
    if (!isPuzzleEnabled(appStore.state, puzzleId)) {
      const featureName = VALID_PUZZLES.includes(puzzleId) ? "Additional WCA & Side Puzzles" : "Custom Events";
      showToast(`Enable ${featureName} in Settings → Experimental to use this puzzle.`, "warning", 2600);
      return;
    }
    scrambleOrchestrator.invalidateScrambleGeneration();
    const s = appStore.state;
    const timerCtrl = getTimerCtrl();
    if (timerCtrl?.getSolveState?.() !== "idle") {
      timerCtrl?.cancelSolve?.();
    }
    const prevMode = s.mode;
    const prevSubMode = s.trainSubMode;
    if (prevMode === "study") getStudyView()?.deactivate?.();
    if (prevMode === "notation") getNotationView()?.teardown?.();
    if (prevMode === "practice" && prevSubMode === "alg-drill") getAlgDrillView()?.deactivate?.();
    if (prevMode === "practice" && !isTimerViewMode(s) && !isSimulateViewMode(s)) getPracticeView()?.deactivate?.();
    if (isSimulateViewMode(s)) getSimulatorCtrl()?.simTeardown?.();
    cubeStage?.setTwoSidedCameraLock?.(false);

    s.currentPuzzle = puzzleId;
    s.currentCaseId = null;
    s.currentCaseScramble = null;
    s.scrambleMoves = "";
    s.scramble = "";
    s.currentSolveScramble = "";
    cubeStage?.mountScrambleDisplay?.(s.currentPuzzle);

    renderPuzzleButtons();

    const pDef = PUZZLES[s.currentPuzzle];
    s.currentTrackId = pDef?.defaultTrack || getDefaultTrack(s.currentPuzzle)?.id || "cll";
    if (pDef?.solveOnly) {
      s.mode = "solve";
    } else if (pDef?.hideSimulate) {
      if (isSimulateViewMode(s)) {
        s.mode = "solve";
        if (s.trainSubMode === "simulate") s.trainSubMode = "recog";
      }
      if (s.mode === "practice") {
        s.trainSubMode = "recog";
        const practiceTrack = pDef.tracks?.find(t => !t.studyOnly);
        if (practiceTrack) s.currentTrackId = practiceTrack.id;
      }
    }

    let matchingSessions = s.sessions.filter(sess => (sess.puzzle || "222") === s.currentPuzzle);
    if (matchingSessions.length === 0) {
      const defaultName = pDef?.shortName ? `${pDef.shortName} Main` : `${s.currentPuzzle} Main`;
      const newSess = {
        id: `session-${s.currentPuzzle}-${Date.now()}`,
        puzzle: s.currentPuzzle,
        name: defaultName,
        target: "full",
        inspection: Boolean(s.globalSolveInspection ?? true),
        showCube: Boolean(s.globalSolveShowCube ?? true),
        solves: []
      };
      s.sessions.push(newSess);
      matchingSessions = [newSess];
      appStore.saveSessions();
    }
    if (s.mode === "solve") {
      const fullPool = matchingSessions.filter(sess => (sess.target || "full") === "full");
      const fullSess = pickMostRecentSession(fullPool);
      if (fullSess) {
        s.activeSessionId = fullSess.id;
      } else {
        appStore.selectOrCreateSessionForTarget("full");
      }
    } else {
      s.activeSessionId = pickMostRecentSession(matchingSessions, { puzzle: s.currentPuzzle })?.id || matchingSessions[0].id;
    }
    const activeSess = appStore.getActiveSession();
    s.lastSolve = activeSess.solves?.length ? activeSess.solves[activeSess.solves.length - 1] : null;
    s.solveTarget = activeSess.target || "full";
    appStore.syncEffectiveSolveOptions?.();

    if (s.mode === "practice" && s.trainSubMode === "timed-drill") {
      ensureTimedDrillTargetAndSession();
    }

    appStore.loadTrackSelection(s.currentPuzzle, s.currentTrackId);
    renderTrackBar();
    updateSolveOrientationLabel();
    getSessionModal()?.populateSessionSelect?.();
    casePickerCtrl?.buildCasePicker?.();
    casePickerCtrl?.renderSelection?.();
    getSimulatorCtrl()?.populateSimCaseSelect?.();

    freeMovesCtrl?.updateUI?.();
    const didPuzzleViewUpdate =
      s.mode === "study" ||
      s.mode === "practice" ||
      s.mode === "notation";
    appStore.saveSettings();
    renderStage({ skipActiveViewRender: didPuzzleViewUpdate && !isTimerViewMode(s) && !isSimulateViewMode(s) });
    getSolvePanelView()?.renderSolvePanel?.();
    getSmartCubeCtrl()?.updateBluetoothUI?.();
    getStatsCtrl()?.updateStatsTable?.();

    if (s.mode === "study") {
      getStudyView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else if (isTimerViewMode(s)) {
      regenerateScramble();
    } else if (isSimulateViewMode(s)) {
      getSimulatorCtrl()?.simInit?.();
    } else if (s.mode === "practice" && s.trainSubMode === "alg-drill") {
      getAlgDrillView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else if (s.mode === "practice") {
      getPracticeView()?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else if (s.mode === "notation") {
      getNotationView()?.render?.();
    } else {
      regenerateScramble();
    }
  }

  if (puzzleSwitcher) {
    puzzleSwitcher.addEventListener("click", (e) => {
      const btn = e.target.closest(".puzzle-btn");
      const puzzle = btn?.dataset.puzzle;
      if (puzzle && puzzle !== appStore.state.currentPuzzle) {
        setPuzzle(puzzle);
      }
    });
  } else {
    puzzleButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        const puzzle = btn.dataset.puzzle;
        if (puzzle && puzzle !== appStore.state.currentPuzzle) {
          setPuzzle(puzzle);
        }
      });
    });
  }

  if (puzzleSelect) {
    puzzleSelect.addEventListener("change", () => {
      const puzzle = puzzleSelect.value;
      if (puzzle && puzzle !== appStore.state.currentPuzzle) {
        setPuzzle(puzzle);
      }
      puzzleSelect.blur?.();
    });
  }

  modeButtons.forEach(btn => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  trainSubmodeBar?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-train-submode]");
    const sub = btn?.dataset.trainSubmode;
    if (sub) setTrainSubMode(sub);
  });

  function startAlgDrill({ puzzleId = null, trackId = null, caseIds = [] } = {}) {
    const s = appStore.state;
    if (puzzleId && puzzleId !== s.currentPuzzle) {
      setPuzzle(puzzleId);
    }
    if (s.mode !== "practice") {
      s.trainSubMode = "alg-drill";
      setMode("practice");
    } else if (s.trainSubMode !== "alg-drill") {
      setTrainSubMode("alg-drill");
    }
    if (trackId && trackId !== s.currentTrackId && getTrack(s.currentPuzzle, trackId)) {
      setTrack(trackId);
    }
    const drillView = getAlgDrillView();
    if (Array.isArray(caseIds) && caseIds.length > 0) {
      if (drillView) {
        drillView.setCasePool(caseIds);
        casePickerCtrl?.buildCasePicker?.();
        casePickerCtrl?.renderSelection?.();
      } else {
        appStore.setSelection(new Set(caseIds), { persist: true });
        casePickerCtrl?.buildCasePicker?.();
        casePickerCtrl?.renderSelection?.();
      }
    } else {
      drillView?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    }
    renderStage();
    if (algDrillContainer && typeof algDrillContainer.scrollIntoView === "function") {
      algDrillContainer.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  return {
    renderPuzzleButtons,
    renderTrackBar,
    renderStage,
    syncModeForTarget,
    setSolveTarget,
    setTrack,
    setMode,
    setTrainSubMode,
    setPuzzle,
    startAlgDrill,
    regenerateScramble,
    generatePracticeScramble,
    updateSolveOrientationLabel
  };
}

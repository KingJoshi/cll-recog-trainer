import { sessionInput } from "../services/solveIdentity.js";
import { PUZZLES } from "../data/algRegistry.js";
import { isMoveSupported } from "../cube/puzzleMoves.js";
import { isTimerViewMode, isSimulateViewMode } from "../state/appStore.js";
import { eventToKeyCombo, findActionForCombo, formatKeyCombo } from "../services/keyboardShortcuts.js";
import { showToast } from "./toastService.js";

export function createShortcutActions({
  appStore, smartCube, timerCtrl, freeMovesCtrl, navCtrl, practiceView, cubeStage, settingsModal, shortcutsModal
}) {
  function handleCustomShortcutKeyDown(e) {
    const combo = eventToKeyCombo(e);
    if (!combo) return false;

    const s = appStore.state;
    const overrides = s.keyboardShortcuts || {};
    const scStatus = smartCube.getStatus();
    const timerActive = isTimerViewMode(s);
    const isVirtualActive = Boolean(scStatus.connected && smartCube.isVirtual &&
      (!timerActive || sessionInput(appStore.getActiveSession?.())?.cube !== "plain"));
    const solveRunning = timerActive && timerCtrl?.getSolveState?.() === "running";

    if (isVirtualActive) {
      // When Virtual Smart Cube is active, user-customized shortcuts take priority over KeyboardPuzzle defaults,
      // while uncustomized keys pass cleanly through to KeyboardPuzzle's layout (I/K/J/F/...).
      const customAction = findActionForCombo(overrides, combo);
      if (customAction && customAction.startsWith("move:")) {
        const move = customAction.slice(5);
        e.preventDefault();
        e.stopPropagation();
        smartCube.handleMove(move, performance.now());
        return true;
      }
      if (solveRunning) return false;
    } else if (solveRunning) {
      return false;
    }

    const effectiveMap = isVirtualActive ? overrides : appStore.getKeyboardShortcuts();
    const actionId = findActionForCombo(effectiveMap, combo);
    if (!actionId) return false;

    if (actionId.startsWith("move:")) {
      if (s.mode === "notation") return false;
      // Preserve Learn / Recognition Training behavior for uncustomized Free Turn defaults
      if ((s.mode === "study" || (s.mode === "practice" && !timerActive && !isSimulateViewMode(s))) && !(actionId in overrides)) {
        return false;
      }
      const move = actionId.slice(5);
      if (!isMoveSupported(s.currentPuzzle, move)) return false;
      e.preventDefault();
      void freeMovesCtrl.applyFreeMove(move);
      return true;
    }

    if (actionId.startsWith("puzzle:")) {
      e.preventDefault();
      navCtrl.setPuzzle(actionId.slice(7));
      return true;
    }

    if (actionId.startsWith("mode:")) {
      e.preventDefault();
      navCtrl.setMode(actionId.slice(5));
      return true;
    }

    if (actionId.startsWith("target:")) {
      const tgt = actionId.slice(7);
      e.preventDefault();
      const pData = PUZZLES[s.currentPuzzle];
      if (tgt === "full" || tgt === "timer-drill" || timerActive) {
        if (!navCtrl.setSolveTarget(tgt)) {
          showToast(`"${tgt}" target is not available for ${pData?.shortName || s.currentPuzzle}.`, "warning", 2200);
        }
      } else if (pData?.tracks?.some(t => t.id === tgt)) {
        navCtrl.setTrack(tgt);
      } else {
        showToast(`"${tgt}" is not a track on ${pData?.shortName || s.currentPuzzle}.`, "warning", 2200);
      }
      return true;
    }

    switch (actionId) {
      case "action:newScramble":
        e.preventDefault();
        if (s.mode === "practice" && !timerActive && practiceView) {
          if (practiceView.sprintRunning) void practiceView.advanceSprintScramble();
          else if (practiceView.isInspectionTrack?.()) void practiceView.advanceInspectionScramble();
          else void practiceView.advanceCasualScramble();
        } else {
          navCtrl.regenerateScramble();
        }
        return true;
      case "action:toggleCube":
        if (!timerActive) return false;
        e.preventDefault();
        appStore.setSolveShowCube(!s.solveShowCube);
        return true;
      case "action:toggleInspection":
        if (!timerActive) return false;
        e.preventDefault();
        appStore.setSolveInspection(!s.solveInspection);
        return true;
      case "action:toggleAlwaysWhiteBottom":
        e.preventDefault();
        appStore.setAlwaysWhiteBottom(!s.alwaysWhiteBottom);
        settingsModal.renderToggles();
        navCtrl.regenerateScramble();
        settingsModal.refreshActiveViews();
        return true;
      case "action:toggleAllowAUF":
        e.preventDefault();
        s.allowAUF = !s.allowAUF;
        appStore.saveSettings();
        settingsModal.renderToggles();
        navCtrl.regenerateScramble();
        return true;
      case "action:toggleShowReflection":
        e.preventDefault();
        appStore.setShowReflection(!s.showReflection);
        return true;
      case "action:toggleOhHand":
        e.preventDefault();
        appStore.setOhHand((s.ohHand || "left") === "left" ? "right" : "left");
        return true;
      case "action:toggleDark":
        e.preventDefault();
        cubeStage.setDarkMode(!s.darkMode);
        return true;
      case "action:toggleAdvancedMode": {
        e.preventDefault();
        const curMode = s.statsDisplayMode || (s.showStatsPanel === false ? "none" : (s.advancedMode ? "advanced" : "basic"));
        const nextMode = curMode === "none" ? "basic" : curMode === "basic" ? "advanced" : "none";
        appStore.setStatsDisplayMode(nextMode);
        const label = nextMode === "none" ? "None" : nextMode === "basic" ? "Basic" : "Advanced";
        showToast(`Stats mode: ${label}`, "info", 1800);
        return true;
      }
      case "action:toggleFocusMode": {
        e.preventDefault();
        if (!s.focusMode && !timerActive) {
          navCtrl?.setMode?.("solve");
        }
        appStore.setFocusMode(!s.focusMode);
        const zenCombo = appStore.getKeyboardShortcuts()?.["action:toggleFocusMode"] || "";
        const zenKeyText = formatKeyCombo(zenCombo);
        showToast(
          appStore.state.focusMode
            ? (zenKeyText ? `Zen mode: On (${zenKeyText} to exit)` : "Zen mode: On")
            : "Zen mode: Off",
          "info",
          1800
        );
        return true;
      }
      case "action:openSettings":
        e.preventDefault();
        settingsModal.open();
        return true;
      case "action:openShortcuts":
        e.preventDefault();
        shortcutsModal.open();
        return true;
      case "action:resetAngle":
        e.preventDefault();
        cubeStage.resetCubeOrientation();
        return true;
      case "action:penaltyPlus2":
        if (!timerActive) return false;
        e.preventDefault();
        timerCtrl.toggleLastSolvePenalty("+2");
        return true;
      case "action:penaltyDnf":
        if (!timerActive) return false;
        e.preventDefault();
        timerCtrl.toggleLastSolvePenalty("DNF");
        return true;
      case "action:undoFreeMove":
        if ((s.mode === "study" || (s.mode === "practice" && !timerActive && !isSimulateViewMode(s))) && !(actionId in overrides)) return false;
        if (freeMovesCtrl.getUserMoves().length === 0) return false;
        e.preventDefault();
        freeMovesCtrl.undoLastFreeMove();
        return true;
      case "action:resetFreeMoves":
        e.preventDefault();
        freeMovesCtrl.resetFreeMovesToScramble();
        return true;
      case "action:resetFreeSolved":
        e.preventDefault();
        freeMovesCtrl.resetFreeMovesToSolved();
        return true;
      default:
        return false;
    }
  }

  return handleCustomShortcutKeyDown;
}

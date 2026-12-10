// Solve Timer Controller: Space/touch hold-to-arm, 15s inspection, Smart Cube auto-start/stop, and GAN Timer phase tracking

import { ganTimer, computeSolvePhaseSplits } from '../../ganTimer.js';
import { stackmatTimer } from '../../stackmatTimer.js';
import { smartCube } from '../../smartCube.js';
import { ensureSolveCfop } from '../../cfopAnalyzer.js';
import { ensureSolveTwoByTwo } from '../../twoByTwoAnalyzer.js';
import { MAX_SOLVES, isTimerViewMode, isExperimentalEnabled, sanitizePostSolveCooldownSec } from '../../state/appStore.js';
import { getEffectiveSessionTimingMode, normalizeSessionTimingMode } from '../../state/sessionStore.js';
import { playInspectionCallout, cancelInspectionCallout, startMetronome, stopMetronome, playPauseAlert } from '../../services/audioService.js';
import { formatSolveTime, formatSolveDisplay } from '../../services/htmlUtils.js';
import { applySolvePenalty, countMovesForMetric, sanitizeTurnMetric, sanitizeDoubleTurnDelayMs } from '../../services/solveStats.js';
import { getSolveFingerprint } from '../../services/syncMerge.js';
import { recordTombstone } from '../../services/syncStorage.js';
import { showToast } from '../../ui/toastService.js';

const PARTIAL_CUBE_TARGETS = new Set(["layer", "face", "cross", "f2l", "oll"]);
export const TOUCH_HOLD_MS = 200;
const TOUCH_MOVE_CANCEL_PX = 10;
export const TOUCH_CANCEL_SLIDE_PX = 50;
const SINGLE_QUARTER_MOVE_RE = /^[UDLRFBMESudlrfb]'?$/;
const DOUBLE_MOVE_RE = /^[UDLRFBMESudlrfb]2'?$/;
const ROTATION_MOVE_RE = /^[xyz](?:2'|2|')?$/i;

export function isInstantTimedDrillMode(state = {}) {
  return Boolean(
    state &&
    state.mode === "practice" &&
    state.trainSubMode === "timed-drill" &&
    state.solveTarget !== "timer-drill"
  );
}

export function createTimerController({
  appStore,
  solveReplayViewer,
  getSolvePanel = () => null,
  getStatsCtrl = () => null,
  getNavCtrl = () => null,
  getSmartCubeUi = () => null,
  getDisconnectAlertView = () => null,
  getSessionLimitCtrl = () => null,
  nowFn = () => performance.now()
} = {}) {
  const solveSurface = typeof document !== "undefined" ? document.getElementById("solveSurface") : null;
  const solveTimerPad = typeof document !== "undefined" ? (document.getElementById("solveTimerPad") || solveSurface) : null;
  const solveOverlay = typeof document !== "undefined" ? document.getElementById("solveOverlay") : null;
  const solveOverlayTime = typeof document !== "undefined" ? document.getElementById("solveOverlayTime") : null;
  const solveOverlayHint = typeof document !== "undefined" ? document.getElementById("solveOverlayHint") : null;
  const solveOverlayCancelBtn = typeof document !== "undefined" ? document.getElementById("solveOverlayCancelBtn") : null;
  const solveLiveStats = typeof document !== "undefined" ? document.getElementById("solveLiveStats") : null;
  const solveLiveMovesCount = typeof document !== "undefined" ? document.getElementById("solveLiveMovesCount") : null;
  const solveLiveTps = typeof document !== "undefined" ? document.getElementById("solveLiveTps") : null;
  const solvePostSummary = typeof document !== "undefined" ? document.getElementById("solvePostSummary") : null;
  const solvePostReplayBtn = typeof document !== "undefined" ? document.getElementById("solvePostReplayBtn") : null;
  const solvePenaltyOkBtn = typeof document !== "undefined" ? document.getElementById("solvePenaltyOkBtn") : null;
  const solvePenaltyPlus2Btn = typeof document !== "undefined" ? document.getElementById("solvePenaltyPlus2Btn") : null;
  const solvePenaltyDnfBtn = typeof document !== "undefined" ? document.getElementById("solvePenaltyDnfBtn") : null;
  const solveDeleteLastBtn = typeof document !== "undefined" ? document.getElementById("solveDeleteLastBtn") : null;

  let solveState = "idle"; // "idle" | "inspecting" | "armed" | "running"
  let solveStart = 0;
  let solveRaf = 0;
  let solveInspectionStart = 0;
  let solveInspectionInterval = 0;
  let solveArmTimeout = 0;
  let solvePenalty = null; // null | "+2" | "DNF"
  let solveWarning8Played = false;
  let solveWarning12Played = false;
  let overlayHideOnPointerUp = false;
  let swallowNextClick = false;
  let swallowClickTimeout = 0;
  let pendingTouchHold = null; // { pointerId, startX, startY, timerId, forInspection }
  let activeOverlayPointer = null; // { pointerId, startX, startY }
  let lastInputType = "keyboard"; // "keyboard" | "mouse" | "touch"
  let armedByInput = null; // null | "keyboard" | "mouse" | "touch"
  let lastSolveFinishedAt = 0;
  let cooldownUiTimeout = 0;
  let liveFaceTurnCount = 0;
  let liveLastMove = null; // { str, t, merged }

  function getPostSolveCooldownMs() {
    return sanitizePostSolveCooldownSec(appStore?.state?.postSolveCooldownSec) * 1000;
  }

  function getPostSolveCooldownRemainingMs(now = nowFn()) {
    const cooldownMs = getPostSolveCooldownMs();
    if (cooldownMs <= 0 || lastSolveFinishedAt <= 0 || now < lastSolveFinishedAt) return 0;
    return Math.max(0, cooldownMs - (now - lastSolveFinishedAt));
  }

  function isInPostSolveCooldown() {
    return getPostSolveCooldownRemainingMs() > 0;
  }

  function armPostSolveCooldown(stoppedAt = nowFn()) {
    lastSolveFinishedAt = stoppedAt;
    clearTimeout(cooldownUiTimeout);
    const cooldownMs = getPostSolveCooldownMs();
    if (cooldownMs <= 0) {
      solveTimerPad?.classList.remove("is-cooldown");
      return;
    }
    if (solveTimerPad) {
      solveTimerPad.classList.add("is-cooldown");
      cooldownUiTimeout = setTimeout(() => {
        solveTimerPad?.classList.remove("is-cooldown");
      }, cooldownMs);
    }
  }

  function clearPostSolveCooldown() {
    lastSolveFinishedAt = 0;
    clearTimeout(cooldownUiTimeout);
    solveTimerPad?.classList.remove("is-cooldown");
  }

  function armSwallowNextClick() {
    swallowNextClick = true;
    clearTimeout(swallowClickTimeout);
    swallowClickTimeout = setTimeout(() => { swallowNextClick = false; }, 350);
  }

  function clearPendingTouchHold() {
    if (pendingTouchHold) {
      if (pendingTouchHold.timerId) clearTimeout(pendingTouchHold.timerId);
      pendingTouchHold = null;
    }
    solveTimerPad?.classList.remove("is-touch-holding");
  }

  // External hardware timer (GAN Smart Timer / Stackmat G5), Spacebar/Touch & Smart Cube split timestamps
  let solveTimerDriven = false;
  let solveTimerSource = ""; // "" | "GAN Smart Timer" | "Stackmat G5" | "Spacebar" | "Touch"
  let solveTimerStartTs = 0;

  function isExternalTimerConnected() {
    return ganTimer.isConnected() || stackmatTimer.isConnected();
  }

  function getConnectedExternalTimerName() {
    if (stackmatTimer.isConnected()) return "Stackmat G5";
    if (ganTimer.isConnected()) return "GAN Smart Timer";
    return "";
  }

  function isHardwareTimerSource(source) {
    return source === "GAN Smart Timer" || source === "Stackmat G5";
  }

  function getOverlayExternalPrompt(prefix = "") {
    const extName = getConnectedExternalTimerName();
    if (!extName) {
      return lastInputType === "touch" ? `${prefix}Hold to arm` : `${prefix}Hold Space when ready`;
    }
    return `${prefix}Start the ${extName} when ready`;
  }

  function getInspectCancelHint() {
    const suffix = lastInputType === "touch" ? "Swipe or tap Cancel" : "Esc to cancel";
    return `${getOverlayExternalPrompt()} · ${suffix}`;
  }
  let solveFirstMoveTs = 0;
  let solveCubeSolvedTs = 0;
  let solveMoveOrigin = 0;
  let solveInspectionMs = null;
  let trackedSolveMoves = [];

  function resetLiveMoveCounter() {
    liveFaceTurnCount = 0;
    liveLastMove = null;
  }

  function advanceLiveMoveCounter(move, t, split, isRotation) {
    const str = String(move || "").trim();
    if (!str) return liveFaceTurnCount;
    const isRot = Boolean(isRotation) || ROTATION_MOVE_RE.test(str);
    if (isRot) return liveFaceTurnCount;

    const metric = sanitizeTurnMetric(appStore.state.turnMetric);
    const delayMs = sanitizeDoubleTurnDelayMs(appStore.state.doubleTurnDelayMs);
    if (metric === "qtm") {
      liveFaceTurnCount += DOUBLE_MOVE_RE.test(str) ? 2 : 1;
      liveLastMove = { str, t, merged: false };
      return liveFaceTurnCount;
    }
    if (liveLastMove && !liveLastMove.merged && liveLastMove.str === str && SINGLE_QUARTER_MOVE_RE.test(str)) {
      const dt = (t != null && liveLastMove.t != null && t >= liveLastMove.t)
        ? (t - liveLastMove.t)
        : (split != null ? split : 0);
      if (dt <= delayMs) {
        liveLastMove = { str: `${str[0]}2`, t, merged: true };
        return liveFaceTurnCount;
      }
    }
    liveFaceTurnCount += 1;
    liveLastMove = { str, t, merged: false };
    return liveFaceTurnCount;
  }

  function resetTimerPhaseTracking() {
    solveTimerDriven = false;
    solveTimerSource = "";
    solveTimerStartTs = 0;
    solveFirstMoveTs = 0;
    solveCubeSolvedTs = 0;
    solveMoveOrigin = 0;
    solveInspectionMs = null;
    resetLiveMoveCounter();
  }

  function getRunningOverlayHint() {
    const isVirtualCube = Boolean(smartCube.getStatus().connected && smartCube.isVirtual);
    if (solveTimerDriven) {
      const isHardwareTimer = isHardwareTimerSource(solveTimerSource);
      if (solveCubeSolvedTs) {
        return isHardwareTimer
          ? `✓ Cube solved · Put it down & stop the ${solveTimerSource}`
          : "✓ Cube solved · Put it down & press Space or tap to stop";
      }
      const base = isHardwareTimer
        ? `Stop the ${solveTimerSource} to finish · Esc to cancel`
        : (isVirtualCube
          ? "Virtual cube active · Press Space to stop · Esc to cancel"
          : "Pick up cube & solve · Press any key or tap to stop · Esc to cancel");
      if (solvePenalty === "+2") return `Running (+2 penalty) · ${base}`;
      if (solvePenalty === "DNF") return `Running (DNF) · ${base}`;
      return base;
    }
    const stopHint = lastInputType === "touch"
      ? "Tap anywhere to stop · × Cancel"
      : (isVirtualCube
        ? "Press Space, tap, or solve cube to stop"
        : "Any key, tap, or solve cube to stop");
    return solvePenalty === "+2"
      ? `Running (+2 penalty) · ${stopHint}`
      : (solvePenalty === "DNF" ? `Running (DNF) · ${stopHint}` : stopHint);
  }

  function hideSolveOverlay() {
    overlayHideOnPointerUp = false;
    if (solveOverlay) {
      solveOverlay.hidden = true;
      solveOverlay.className = "solve-overlay";
    }
    if (solveOverlayCancelBtn) solveOverlayCancelBtn.hidden = true;
    getDisconnectAlertView()?.renderAlerts?.();
  }

  function startSolveInspection({ bypassCooldown = false } = {}) {
    const s = appStore.state;
    if (!isTimerViewMode(s) || solveState !== "idle" || (!bypassCooldown && isInPostSolveCooldown())) return;
    if (bypassCooldown) clearPostSolveCooldown();
    solveState = "inspecting";
    solvePenalty = null;
    solveWarning8Played = false;
    solveWarning12Played = false;
    solveInspectionStart = performance.now();

    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    if (solveOverlay) {
      solveOverlay.className = "solve-overlay inspecting";
      solveOverlay.hidden = false;
    }
    if (solveOverlayCancelBtn) solveOverlayCancelBtn.hidden = false;
    if (solveOverlayTime) solveOverlayTime.textContent = "15";
    if (solveOverlayHint) {
      solveOverlayHint.textContent = getInspectCancelHint();
    }
    getDisconnectAlertView()?.renderAlerts?.();

    clearInterval(solveInspectionInterval);
    solveInspectionInterval = setInterval(() => {
      if (solveState !== "inspecting" && solveState !== "armed") return;
      const elapsedSec = Math.floor((performance.now() - solveInspectionStart) / 1000);
      const remaining = 15 - elapsedSec;

      if (remaining > 0) {
        if (solveState === "inspecting" && solveOverlayTime) {
          solveOverlayTime.textContent = String(remaining);
        }
        if (remaining <= 7 && remaining > 3 && !solveWarning8Played) {
          solveWarning8Played = true;
          playInspectionCallout(8, appStore?.state?.inspectionAudioMode);
          solveOverlay?.classList.add("warning-8");
        }
        if (remaining <= 3 && !solveWarning12Played) {
          solveWarning12Played = true;
          playInspectionCallout(12, appStore?.state?.inspectionAudioMode);
          solveOverlay?.classList.remove("warning-8");
          solveOverlay?.classList.add("warning-12");
        }
      } else if (remaining <= 0 && remaining >= -2) {
        solvePenalty = "+2";
        solveOverlay?.classList.remove("warning-8", "warning-12");
        solveOverlay?.classList.add("penalty-plus2");
        if (solveState === "inspecting" && solveOverlayTime) solveOverlayTime.textContent = "+2";
        if (solveOverlayHint) {
          solveOverlayHint.textContent = getOverlayExternalPrompt("+2 penalty · ");
        }
      } else {
        solvePenalty = "DNF";
        solveOverlay?.classList.remove("warning-8", "warning-12", "penalty-plus2");
        solveOverlay?.classList.add("penalty-dnf");
        if (solveState === "inspecting" && solveOverlayTime) solveOverlayTime.textContent = "DNF";
        if (solveOverlayHint) solveOverlayHint.textContent = "Inspection exceeded 17s (DNF)";
        clearInterval(solveInspectionInterval);
        solveInspectionInterval = 0;
      }
    }, 100);
  }

  let lastTimingBlockToastAt = 0;
  function showTimingModeToast(msg) {
    const t = nowFn();
    if (t - lastTimingBlockToastAt >= 2800) {
      lastTimingBlockToastAt = t;
      showToast(msg, "warning", 3400);
    }
  }

  function isNoTimerSession() {
    return getEffectiveSessionTimingMode(appStore.getActiveSession?.()) === "cube";
  }

  function isNoTimerSmartCubeBlocked() {
    return isNoTimerSession() && smartCube.getStatus().connected;
  }

  function armSolve(inputSource = null) {
    const s = appStore.state;
    if (!isTimerViewMode(s) || (solveState !== "idle" && solveState !== "inspecting")) return;
    if (solveState === "idle" && isInPostSolveCooldown()) return;
    if (s.solveTarget === "cll" && !s.currentCaseId) return;
    if (isExternalTimerConnected()) return;
    if (isNoTimerSmartCubeBlocked()) {
      showTimingModeToast("This session is set to No Timer (Smart Cube) — just turn the cube to start, or switch to a With Timer session.");
      return;
    }

    solveState = "armed";
    armedByInput = inputSource || lastInputType || "keyboard";
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    if (solveOverlay) {
      solveOverlay.hidden = false;
      solveOverlay.classList.add("armed");
    }
    if (solveOverlayCancelBtn) solveOverlayCancelBtn.hidden = false;
    if (solveOverlayTime) {
      solveOverlayTime.textContent = solvePenalty === "+2" ? "+2" : (solvePenalty === "DNF" ? "DNF" : "0.00");
    }
    if (solveOverlayHint) {
      solveOverlayHint.textContent = lastInputType === "touch"
        ? "Release to start · Slide away to cancel"
        : "Release to start · Esc to cancel";
    }
    getDisconnectAlertView()?.renderAlerts?.();
  }

  function startSolve(fromSmartCube = false, { timerDriven = false, timerSource = "", startTs = null, bypassCooldown = false } = {}) {
    const autoStart = fromSmartCube || timerDriven;
    if (!autoStart && solveState !== "armed") return;
    if (autoStart && solveState !== "inspecting" && solveState !== "idle" && solveState !== "armed") return;
    if (autoStart && solveState === "idle" && !bypassCooldown && isInPostSolveCooldown()) return;
    if (bypassCooldown) clearPostSolveCooldown();

    solveState = "running";
    armedByInput = null;
    activeOverlayPointer = null;
    cancelInspectionCallout();
    clearInterval(solveInspectionInterval);
    solveInspectionInterval = 0;
    clearTimeout(solveArmTimeout);

    solveStart = startTs != null ? startTs : performance.now();
    solveInspectionMs = solveInspectionStart > 0 ? Math.max(0, Math.round(solveStart - solveInspectionStart)) : null;
    solveInspectionStart = 0;
    solveTimerDriven = Boolean(timerDriven);
    solveTimerSource = timerDriven ? (timerSource || "GAN Smart Timer") : "";
    solveTimerStartTs = timerDriven ? solveStart : 0;
    solveCubeSolvedTs = 0;

    const keepPreTimerMoves = timerDriven && solveFirstMoveTs > 0 && trackedSolveMoves.length > 0;
    if (!keepPreTimerMoves) {
      trackedSolveMoves = [];
      solveFirstMoveTs = 0;
      solveMoveOrigin = solveStart;
      resetLiveMoveCounter();
    }

    getSmartCubeUi()?.calibrateGyro?.();
    if (appStore.state.metronomeEnabled && isExperimentalEnabled(appStore.state, "metronome")) {
      startMetronome(appStore.state.metronomeBpm);
    }

    if (solveOverlay) {
      solveOverlay.className = "solve-overlay";
      solveOverlay.hidden = false;
    }
    if (solveOverlayCancelBtn) solveOverlayCancelBtn.hidden = false;
    if (solveOverlayHint) solveOverlayHint.textContent = getRunningOverlayHint();
    if (solveLiveStats) solveLiveStats.hidden = false;
    if (solveLiveMovesCount) solveLiveMovesCount.textContent = `${trackedSolveMoves.length} moves`;
    if (solveLiveTps) solveLiveTps.textContent = "0.00 TPS";
    if (solvePostSummary) solvePostSummary.hidden = true;
    getDisconnectAlertView()?.renderAlerts?.();

    const tick = () => {
      if (solveState !== "running") return;
      if (solveOverlayTime) solveOverlayTime.textContent = formatSolveTime(performance.now() - solveStart);
      if (typeof requestAnimationFrame === "function") solveRaf = requestAnimationFrame(tick);
    };
    if (typeof requestAnimationFrame === "function") tick();
  }

  function startSolveImmediatelyFromScramble() {
    startSolve(true, { timerDriven: false, bypassCooldown: true });
  }

  function stopSolve(byPointer, { hardwareMs = null, stopTs = null } = {}) {
    if (solveState !== "running") return;
    const s = appStore.state;
    const localStopTs = stopTs != null ? stopTs : performance.now();
    const localMs = localStopTs - solveStart;
    const rawMs = Number.isFinite(hardwareMs) && hardwareMs > 0 ? hardwareMs : localMs;
    solveState = "idle";
    armPostSolveCooldown(nowFn());
    stopMetronome();
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(solveRaf);
    clearInterval(solveInspectionInterval);

    const hasMoves = trackedSolveMoves && trackedSolveMoves.length > 0;
    const smartHwScramble = (hasMoves && smartCube.getStatus().connected && smartCube.currentHardwareScramble)
      ? smartCube.currentHardwareScramble
      : "";
    const scr = smartHwScramble || s.scrambleMoves || s.currentSolveScramble || s.scramble;
    const isCaseTarget = ["cll", "pll", "oll", "f2l", "ortega", "eg1", "eg2", "lbl", "coll", "cmll", "wv", "parity", "timer-drill"].includes(s.solveTarget);
    const metricOpts = {
      turnMetric: sanitizeTurnMetric(s.turnMetric),
      doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(s.doubleTurnDelayMs)
    };
    const faceMoveCount = hasMoves ? countMovesForMetric(trackedSolveMoves, metricOpts) : null;
    const moveCount = hasMoves ? (faceMoveCount > 0 ? faceMoveCount : trackedSolveMoves.length) : null;
    const smartCubeName = hasMoves ? (smartCube.deviceName || (smartCube.isVirtual ? "Virtual Keyboard Cube" : "Smart Cube")) : null;

    let finalMs = Math.round(rawMs);
    if (solvePenalty === "+2") finalMs += 2000;

    // Evaluate unfinished Smart Cube state on full-cube targets (+2 if 1 HTM move away, DNF otherwise)
    const expectsSolvedCube = !PARTIAL_CUBE_TARGETS.has(s.solveTarget);
    const smartCubeTracked = smartCube.getStatus().connected && (solveTimerDriven || hasMoves);
    let unsolvedFinishState = null;
    if (expectsSolvedCube && smartCubeTracked && !solveCubeSolvedTs) {
      const finishState = typeof smartCube.evaluateFinishState === "function"
        ? smartCube.evaluateFinishState()
        : (smartCube.isCubeSolved() ? "solved" : "DNF");
      if (finishState === "+2") {
        unsolvedFinishState = "+2";
        if (solvePenalty !== "DNF") {
          if (solvePenalty !== "+2") finalMs += 2000;
          solvePenalty = "+2";
        }
      } else if (finishState === "DNF") {
        unsolvedFinishState = "DNF";
        solvePenalty = "DNF";
        finalMs = Math.round(rawMs);
      }
    }

    const hadTimerStart = solveTimerDriven || solveTimerStartTs > 0;
    let phases = null;
    if (hadTimerStart) {
      phases = computeSolvePhaseSplits({
        timerStartTs: solveTimerStartTs,
        firstMoveTs: hasMoves ? solveFirstMoveTs : 0,
        solvedTs: (hasMoves && !unsolvedFinishState) ? (solveCubeSolvedTs || (!solveTimerDriven ? localStopTs : 0)) : 0,
        timerStopTs: solveTimerDriven ? localStopTs : 0
      });
    }
    const tpsBaseMs = phases?.cubeMs != null ? phases.cubeMs : rawMs;
    const tps = hasMoves && tpsBaseMs > 0 ? Number((moveCount / (tpsBaseMs / 1000)).toFixed(2)) : null;

    const resolvedTimingMode = hadTimerStart
      ? "timer"
      : ((hasMoves || smartCubeName)
          ? "cube"
          : (getEffectiveSessionTimingMode(appStore.getActiveSession?.()) === "cube" ? "cube" : "timer"));

    const lastSolve = {
      uid: "s-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
      puzzle: s.currentPuzzle,
      track: s.currentTrackId,
      target: s.solveTarget,
      timingMode: resolvedTimingMode,
      id: isCaseTarget ? (s.currentCaseId || null) : null,
      ms: finalMs,
      rawMs: Math.round(rawMs),
      penalty: solvePenalty,
      at: Date.now(),
      scramble: scr,
      moves: hasMoves ? [...trackedSolveMoves] : null,
      moveCount,
      tps,
      smartCube: smartCubeName
    };
    if (unsolvedFinishState) {
      lastSolve.finishState = unsolvedFinishState;
    }
    if (solveInspectionMs != null) {
      lastSolve.inspectionMs = solveInspectionMs;
    }
    if (hadTimerStart) {
      lastSolve.timer = solveTimerSource || "GAN Smart Timer";
      lastSolve.pickupMs = phases.pickupMs;
      lastSolve.cubeMs = phases.cubeMs;
      lastSolve.putdownMs = phases.putdownMs;
      smartCube.logDiag("TIMER_SOLVE_DONE", {
        timer: lastSolve.timer,
        rawMs: lastSolve.rawMs,
        inspectionMs: lastSolve.inspectionMs,
        ...phases
      });
    }

    solveInspectionStart = 0;
    solvePenalty = null;
    // Ensure active session matches puzzle/target before recording solve so targets never mix
    const activeSess = appStore.getActiveSession?.();
    if (
      activeSess &&
      ((activeSess.puzzle || "222") !== (lastSolve.puzzle || s.currentPuzzle || "222") ||
        (activeSess.target || "full") !== (lastSolve.target || "full"))
    ) {
      appStore.selectOrCreateSessionForTarget?.(lastSolve.target || "full");
    }
    s.lastSolve = lastSolve;
    resetTimerPhaseTracking();
    ensureSolveCfop(lastSolve, metricOpts);
    if ((lastSolve.puzzle || s.currentPuzzle) === "222") {
      ensureSolveTwoByTwo(lastSolve, {
        twoByTwoMethod: s.twoByTwoMethod || "cll",
        layerTargetFaces: s.layerTargetFaces,
        ...metricOpts
      });
    }
    s.sessionLogPage = 1;

    const solves = appStore.getSolves();
    solves.push(lastSolve);
    if (Number.isFinite(MAX_SOLVES) && solves.length > MAX_SOLVES) {
      solves.splice(0, solves.length - MAX_SOLVES);
    }
    appStore.setSolves(solves);

    if (solveOverlayTime) solveOverlayTime.textContent = formatSolveDisplay(lastSolve);
    if (solveLiveStats) solveLiveStats.hidden = true;
    if (hasMoves && solvePostSummary && solvePostReplayBtn) {
      solvePostSummary.hidden = false;
      solvePostReplayBtn.onclick = () => solveReplayViewer.open(lastSolve, "Latest Solve Replay");
    }

    if (byPointer) {
      overlayHideOnPointerUp = true;
      setTimeout(() => { if (overlayHideOnPointerUp) hideSolveOverlay(); }, 500);
    } else {
      hideSolveOverlay();
    }

    const scUi = getSmartCubeUi();
    getSolvePanel()?.setScrambleSource?.("");
    if (unsolvedFinishState) {
      scUi?.setNeedsCubeReset?.(unsolvedFinishState);
      getSolvePanel()?.renderSolvePanel?.();
      getStatsCtrl()?.updateStatsTable?.();
      scUi?.updateSmartCubeIndicator?.();
      if (unsolvedFinishState === "+2") {
        showToast("+2 penalty — cube was 1 move away from solved. Finish solving & reset the cube for the next scramble.", "warning", 5000);
      } else {
        showToast(`DNF (${formatSolveTime(rawMs)}) — cube was not solved. Solve & reset the cube for the next scramble.`, "error", 5500);
      }
      getSessionLimitCtrl()?.onSolveFinished?.({ counted: true });
      return;
    }
    scUi?.setSmartCubeStage?.("scrambling");
    getSolvePanel()?.renderSolvePanel?.();
    getStatsCtrl()?.updateStatsTable?.();
    getNavCtrl()?.regenerateScramble?.();
    getSessionLimitCtrl()?.onSolveFinished?.({ counted: true });
  }

  function cancelSolve() {
    clearPendingTouchHold();
    activeOverlayPointer = null;
    armedByInput = null;
    solveState = "idle";
    stopMetronome();
    const scUi = getSmartCubeUi();
    scUi?.setSmartCubeStage?.("scrambling");
    scUi?.clearScrambleCorrectionDelay?.();
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(solveRaf);
    cancelInspectionCallout();
    clearInterval(solveInspectionInterval);
    solveInspectionInterval = 0;
    clearTimeout(solveArmTimeout);
    solveInspectionStart = 0;
    solvePenalty = null;
    trackedSolveMoves = [];
    resetTimerPhaseTracking();
    if (solveLiveStats) solveLiveStats.hidden = true;
    hideSolveOverlay();
    if (smartCube.getStatus().connected) {
      scUi?.resetScrambleTracker?.(appStore.state.currentSolveScramble, false);
      scUi?.renderSmartScrambleAssistant?.();
    }
    getSolvePanel()?.renderSolvePanel?.();
    getSessionLimitCtrl()?.onSolveFinished?.({ counted: false });
  }

  function handleSmartCubeSolved() {
    const s = appStore.state;
    const scUi = getSmartCubeUi();
    if (isTimerViewMode(s) && solveState === "idle" && scUi?.getSmartCubeStage?.() === "needs_reset") {
      scUi.completeCubeReset?.();
      return;
    }
    if (isTimerViewMode(s) && solveState === "idle" && scUi?.getSmartCubeStage?.() === "scrambling") {
      if (scUi?.needsAutoResetOnSolved?.()) {
        scUi.clearScrambleCorrectionDelay();
        smartCube.setScramble("", s.currentPuzzle);
        scUi.resetScrambleTracker(s.currentSolveScramble, false);
        smartCube.logDiag("SCRAMBLE_AUTO_RESET_ON_SOLVED", { scramble: s.currentSolveScramble });
        scUi.renderSmartScrambleAssistant();
      }
      return;
    }
    if (!isTimerViewMode(s) || solveState !== "running") return;
    if (!trackedSolveMoves || trackedSolveMoves.length === 0) return;
    if (solveTimerDriven) {
      if (!solveFirstMoveTs || solveCubeSolvedTs) return;
      solveCubeSolvedTs = performance.now();
      smartCube.logDiag("TIMER_CUBE_SOLVED", { sinceTimerStart: Math.round(solveCubeSolvedTs - solveTimerStartTs) });
      solveOverlay?.classList.add("cube-solved");
      if (solveOverlayHint) solveOverlayHint.textContent = getRunningOverlayHint();
      scUi?.updateSmartCubeIndicator?.();
      return;
    }
    if (solveTimerStartTs > 0 && !solveCubeSolvedTs) {
      solveCubeSolvedTs = performance.now();
    }
    stopSolve(false);
    scUi?.setSmartCubeStage?.("scrambling");
    scUi?.updateSmartCubeIndicator?.();
  }

  function showGanTimerHandsOverlay(state) {
    const s = appStore.state;
    if (!isTimerViewMode(s) || (solveState !== "idle" && solveState !== "inspecting")) return;
    if (isNoTimerSession()) {
      if (state === "GET_SET") {
        showTimingModeToast("This session is set to No Timer — switch to a With Timer session to use the Smart Timer.");
      }
      return;
    }
    if (solveState === "idle" && isInPostSolveCooldown()) return;
    if (s.solveTarget === "cll" && !s.currentCaseId) return;
    if (solveOverlay) {
      solveOverlay.hidden = false;
      solveOverlay.classList.remove("gan-hands-on", "armed");
      solveOverlay.classList.add(state === "GET_SET" ? "armed" : "gan-hands-on");
    }
    if (solveState === "idle") {
      if (solveOverlayTime) solveOverlayTime.textContent = "0.00";
      if (solveOverlayCancelBtn) solveOverlayCancelBtn.hidden = true;
    }
    if (solveOverlayHint) {
      solveOverlayHint.textContent = state === "GET_SET"
        ? "Ready · Release the timer to start"
        : "Hands on timer · Hold until green…";
    }
    getDisconnectAlertView()?.renderAlerts?.();
  }

  function clearGanTimerHandsOverlay() {
    solveOverlay?.classList.remove("gan-hands-on", "armed");
    if (!isTimerViewMode(appStore.state)) return;
    if (solveState === "idle") {
      hideSolveOverlay();
    } else if (solveState === "inspecting" && solveOverlayHint) {
      solveOverlayHint.textContent = getInspectCancelHint();
    }
  }

  function startTimerDrivenSolve(ts, { timerSource = "" } = {}) {
    const s = appStore.state;
    if (isNoTimerSession()) {
      showTimingModeToast("This session is set to No Timer — switch to a With Timer session to use the Smart Timer.");
      return;
    }
    const scUi = getSmartCubeUi();
    if (!isTimerViewMode(s) || solveState === "running") return;
    if (s.solveTarget === "cll" && !s.currentCaseId) return;
    if (smartCube.getStatus().connected && scUi?.getSmartCubeStage?.() === "needs_reset") {
      showToast("Solve & reset your smart cube first (or click ↺ Cube Solved / Reset).", "warning", 3000);
      return;
    }
    const cubeTracking = smartCube.getStatus().connected &&
      (scUi?.getSmartCubeStage?.() === "inspecting" || scUi?.getSmartCubeStage?.() === "ready");
    if (cubeTracking) {
      scUi.setSmartCubeStage("solving");
    } else {
      trackedSolveMoves = [];
      solveFirstMoveTs = 0;
    }
    const resolvedSource = timerSource || getConnectedExternalTimerName() || "GAN Smart Timer";
    startSolve(false, { timerDriven: true, timerSource: resolvedSource, startTs: ts });
    if (!cubeTracking && solveLiveStats) solveLiveStats.hidden = true;
    smartCube.logDiag("TIMER_RUNNING", { timerSource: resolvedSource, cubeTracking, preTurns: trackedSolveMoves.length });
    scUi?.updateSmartCubeIndicator?.();
  }

  function startManualArmedSolve(source = "Spacebar") {
    const s = appStore.state;
    const scUi = getSmartCubeUi();
    const stage = scUi?.getSmartCubeStage?.();
    if (smartCube.getStatus().connected && stage === "needs_reset") {
      solveState = "idle";
      hideSolveOverlay();
      showToast("Solve & reset your smart cube first (or click ↺ Cube Solved / Reset).", "warning", 3000);
      return;
    }
    const cubeTracking = smartCube.getStatus().connected &&
      (stage === "inspecting" || stage === "ready");
    const explicitSessionTiming = normalizeSessionTimingMode(appStore.getActiveSession?.()?.timingMode);
    const useHandlingTimerMode = cubeTracking && (explicitSessionTiming === "timer" || (explicitSessionTiming !== "cube" && !isInstantTimedDrillMode(s)));

    if (useHandlingTimerMode) {
      scUi?.setSmartCubeStage?.("solving");
      startSolve(false, { timerDriven: true, timerSource: source });
      smartCube.logDiag("TIMER_RUNNING", { timerSource: source, cubeTracking: true });
      scUi?.updateSmartCubeIndicator?.();
    } else if (cubeTracking) {
      scUi?.setSmartCubeStage?.("solving");
      startSolve(false, { timerDriven: false });
      smartCube.logDiag("DRILL_TIMER_RUNNING", { timerSource: source, cubeTracking: true });
      scUi?.updateSmartCubeIndicator?.();
    } else {
      startSolve(false);
    }
  }

  function onGanTimerDisconnectedMidSolve(sourceName = "") {
    if (solveState === "running" && solveTimerDriven) {
      const label = (sourceName || solveTimerSource || "GAN TIMER").toUpperCase();
      solveTimerDriven = false;
      solveOverlay?.classList.remove("cube-solved");
      if (solveOverlayHint) {
        solveOverlayHint.textContent = `⚠️ ${label} DISCONNECTED! Press any key or tap to stop`;
      }
    } else {
      clearGanTimerHandsOverlay();
    }
  }

  function onSolveKeyDown(e) {
    const s = appStore.state;
    if (!isTimerViewMode(s)) return false;
    if (solveState === "running") {
      if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) {
        return false;
      }
      if (solveTimerDriven && isHardwareTimerSource(solveTimerSource)) {
        e.preventDefault();
        if (e.key === "Escape") cancelSolve();
        return true;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        cancelSolve();
        return true;
      }
      const isVirtualCube = Boolean(smartCube.getStatus().connected && smartCube.isVirtual);
      if (isVirtualCube) {
        if (e.code === "Space") {
          e.preventDefault();
          stopSolve(false);
          return true;
        }
        return false;
      }
      e.preventDefault();
      stopSolve(false);
      return true;
    }
    if (e.key === "Escape" && (solveState === "inspecting" || solveState === "armed")) {
      e.preventDefault();
      cancelSolve();
      return true;
    }
    if (e.code === "Space") {
      e.preventDefault();
      if (e.repeat) return true;
      lastInputType = "keyboard";
      if (solveState === "idle") {
        if (isInPostSolveCooldown()) return true;
        if (smartCube.getStatus().connected && getSmartCubeUi()?.getSmartCubeStage?.() === "needs_reset") {
          showToast("Solve & reset your smart cube first (or click ↺ Cube Solved / Reset).", "warning", 3000);
          return true;
        }
        if (s.solveInspection) startSolveInspection();
        else armSolve("keyboard");
        return true;
      }
      if (solveState === "inspecting") {
        clearTimeout(solveArmTimeout);
        solveArmTimeout = setTimeout(() => {
          if (solveState === "inspecting") armSolve("keyboard");
        }, 150);
      }
      return true;
    }
    return false;
  }

  function onSolveKeyUp(e) {
    if (!isTimerViewMode(appStore.state)) return false;
    if (e.code === "Space") {
      e.preventDefault();
      clearTimeout(solveArmTimeout);
      if (solveState === "armed") {
        startManualArmedSolve("Spacebar");
      }
      return true;
    }
    return false;
  }

  function toggleLastSolvePenalty(targetPenalty, { toggle = true } = {}) {
    const solves = appStore.getSolves();
    const last = appStore.state.lastSolve;
    if (!last || !solves.length) return;
    applySolvePenalty(last, targetPenalty, { toggle });
    const latestInSession = solves[solves.length - 1];
    if (latestInSession && latestInSession !== last &&
      ((last.uid && latestInSession.uid === last.uid) || (latestInSession.at === last.at))) {
      applySolvePenalty(latestInSession, targetPenalty, { toggle });
    }
    appStore.setSolves(solves);
    getSolvePanel()?.renderSolvePanel?.();
    getStatsCtrl()?.updateStatsTable?.();
  }

  function recordPreTurn(move) {
    const now = performance.now();
    if (!solveFirstMoveTs) {
      solveFirstMoveTs = now;
      solveMoveOrigin = now;
      trackedSolveMoves = [];
    }
    const t = Math.round(now - solveMoveOrigin);
    const prevT = trackedSolveMoves.length > 0 ? trackedSolveMoves[trackedSolveMoves.length - 1].t : 0;
    trackedSolveMoves.push({ move, t, split: trackedSolveMoves.length ? Math.max(10, t - prevT) : 0 });
    smartCube.logDiag("TIMER_PRE_TURN", { move, count: trackedSolveMoves.length });
  }

  function startSolveFromFirstSmartMove(move) {
    startSolve(true);
    solveFirstMoveTs = solveStart;
    trackedSolveMoves = [{ move, t: 0, split: 0 }];
    resetLiveMoveCounter();
    const count = advanceLiveMoveCounter(move, 0, 0, false);
    if (solveLiveMovesCount) solveLiveMovesCount.textContent = `${count} move${count === 1 ? "" : "s"}`;
    if (solveLiveTps) solveLiveTps.textContent = "0.00 TPS";
  }

  function recordRunningMove(move, isRotation) {
    if (solveTimerDriven && getSmartCubeUi()?.getSmartCubeStage?.() !== "solving") return null;
    const now = performance.now();
    if (solveTimerDriven || solveTimerStartTs > 0) {
      if (isRotation && !solveFirstMoveTs) return null;
      if (!solveFirstMoveTs) {
        solveFirstMoveTs = now;
        solveMoveOrigin = now;
        smartCube.logDiag("TIMER_FIRST_TURN", { pickupMs: Math.round(now - solveTimerStartTs) });
        getSmartCubeUi()?.updateSmartCubeIndicator?.();
      }
      if (solveCubeSolvedTs) {
        solveCubeSolvedTs = 0;
        solveOverlay?.classList.remove("cube-solved");
        if (solveOverlayHint) solveOverlayHint.textContent = getRunningOverlayHint();
        getSmartCubeUi()?.updateSmartCubeIndicator?.();
      }
    } else {
      if (isRotation && !solveFirstMoveTs) return null;
      if (!isRotation && !solveFirstMoveTs) {
        solveFirstMoveTs = now;
      }
    }
    const elapsed = Math.round(now - solveMoveOrigin);
    let prevFaceT = null;
    for (let i = trackedSolveMoves.length - 1; i >= 0; i--) {
      if (!trackedSolveMoves[i].isRotation) {
        prevFaceT = trackedSolveMoves[i].t;
        break;
      }
    }
    const split = isRotation
      ? 0
      : (prevFaceT != null ? Math.max(10, elapsed - prevFaceT) : Math.max(0, elapsed));
    trackedSolveMoves.push({ move, t: elapsed, split, isRotation: Boolean(isRotation) });
    if (appStore.state.pauseAlertEnabled && isExperimentalEnabled(appStore.state, "metronome") && !isRotation && split >= 400) {
      playPauseAlert();
    }
    const faceTurnCount = advanceLiveMoveCounter(move, elapsed, split, Boolean(isRotation));
    if (solveLiveMovesCount) solveLiveMovesCount.textContent = `${faceTurnCount} moves`;
    if (solveLiveTps) {
      const tps = elapsed > 0 ? (faceTurnCount / (elapsed / 1000)).toFixed(2) : "0.00";
      solveLiveTps.textContent = `${tps} TPS`;
    }
    return trackedSolveMoves.length;
  }

  function recordSmartRotation(rotMove) {
    if (solveState !== "running" || !rotMove) return null;
    if (solveTimerDriven && getSmartCubeUi()?.getSmartCubeStage?.() !== "solving") return null;
    if (!solveFirstMoveTs) return null;
    const elapsed = Math.max(0, Math.round(performance.now() - solveMoveOrigin));
    trackedSolveMoves.push({ move: rotMove, t: elapsed, split: 0, isRotation: true });
    return trackedSolveMoves.length;
  }

  // Pointer & penalty button bindings (attached only to #solveTimerPad above inline stats)
  solveTimerPad?.addEventListener("pointerdown", e => {
    if (
      e.target.closest("button") ||
      e.target.closest("input") ||
      e.target.closest("label") ||
      e.target.closest("select") ||
      e.target.closest(".bt-disconnect-banner") ||
      e.target.closest(".solve-inline-recent-stats") ||
      e.target.closest(".cfop-step-table-wrap") ||
      e.target.closest(".solve-post-summary") ||
      e.target.closest(".solve-last-actions") ||
      e.target.closest(".smart-cube-solve-indicator")
    ) return;
    if (!isTimerViewMode(appStore.state) || solveState !== "idle" || isInPostSolveCooldown()) return;
    if (smartCube.getStatus().connected && getSmartCubeUi()?.getSmartCubeStage?.() === "needs_reset") {
      showToast("Solve & reset your smart cube first (or click ↺ Cube Solved / Reset).", "warning", 3000);
      return;
    }

    lastInputType = e.pointerType === "mouse" ? "mouse" : "touch";

    if (e.pointerType === "mouse") {
      e.preventDefault();
      if (appStore.state.solveInspection) startSolveInspection();
      else armSolve("mouse");
      return;
    }

    // On touch/pen: when inspection is enabled, a clean stationary tap starts inspection on release;
    // when inspection is off, require a TOUCH_HOLD_MS stationary hold so scrolling never arms the timer.
    clearPendingTouchHold();
    solveTimerPad.classList.add("is-touch-holding");
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    if (appStore.state.solveInspection) {
      pendingTouchHold = { pointerId, startX, startY, timerId: 0, forInspection: true };
      return;
    }
    const timerId = setTimeout(() => {
      if (!pendingTouchHold || pendingTouchHold.pointerId !== pointerId) return;
      clearPendingTouchHold();
      if (!isTimerViewMode(appStore.state) || solveState !== "idle") return;
      activeOverlayPointer = { pointerId, startX, startY };
      armSolve("touch");
    }, TOUCH_HOLD_MS);
    pendingTouchHold = { pointerId, startX, startY, timerId, forInspection: false };
  });

  solveOverlay?.addEventListener("pointerdown", e => {
    if (e.target.closest("#solveOverlayCancelBtn")) {
      e.preventDefault();
      e.stopPropagation();
      cancelSolve();
      armSwallowNextClick();
      return;
    }
    e.preventDefault();
    lastInputType = e.pointerType === "mouse" ? "mouse" : "touch";
    if (!isTimerViewMode(appStore.state)) return;
    if (solveState === "running") {
      if (solveTimerDriven && isHardwareTimerSource(solveTimerSource)) return;
      stopSolve(true);
      return;
    }
    if (solveState === "inspecting") {
      const ptrInput = e.pointerType === "mouse" ? "mouse" : "touch";
      if (e.pointerType !== "mouse") {
        activeOverlayPointer = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY };
      }
      clearTimeout(solveArmTimeout);
      solveArmTimeout = setTimeout(() => {
        if (solveState === "inspecting") armSolve(ptrInput);
      }, 150);
    }
  });

  if (typeof document !== "undefined") {
    document.addEventListener("pointermove", e => {
      if (pendingTouchHold && e.pointerId === pendingTouchHold.pointerId) {
        if (Math.hypot(e.clientX - pendingTouchHold.startX, e.clientY - pendingTouchHold.startY) > TOUCH_MOVE_CANCEL_PX) {
          clearPendingTouchHold();
        }
      }
      if (activeOverlayPointer && (e?.pointerId == null || e.pointerId === activeOverlayPointer.pointerId)) {
        const dist = Math.hypot(e.clientX - activeOverlayPointer.startX, e.clientY - activeOverlayPointer.startY);
        if (solveState === "inspecting" && dist > TOUCH_MOVE_CANCEL_PX) {
          clearTimeout(solveArmTimeout);
        }
        if ((solveState === "inspecting" || solveState === "armed") && dist >= TOUCH_CANCEL_SLIDE_PX) {
          activeOverlayPointer = null;
          cancelSolve();
          armSwallowNextClick();
        }
      }
    }, { passive: true });
    document.addEventListener("pointerup", e => {
      const pending = pendingTouchHold;
      const matchesPending = Boolean(pending && (e?.pointerId == null || e.pointerId === pending.pointerId));
      if (matchesPending) clearPendingTouchHold();
      if (activeOverlayPointer && (e?.pointerId == null || e.pointerId === activeOverlayPointer.pointerId)) {
        activeOverlayPointer = null;
      }
      if (!isTimerViewMode(appStore.state)) return;
      clearTimeout(solveArmTimeout);
      if (matchesPending && pending.forInspection && solveState === "idle") {
        const moved = (typeof e?.clientX === "number" && typeof e?.clientY === "number")
          ? Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY)
          : 0;
        if (moved <= TOUCH_MOVE_CANCEL_PX) {
          startSolveInspection();
          armSwallowNextClick();
        }
        return;
      }
      if (solveState === "armed" && armedByInput !== "keyboard") {
        startManualArmedSolve(armedByInput === "mouse" ? "Mouse" : "Touch");
      } else if (overlayHideOnPointerUp) {
        hideSolveOverlay();
        armSwallowNextClick();
      }
    });
    document.addEventListener("pointercancel", () => {
      clearPendingTouchHold();
      activeOverlayPointer = null;
      if (isTimerViewMode(appStore.state) && (solveState === "armed" || solveState === "inspecting")) {
        cancelSolve();
      }
    });
    document.addEventListener("click", e => {
      if (swallowNextClick) {
        swallowNextClick = false;
        e.stopPropagation();
        e.preventDefault();
      }
    }, true);
  }

  solveOverlayCancelBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (isTimerViewMode(appStore.state)) cancelSolve();
  });

  const blurIfPointer = (btn, e) => {
    if (e && e.detail > 0) btn?.blur?.();
  };
  solvePenaltyOkBtn?.addEventListener("click", (e) => {
    toggleLastSolvePenalty(null, { toggle: false });
    blurIfPointer(solvePenaltyOkBtn, e);
  });
  solvePenaltyPlus2Btn?.addEventListener("click", (e) => {
    toggleLastSolvePenalty("+2", { toggle: true });
    blurIfPointer(solvePenaltyPlus2Btn, e);
  });
  solvePenaltyDnfBtn?.addEventListener("click", (e) => {
    toggleLastSolvePenalty("DNF", { toggle: true });
    blurIfPointer(solvePenaltyDnfBtn, e);
  });
  solveDeleteLastBtn?.addEventListener("click", (e) => {
    blurIfPointer(solveDeleteLastBtn, e);
    const solves = appStore.getSolves();
    const last = appStore.state.lastSolve;
    if (!last || !solves.length) return;
    const removed = solves.pop();
    const fp = getSolveFingerprint(removed);
    if (fp) recordTombstone("solves", fp);
    appStore.state.lastSolve = solves.length ? solves[solves.length - 1] : null;
    appStore.setSolves(solves);
    getSolvePanel()?.renderSolvePanel?.();
    getStatsCtrl()?.updateStatsTable?.();
    showToast("Deleted last solve.", "info", 2000);
  });

  return {
    getSolveState: () => solveState,
    isTimerDriven: () => solveTimerDriven,
    getTimerSource: () => solveTimerSource,
    getSolveStartTs: () => solveStart,
    getTimerStartTs: () => solveTimerStartTs,
    getFirstMoveTs: () => solveFirstMoveTs,
    getCubeSolvedTs: () => solveCubeSolvedTs,
    getTrackedMoveTokens: () => trackedSolveMoves.map(m => m.move),
    getTrackedMoveCount: () => trackedSolveMoves.length,
    getOverlayHintSetter: (msg) => { if (solveOverlayHint) solveOverlayHint.textContent = msg; },
    startSolveInspection,
    armSolve,
    startSolve,
    startSolveImmediatelyFromScramble,
    stopSolve,
    cancelSolve,
    handleSmartCubeSolved,
    showGanTimerHandsOverlay,
    clearGanTimerHandsOverlay,
    startTimerDrivenSolve,
    onGanTimerDisconnectedMidSolve,
    onSolveKeyDown,
    onSolveKeyUp,
    recordPreTurn,
    startSolveFromFirstSmartMove,
    recordRunningMove,
    recordSmartRotation,
    resetTimerPhaseTracking,
    toggleLastSolvePenalty,
    isInPostSolveCooldown,
    getPostSolveCooldownRemainingMs
  };
}

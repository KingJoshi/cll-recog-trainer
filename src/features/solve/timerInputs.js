// Translate keyboard and pointer gestures into timer transitions. Hardware
// starts and stops are delivered separately by the device controllers.
import { smartCube } from "../../smartCube.js";
import { isTimerViewMode } from "../../state/appStore.js";
import { showToast } from "../../ui/toastService.js";

export const TOUCH_HOLD_MS = 200;
const TOUCH_MOVE_CANCEL_PX = 10;
export const TOUCH_CANCEL_SLIDE_PX = 50;

export function createTimerInputs({
  appStore, solveTimerPad, solveOverlay, solveOverlayCancelBtn,
  getSmartCubeUi, getState, setInputType, armedBy, hardwareRunning,
  shouldHideOverlay, hideSolveOverlay, isInPostSolveCooldown,
  armSolve, startSolveInspection, startManualArmedSolve, stopSolve, cancelSolve
}) {
  let solveArmTimeout = 0;
  let swallowNextClick = false;
  let swallowClickTimeout = 0;
  let pendingTouchHold = null; // { pointerId, startX, startY, timerId, forInspection }
  let activeOverlayPointer = null; // { pointerId, startX, startY }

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

  function onSolveKeyDown(e) {
    const s = appStore.state;
    if (!isTimerViewMode(s)) return false;
    if (getState() === "running") {
      if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) {
        return false;
      }
      if (hardwareRunning()) {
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
    if (e.key === "Escape" && (getState() === "inspecting" || getState() === "armed")) {
      e.preventDefault();
      cancelSolve();
      return true;
    }
    if (e.code === "Space") {
      e.preventDefault();
      if (e.repeat) return true;
      setInputType("keyboard");
      if (getState() === "idle") {
        if (isInPostSolveCooldown()) return true;
        if (smartCube.getStatus().connected && getSmartCubeUi()?.getSmartCubeStage?.() === "needs_reset") {
          showToast("Solve & reset your smart cube first (or click ↺ Cube Solved / Reset).", "warning", 3000);
          return true;
        }
        if (s.solveInspection) startSolveInspection();
        else armSolve("keyboard");
        return true;
      }
      if (getState() === "inspecting") {
        clearTimeout(solveArmTimeout);
        solveArmTimeout = setTimeout(() => {
          if (getState() === "inspecting") armSolve("keyboard");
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
      if (getState() === "armed") {
        startManualArmedSolve("Spacebar");
      }
      return true;
    }
    return false;
  }

  // Attach holds to the timer pad only, leaving result actions independent.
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
    if (!isTimerViewMode(appStore.state) || getState() !== "idle" || isInPostSolveCooldown()) return;
    if (smartCube.getStatus().connected && getSmartCubeUi()?.getSmartCubeStage?.() === "needs_reset") {
      showToast("Solve & reset your smart cube first (or click ↺ Cube Solved / Reset).", "warning", 3000);
      return;
    }

    setInputType(e.pointerType === "mouse" ? "mouse" : "touch");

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
      if (!isTimerViewMode(appStore.state) || getState() !== "idle") return;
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
    setInputType(e.pointerType === "mouse" ? "mouse" : "touch");
    if (!isTimerViewMode(appStore.state)) return;
    if (getState() === "running") {
      if (hardwareRunning()) return;
      stopSolve(true);
      return;
    }
    if (getState() === "inspecting") {
      const ptrInput = e.pointerType === "mouse" ? "mouse" : "touch";
      if (e.pointerType !== "mouse") {
        activeOverlayPointer = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY };
      }
      clearTimeout(solveArmTimeout);
      solveArmTimeout = setTimeout(() => {
        if (getState() === "inspecting") armSolve(ptrInput);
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
        if (getState() === "inspecting" && dist > TOUCH_MOVE_CANCEL_PX) {
          clearTimeout(solveArmTimeout);
        }
        if ((getState() === "inspecting" || getState() === "armed") && dist >= TOUCH_CANCEL_SLIDE_PX) {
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
      if (matchesPending && pending.forInspection && getState() === "idle") {
        const moved = (typeof e?.clientX === "number" && typeof e?.clientY === "number")
          ? Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY)
          : 0;
        if (moved <= TOUCH_MOVE_CANCEL_PX) {
          startSolveInspection();
          armSwallowNextClick();
        }
        return;
      }
      if (getState() === "armed" && armedBy() !== "keyboard") {
        startManualArmedSolve(armedBy() === "mouse" ? "Mouse" : "Touch");
      } else if (shouldHideOverlay()) {
        hideSolveOverlay();
        armSwallowNextClick();
      }
    });
    document.addEventListener("pointercancel", () => {
      clearPendingTouchHold();
      activeOverlayPointer = null;
      if (isTimerViewMode(appStore.state) && (getState() === "armed" || getState() === "inspecting")) {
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

  function resetInputs() {
    clearPendingTouchHold();
    activeOverlayPointer = null;
    clearTimeout(solveArmTimeout);
  }

  return { onSolveKeyDown, onSolveKeyUp, resetInputs };
}

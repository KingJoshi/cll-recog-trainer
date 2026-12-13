// Single unified keyboard router (replaces multiple colliding document/window key listeners)
// Priority: active modal -> ignore editable fields -> active replay viewer -> active mode -> Free Face Turns

export function isEditableElement(target) {
  if (!target) return false;
  const tag = String(target.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(target.isContentEditable);
}

export function createKeyboardRouter({
  modalManager = null,
  getMode = () => "solve",
  isTimerActive = null,
  isTimerIdle = () => true,
  isSimulateActive = null,
  isReplayOpen = () => false,
  onReplayKey = () => false,
  isQuickSimOpen = () => false,
  onQuickSimKey = () => false,
  onSolveKeyDown = () => false,
  onSolveKeyUp = () => false,
  onSimulateKeyDown = () => false,
  onPracticeKeyDown = () => false,
  onCustomShortcutKeyDown = () => false,
  onFreeMoveKeyDown = () => false
} = {}) {
  let pointerFocus = null;
  const controls = "button, a[href], summary, [role=button]";
  const trackPointer = e => { pointerFocus = e.target?.closest?.(controls); };
  const clearPointer = e => { if (!e || e.target === pointerFocus) pointerFocus = null; };

  function nativeActivation(e, target) {
    if (e.key === "Tab") clearPointer();
    return isTimerIdle() && (e.code === "Space" || e.key === "Enter") &&
      target !== pointerFocus && target?.matches?.(controls);
  }

  function handleKeyDown(e) {
    // 1. Active modal (Escape closes top modal, Tab stays trapped inside it)
    if (modalManager?.hasOpenModal?.()) {
      modalManager.handleKeyDown(e);
      const topEl = modalManager.getTopModal?.()?.el || null;
      const topId = topEl?.id || "";
      if (isReplayOpen() && (!topId || topId === "replayModal") && e.key !== "Escape" && e.key !== "Tab") {
        onReplayKey(e);
      } else if (isQuickSimOpen() && (!topId || topId === "quickSimModal") && e.key !== "Escape" && e.key !== "Tab") {
        onQuickSimKey(e);
      }
      return true;
    }

    // 2. Active Replay or QuickSim modal (if open independently)
    if (isReplayOpen()) {
      onReplayKey(e);
      return true;
    }
    if (isQuickSimOpen()) {
      onQuickSimKey(e);
      return true;
    }

    // 3. Do not intercept hotkeys while typing inside inputs
    const target = e.target || (typeof document !== "undefined" ? document.activeElement : null);
    if (isEditableElement(target) || nativeActivation(e, target)) {
      return false;
    }

    const mode = getMode();
    const timerActive = typeof isTimerActive === "function" ? Boolean(isTimerActive()) : mode === "solve";
    const simActive = typeof isSimulateActive === "function" ? Boolean(isSimulateActive()) : mode === "simulate";

    // 4. Mode-specific handlers (e.g. Solve / Timed Drill timer Space hold/stop, Simulate transport, Recognition Practice)
    if (timerActive && onSolveKeyDown(e)) return true;
    if (simActive && onSimulateKeyDown(e)) return true;
    if (mode === "practice" && !timerActive && !simActive && onPracticeKeyDown(e)) return true;

    // 5. Customizable global & virtual-cube keyboard shortcuts
    if (onCustomShortcutKeyDown(e)) return true;

    // 6. Global Free Face Turns hotkeys fallback
    if (onFreeMoveKeyDown(e)) return true;

    return false;
  }

  function handleKeyUp(e) {
    if (modalManager?.hasOpenModal?.() || isReplayOpen()) return false;
    const target = e.target || (typeof document !== "undefined" ? document.activeElement : null);
    if (isEditableElement(target) || nativeActivation(e, target)) return false;

    const timerActive = typeof isTimerActive === "function" ? Boolean(isTimerActive()) : getMode() === "solve";
    if (timerActive) {
      return Boolean(onSolveKeyUp(e));
    }
    return false;
  }

  function mount(target = typeof document !== "undefined" ? document : null) {
    if (!target || typeof target.addEventListener !== "function") return () => {};
    target.addEventListener("pointerdown", trackPointer, true);
    target.addEventListener("focusout", clearPointer, true);
    target.addEventListener("keydown", handleKeyDown, true);
    target.addEventListener("keyup", handleKeyUp);
    return () => {
      target.removeEventListener("pointerdown", trackPointer, true);
      target.removeEventListener("focusout", clearPointer, true);
      target.removeEventListener("keydown", handleKeyDown, true);
      target.removeEventListener("keyup", handleKeyUp);
    };
  }

  return {
    handleKeyDown,
    handleKeyUp,
    mount
  };
}

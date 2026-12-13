const CASE_TARGETS = new Set([
  "cll", "pll", "oll", "f2l", "ortega", "eg1", "eg2", "lbl", "coll", "cmll", "wv", "parity", "timer-drill"
]);

// Keep the source independent of the requested session type and of later device changes.
export function captureSolve(state, { fromSmartCube, timerDriven, timerSource, hardwareScramble } = {}) {
  const cubeStart = fromSmartCube && !timerDriven;
  return {
    sessionId: state.activeSessionId,
    puzzle: state.currentPuzzle,
    track: state.currentTrackId,
    target: state.solveTarget,
    id: CASE_TARGETS.has(state.solveTarget) ? state.currentCaseId || null : null,
    timingMode: cubeStart ? "cube" : "timer",
    inputSource: cubeStart ? "Smart Cube" : timerSource || (timerDriven ? "GAN Smart Timer" : "Spacebar"),
    scramble: state.scrambleMoves || state.currentSolveScramble || state.scramble,
    hardwareScramble
  };
}

export function buildSolveRecord(context, result) {
  const { sessionId, hardwareScramble, ...fields } = context;
  const { moves, rawMs, inspectionMs, finishState, phases, ...record } = result;
  return {
    ...fields,
    ...record,
    rawMs: Math.round(rawMs),
    scramble: (moves?.length && hardwareScramble) || fields.scramble,
    moves: moves?.length ? [...moves] : null,
    ...(finishState ? { finishState } : {}),
    ...(inspectionMs != null ? { inspectionMs } : {}),
    ...(phases ? {
      timer: fields.inputSource,
      pickupMs: phases.pickupMs, cubeMs: phases.cubeMs, putdownMs: phases.putdownMs
    } : {})
  };
}

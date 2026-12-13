// Solve Details Modal (scramble, GAN phases, CFOP breakdown, move tape, and 3D replay trigger)

import { initCfopAnalyzer, ensureSolveCfop } from '../../cfopAnalyzer.js';
import { initTwoByTwoAnalyzer, ensureSolveTwoByTwo } from '../../twoByTwoAnalyzer.js';
import { escapeHtml, formatSolveDate, formatSolveDisplay, formatCfopSplitMs } from '../../services/htmlUtils.js';
import { applySolvePenalty, normalizeSolvePenalty, countMovesForMetric, sanitizeTurnMetric, sanitizeDoubleTurnDelayMs } from '../../services/solveStats.js';
import { getSolveFingerprint } from '../../services/syncMerge.js';
import { recordTombstone } from '../../services/syncStorage.js';
import { showToast } from '../../ui/toastService.js';
import { copyTextWithButtonFeedback } from '../../services/clipboard.js';
import { findLayerSolutions, findFaceSolutions, normalizeFMoveMode } from '../../layerSolver.js';
import { findBarTriggerLayerSolutions } from '../../barLayerSolver.js';
import { loadScrambleDisplay } from '../../cube/scrambleDisplayLoader.js';
import { applyColorsTo3DCube } from '../../caseVisualizer.js';
import { parseScrambleInput, cleanAlg } from '../../algParser.js';
import { ICON_POPUP_SIM } from '../../ui/transportIcons.js';
import { renderCfopStepTable } from '../solve/cfopBreakdownRenderer.js';
import { formatLayerSolutionBadge, renderLayerFMoveBadge, renderLayerSolutionMovesHtml, formatLayerSolutionCopyText } from '../solve/layerSolutionFormat.js';

const ALL_222_FACES = ["white", "yellow", "green", "blue", "red", "orange"];

function capitalizeFace(str) {
  if (!str) return "";
  return String(str).charAt(0).toUpperCase() + String(str).slice(1);
}

export function createSolveDetailModal({
  appStore,
  modalManager,
  solveReplayViewer,
  getSolvePanel = () => null,
  getNavCtrl = () => null,
  getSimulatorCtrl = () => null,
  getStatsCtrl = () => null,
  getSessionModal = () => null,
  onQuickSimSolutions = null
} = {}) {
  const modal = typeof document !== "undefined" ? document.getElementById("solveDetailModal") : null;
  const titleEl = typeof document !== "undefined" ? document.getElementById("solveModalTitle") : null;
  const timeEl = typeof document !== "undefined" ? document.getElementById("solveModalTime") : null;
  const scrambleEl = typeof document !== "undefined" ? document.getElementById("solveModalScramble") : null;
  const dateEl = typeof document !== "undefined" ? document.getElementById("solveModalDate") : null;
  const noteInput = typeof document !== "undefined" ? document.getElementById("solveModalNoteInput") : null;
  const phasesField = typeof document !== "undefined" ? document.getElementById("solveModalPhasesField") : null;
  const phasesLabel = typeof document !== "undefined" ? document.getElementById("solveModalPhasesLabel") : null;
  const phasesContent = typeof document !== "undefined" ? document.getElementById("solveModalPhasesContent") : null;
  const cfopField = typeof document !== "undefined" ? document.getElementById("solveModalCfopField") : null;
  const cfopLabel = typeof document !== "undefined" ? document.getElementById("solveModalCfopLabel") : null;
  const cfopContent = typeof document !== "undefined" ? document.getElementById("solveModalCfopContent") : null;
  const betterLayerField = typeof document !== "undefined" ? document.getElementById("solveModalBetterLayerField") : null;
  const betterLayerLabel = typeof document !== "undefined" ? document.getElementById("solveModalBetterLayerLabel") : null;
  const betterStyleGroup = typeof document !== "undefined" ? document.getElementById("solveModalBetterStyleGroup") : null;
  const betterStyleOptBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterStyleOptBtn") : null;
  const betterStyleBarBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterStyleBarBtn") : null;
  const betterFMoveGroup = typeof document !== "undefined" ? document.getElementById("solveModalBetterFMoveGroup") : null;
  const betterFMoveNoBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterFMoveNoBtn") : null;
  const betterFMoveSledgeBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterFMoveSledgeBtn") : null;
  const betterFMoveAllBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterFMoveAllBtn") : null;
  const betterLayerScopeMyBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterScopeMyBtn") : null;
  const betterLayerScopeAllBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterScopeAllBtn") : null;
  const toggleHideBadBtn = typeof document !== "undefined" ? document.getElementById("solveModalToggleHideBadBtn") : null;
  const betterLayerSummary = typeof document !== "undefined" ? document.getElementById("solveModalBetterLayerSummary") : null;
  const betterCubeWrap = typeof document !== "undefined" ? document.getElementById("solveModalBetter3dWrap") : null;
  const betterPlayBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterPlayBtn") : null;
  const betterScrambleBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterScrambleBtn") : null;
  const betterResetCamBtn = typeof document !== "undefined" ? document.getElementById("solveModalBetterResetCamBtn") : null;
  const better3dCaption = typeof document !== "undefined" ? document.getElementById("solveModalBetter3dCaption") : null;
  const betterLayerList = typeof document !== "undefined" ? document.getElementById("solveModalBetterLayerList") : null;
  const movesField = typeof document !== "undefined" ? document.getElementById("solveModalMovesField") : null;
  const movesCountEl = typeof document !== "undefined" ? document.getElementById("solveModalMovesCount") : null;
  const tpsEl = typeof document !== "undefined" ? document.getElementById("solveModalTps") : null;
  const deviceEl = typeof document !== "undefined" ? document.getElementById("solveModalDevice") : null;
  const movesTapeEl = typeof document !== "undefined" ? document.getElementById("solveModalMovesTape") : null;
  const deleteBtn = typeof document !== "undefined" ? document.getElementById("solveModalDeleteBtn") : null;
  const replayBtn = typeof document !== "undefined" ? document.getElementById("solveModalReplayBtn") : null;
  const reanalyzeBtn = typeof document !== "undefined" ? document.getElementById("solveModalReanalyzeBtn") : null;
  const closeBtn = typeof document !== "undefined" ? document.getElementById("solveModalCloseBtn") : null;
  const dismissBtn = typeof document !== "undefined" ? document.getElementById("solveModalDismissBtn") : null;
  const penaltyOkBtn = typeof document !== "undefined" ? document.getElementById("solveModalPenaltyOkBtn") : null;
  const penaltyPlus2Btn = typeof document !== "undefined" ? document.getElementById("solveModalPenaltyPlus2Btn") : null;
  const penaltyDnfBtn = typeof document !== "undefined" ? document.getElementById("solveModalPenaltyDnfBtn") : null;
  const copyScrambleBtn = typeof document !== "undefined" ? document.getElementById("solveModalCopyScrambleBtn") : null;
  const reattemptBtn = typeof document !== "undefined" ? document.getElementById("solveModalReattemptBtn") : null;
  const simBtn = typeof document !== "undefined" ? document.getElementById("solveModalSimBtn") : null;

  let activeSolve = null;
  let activeSolveNum = null;
  let activeTwoByTwoAnalysis = null;
  let betterLayerRenderGen = 0;
  let betterLayerScope = "configured"; // "configured" | "all"
  let betterLayerShowAll = false;
  let currentBetterSolutions = [];

  let betterCubeEl = null;
  let betterCubeMountGen = 0;
  let betterCubeLoadGen = 0;
  let betterCubeIndexer = null;
  let activeBetterSolIdx = -1;
  let betterSetupMoveCount = 0;
  let betterCombinedMoveCount = 0;
  let betterIsPlaying = false;
  let betterAtEnd = false;

  function buildBetterSolString(sol) {
    if (!sol) return "";
    const insp = sol.inspection || sol.insp;
    const prefix = insp && insp !== "none" ? `${insp} ` : "";
    return `${prefix}${sol.moves || ""}`.trim();
  }

  function parseAlgMoves(str) {
    const raw = String(str || "").trim();
    if (!raw) return [];
    const parsed = parseScrambleInput(raw);
    return parsed.ok ? parsed.moves : cleanAlg(raw).split(/\s+/).filter(Boolean);
  }

  function syncBetter3dControls(sol = null) {
    const activeSol = sol || (activeBetterSolIdx >= 0 ? currentBetterSolutions[activeBetterSolIdx] : null);
    const hasOption = Boolean(activeSol && activeBetterSolIdx >= 0);
    if (betterPlayBtn) {
      betterPlayBtn.hidden = !hasOption;
      betterPlayBtn.textContent = betterIsPlaying ? "⏸ Pause" : "▶ Play";
    }
    if (betterScrambleBtn) {
      betterScrambleBtn.hidden = !hasOption;
    }
    if (better3dCaption) {
      better3dCaption.textContent = hasOption
        ? `${capitalizeFace(activeSol.face)} (${activeSol.moveCount}m) · Drag to rotate`
        : "Scrambled state · Drag cube to rotate";
    }
  }

  function syncPreviewRowHighlight() {
    if (!betterLayerList) return;
    betterLayerList.querySelectorAll(".solve-better-layer-row").forEach((row) => {
      const idx = Number(row.dataset.betterIdx);
      row.classList.toggle("is-previewing", Number.isFinite(idx) && idx === activeBetterSolIdx);
    });
  }

  function attachBetterPlayerListeners(el) {
    if (!el?.player?.experimentalModel) return;
    try {
      el.player.experimentalModel.indexer.addFreshListener((idx) => {
        if (betterCubeEl === el) betterCubeIndexer = idx;
      });
      el.player.experimentalModel.detailedTimelineInfo.addFreshListener((info) => {
        if (betterCubeEl !== el || !modal || modal.hidden) return;
        betterAtEnd = Boolean(info.atEnd);
      });
      el.player.experimentalModel.coarseTimelineInfo.addFreshListener((info) => {
        if (betterCubeEl !== el || !modal || modal.hidden) return;
        betterIsPlaying = Boolean(info.playing);
        syncBetter3dControls();
      });
    } catch {}
  }

  async function seekBetterCubeToSetup(lGen = betterCubeLoadGen) {
    if (!betterCubeEl?.player) return;
    try {
      const idx = betterCubeIndexer || (await betterCubeEl.player.experimentalModel.indexer.get());
      if (lGen !== betterCubeLoadGen || !modal || modal.hidden || !betterCubeEl?.player) return;
      betterCubeIndexer = idx;
      betterCubeEl.player.pause?.();
      betterIsPlaying = false;
      if (betterSetupMoveCount <= 0) {
        betterCubeEl.player.controller?.jumpToStart?.({ flash: false });
        betterAtEnd = betterCombinedMoveCount === 0;
      } else if (betterSetupMoveCount >= betterCombinedMoveCount) {
        betterCubeEl.player.controller?.jumpToEnd?.({ flash: false });
        betterAtEnd = true;
      } else {
        const targetIdx = betterSetupMoveCount - 1;
        const endTs = idx.indexToMoveStartTimestamp(targetIdx) + idx.moveDuration(targetIdx);
        betterCubeEl.player.experimentalModel.timestampRequest.set(endTs);
        betterAtEnd = false;
      }
      syncBetter3dControls();
    } catch {}
  }

  async function mountBetter3dCube(scrambleStr, { solution = null, solIdx = -1, autoPlay = false } = {}) {
    if (!betterCubeWrap || !activeSolve) return;
    const targetSolve = activeSolve;
    const mGen = ++betterCubeMountGen;
    const lGen = ++betterCubeLoadGen;

    const setupMoves = parseAlgMoves(scrambleStr);
    const solMoves = parseAlgMoves(buildBetterSolString(solution));
    const combinedMoves = [...setupMoves, ...solMoves];

    activeBetterSolIdx = solution && solIdx >= 0 ? solIdx : -1;
    betterSetupMoveCount = setupMoves.length;
    betterCombinedMoveCount = combinedMoves.length;
    betterIsPlaying = false;
    betterAtEnd = solMoves.length === 0;
    syncBetter3dControls(solution);
    syncPreviewRowHighlight();

    const tempoScale = appStore?.state?.simSpeed ?? 1;
    const hintFacelets = appStore?.state?.showReflection ? "floating" : "none";
    const combinedStr = combinedMoves.join(" ");

    if (!betterCubeEl) {
      betterCubeWrap.innerHTML = `<div class="quick-sim-loading">Loading 3D cube...</div>`;
      try {
        const SD = await loadScrambleDisplay();
        if (!SD || mGen !== betterCubeMountGen || !modal || modal.hidden || activeSolve !== targetSolve) return;
        const el = new SD();
        el.event = "222";
        el.visualization = "3D";
        el.scramble = combinedStr;
        if (el.player) {
          el.player.hintFacelets = hintFacelets;
          el.player.tempoScale = tempoScale;
        }
        betterCubeWrap.innerHTML = "";
        betterCubeWrap.appendChild(el);
        betterCubeEl = el;
        betterCubeIndexer = null;
        applyColorsTo3DCube(el);
        attachBetterPlayerListeners(el);
      } catch (err) {
        console.warn("Solve detail 3D preview failed to mount:", err);
        return;
      }
    } else {
      try {
        betterCubeEl.player?.pause?.();
        if (betterCubeEl.player) {
          betterCubeEl.player.hintFacelets = hintFacelets;
          betterCubeEl.player.tempoScale = tempoScale;
        }
        betterCubeEl.scramble = combinedStr;
        applyColorsTo3DCube(betterCubeEl);
        betterCubeIndexer = null;
      } catch {}
    }

    await seekBetterCubeToSetup(lGen);
    if (autoPlay && solMoves.length > 0 && lGen === betterCubeLoadGen && !modal.hidden && activeSolve === targetSolve) {
      setTimeout(() => {
        if (lGen !== betterCubeLoadGen || !modal || modal.hidden || activeSolve !== targetSolve) return;
        try { betterCubeEl?.player?.play?.(); } catch {}
      }, 60);
    }
  }

  async function resetBetter3dCamera() {
    if (!betterCubeEl?.player) return;
    try {
      const p = await betterCubeEl.player.experimentalCurrentThreeJSPuzzleObject?.();
      if (p) {
        p.quaternion.set(0, 0, 0, 1);
        p.rotation.set(0, 0, 0);
        p.scheduleRenderCallback?.();
      }
    } catch {}
    try {
      betterCubeEl.player.cameraLatitude = 35;
      betterCubeEl.player.cameraLongitude = 30;
      betterCubeEl.player.cameraDistance = 6;
    } catch {}
    try {
      betterCubeEl.player.experimentalModel?.twistySceneModel?.orbitCoordinatesRequest?.set?.("auto");
    } catch {}
  }

  function teardownBetter3dCube() {
    betterCubeMountGen++;
    betterCubeLoadGen++;
    try { betterCubeEl?.player?.pause?.(); } catch {}
    if (betterCubeWrap) betterCubeWrap.innerHTML = "";
    betterCubeEl = null;
    betterCubeIndexer = null;
    activeBetterSolIdx = -1;
    betterSetupMoveCount = 0;
    betterCombinedMoveCount = 0;
    betterIsPlaying = false;
    betterAtEnd = false;
    syncBetter3dControls(null);
  }

  function syncBetterStyleButtons(goalMode = "layer") {
    const isFace = goalMode === "face";
    const style = appStore?.state?.layerSolutionStyle === "bar" ? "bar" : "optimal";
    const fMoveMode = normalizeFMoveMode(appStore?.state?.layerFMoveMode, "sledge-only");
    if (betterStyleGroup) betterStyleGroup.hidden = isFace;
    if (betterFMoveGroup) betterFMoveGroup.hidden = isFace;
    if (betterStyleOptBtn) {
      betterStyleOptBtn.classList.toggle("active", style === "optimal");
      betterStyleOptBtn.setAttribute("aria-checked", String(style === "optimal"));
    }
    if (betterStyleBarBtn) {
      betterStyleBarBtn.classList.toggle("active", style === "bar");
      betterStyleBarBtn.setAttribute("aria-checked", String(style === "bar"));
    }
    [
      [betterFMoveNoBtn, "no-f"],
      [betterFMoveSledgeBtn, "sledge-only"],
      [betterFMoveAllBtn, "allow"]
    ].forEach(([btn, mode]) => {
      if (!btn) return;
      const active = fMoveMode === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  }

  function syncBetterScopeButtons() {
    const isAll = betterLayerScope === "all";
    if (betterLayerScopeMyBtn) {
      betterLayerScopeMyBtn.classList.toggle("active", !isAll);
      betterLayerScopeMyBtn.setAttribute("aria-checked", String(!isAll));
    }
    if (betterLayerScopeAllBtn) {
      betterLayerScopeAllBtn.classList.toggle("active", isAll);
      betterLayerScopeAllBtn.setAttribute("aria-checked", String(isAll));
    }
  }

  function syncHideBadButton(solve) {
    if (!toggleHideBadBtn) return;
    const isHidden = Boolean(solve?.hideBadFirstLayer);
    toggleHideBadBtn.classList.toggle("active", isHidden);
    toggleHideBadBtn.setAttribute("aria-pressed", String(isHidden));
    toggleHideBadBtn.textContent = isHidden ? "Unhide in Bad List" : "✓ Hide from Bad List";
    toggleHideBadBtn.title = isHidden
      ? "Restore this solve to the Bad 1st Layer Solves list"
      : "Hide this solve from the Bad 1st Layer Solves list after inspecting";
  }

  function renderBetterSolutionsList(solve, solutions, { goalMode, phaseLabel, userMoves, userColor, layerTargetFaces }) {
    if (!betterLayerList) return;
    currentBetterSolutions = solutions;

    if (!solutions || solutions.length === 0) {
      if (betterLayerSummary) {
        betterLayerSummary.textContent = `No optimal ${phaseLabel.toLowerCase()} solution found within 5 moves for the selected colors.`;
      }
      betterLayerList.innerHTML = `<div class="hint" style="font-size:0.8rem;">Try switching to <strong>All 6 (CN)</strong> to inspect color-neutral options.</div>`;
      return;
    }

    const bestSol = solutions[0];
    const bestMoves = bestSol.moveCount;
    const isBarStyle = bestSol.style === "bar";
    const parts = [];
    if (userMoves != null) {
      parts.push(`Your ${phaseLabel}: ${userMoves}m${userColor ? ` (${capitalizeFace(userColor)})` : ""}`);
    }
    if (isBarStyle) {
      parts.push(`Best Bar+Trigger: ${bestSol.stepCount} step${bestSol.stepCount === 1 ? "" : "s"} (${bestMoves}m, ${capitalizeFace(bestSol.face)})`);
    } else {
      parts.push(`Best option: ${bestMoves}m (${capitalizeFace(bestSol.face)})`);
    }
    if (!isBarStyle && userMoves != null && bestMoves < userMoves) {
      const saved = userMoves - bestMoves;
      parts.push(`saves ${saved} move${saved === 1 ? "" : "s"}`);
    } else if (!isBarStyle && userMoves != null && bestMoves === userMoves) {
      parts.push("already optimal move count");
    }
    if (betterLayerSummary) {
      betterLayerSummary.textContent = parts.join(" · ");
    }

    const displayed = betterLayerShowAll ? solutions : solutions.slice(0, 6);
    const itemsHtml = displayed.map((sol, idx) => {
      const faceName = sol.face || "white";
      const inspText = sol.inspection && sol.inspection !== "none" ? sol.inspection : "none";
      const caseLabel = sol.caseId === "PBL" ? "Leaves PBL" : (sol.caseId ? `Leaves ${sol.caseId}` : "");
      const savedMoves = (userMoves != null && sol.moveCount < userMoves) ? (userMoves - sol.moveCount) : 0;
      const isFav = Array.isArray(layerTargetFaces) && layerTargetFaces.map(f => String(f).toLowerCase()).includes(faceName.toLowerCase());
      const isPreviewing = idx === activeBetterSolIdx;
      return `
        <div class="layer-sol-row solve-better-layer-row${isPreviewing ? " is-previewing" : ""}" data-better-idx="${idx}">
          <div class="layer-sol-info">
            <div class="layer-sol-badges">
              <span class="face-badge face-badge-${escapeHtml(faceName)}">${escapeHtml(capitalizeFace(faceName))}${isFav ? " ★" : ""}</span>
              <span class="badge layer-sol-moves-badge">${escapeHtml(formatLayerSolutionBadge(sol, { compact: true }))}</span>
              ${renderLayerFMoveBadge(sol)}
              ${savedMoves > 0 ? `<span class="cfop-delta-badge cfop-delta-better">-${savedMoves}m</span>` : ""}
              <span class="layer-sol-insp-chip">Insp: <strong>${escapeHtml(inspText)}</strong></span>
              ${sol.bottomPerm ? `<span class="badge ${sol.bottomPerm === "Layer Solved" ? "badge-solved" : "badge-warning"}">${escapeHtml(sol.bottomPerm)}</span>` : ""}
              ${caseLabel ? `<span class="badge badge-case">${escapeHtml(caseLabel)}</span>` : ""}
            </div>
            ${renderLayerSolutionMovesHtml(sol)}
          </div>
          <div class="layer-sol-actions">
            <button type="button" class="btn btn-xs btn-secondary solve-better-preview-btn" data-better-idx="${idx}" title="Preview this option on the 3D cube">▶ 3D</button>
            ${typeof onQuickSimSolutions === "function" ? `<button type="button" class="btn btn-xs btn-subtle solve-better-sim-btn" data-better-idx="${idx}" title="Open full simulator popup">${ICON_POPUP_SIM}<span>Sim</span></button>` : ""}
            <button type="button" class="btn btn-xs btn-subtle solve-better-copy-btn" data-better-idx="${idx}" title="Copy optimal option">Copy</button>
          </div>
        </div>
      `;
    }).join("");

    const toggleFooter = solutions.length > 6
      ? `<div class="layer-sol-footer"><button type="button" id="solveBetterShowToggleBtn" class="btn btn-xs btn-subtle">${betterLayerShowAll ? "Show fewer options" : `Show all ${solutions.length} options`}</button></div>`
      : "";

    betterLayerList.innerHTML = itemsHtml + toggleFooter;
    betterLayerList.dataset.goalMode = goalMode;
  }

  async function renderBetterLayerOptions(solve, analysis) {
    if (!betterLayerField) return;
    if (!solve || solve.puzzle !== "222" || !solve.scramble || !solve.scramble.trim()) {
      betterLayerField.hidden = true;
      teardownBetter3dCube();
      if (betterLayerList) betterLayerList.innerHTML = "";
      if (betterLayerSummary) betterLayerSummary.textContent = "";
      return;
    }

    const goalMode = (solve.target === "face" || appStore?.state?.twoByTwoMethod === "ortega") ? "face" : "layer";
    const phaseLabel = goalMode === "face" ? "1st Face" : "1st Layer";
    const userLayerStep = analysis?.steps?.find(st => st.phase === "layer" || st.phase === "face") || null;
    const userMoves = userLayerStep?.moveCount ?? null;
    const userColor = (analysis?.layerColor || "").toLowerCase();

    if (betterLayerLabel) {
      betterLayerLabel.textContent = `Better ${phaseLabel} Options`;
    }
    const activeStyle = goalMode === "face" ? "face" : (appStore?.state?.layerSolutionStyle === "bar" ? "bar" : "optimal");
    const fMoveMode = normalizeFMoveMode(appStore?.state?.layerFMoveMode, "sledge-only");
    syncBetterStyleButtons(goalMode);
    syncBetterScopeButtons();
    syncHideBadButton(solve);
    betterLayerField.hidden = false;
    void mountBetter3dCube(solve.scramble, { solution: null, solIdx: -1, autoPlay: false });

    const configuredRaw = Array.isArray(appStore?.state?.layerTargetFaces) && appStore.state.layerTargetFaces.length > 0
      ? appStore.state.layerTargetFaces.map(f => String(f || "").toLowerCase()).filter(f => ALL_222_FACES.includes(f))
      : ["white"];
    const facesSet = new Set(betterLayerScope === "all" ? ALL_222_FACES : configuredRaw);
    if (userColor && ALL_222_FACES.includes(userColor)) {
      facesSet.add(userColor);
    }
    const targetFaces = [...facesSet];

    const gen = ++betterLayerRenderGen;
    if (betterLayerSummary) {
      betterLayerSummary.textContent = activeStyle === "bar"
        ? `Searching Bar + Trigger ${phaseLabel.toLowerCase()} options…`
        : `Searching optimal ${phaseLabel.toLowerCase()} options…`;
    }
    if (betterLayerList) {
      betterLayerList.innerHTML = "";
    }

    try {
      const sols = goalMode === "face"
        ? await findFaceSolutions(solve.scramble, targetFaces, 4)
        : (activeStyle === "bar"
            ? await findBarTriggerLayerSolutions(solve.scramble, targetFaces, { fMoveMode })
            : await findLayerSolutions(solve.scramble, targetFaces, 5, { fMoveMode }));
      if (gen !== betterLayerRenderGen || activeSolve !== solve) return;
      renderBetterSolutionsList(solve, sols, {
        goalMode,
        phaseLabel,
        userMoves,
        userColor,
        layerTargetFaces: appStore?.state?.layerTargetFaces
      });
    } catch {
      if (gen !== betterLayerRenderGen || activeSolve !== solve) return;
      if (betterLayerSummary) {
        betterLayerSummary.textContent = `Could not compute optimal ${phaseLabel.toLowerCase()} options for this scramble.`;
      }
    }
  }

  function refreshActiveSolve() {
    if (!activeSolve) return false;
    const key = getSolveFingerprint(activeSolve);
    const latest = appStore.getActiveSession()?.solves?.find(s => getSolveFingerprint(s) === key);
    if (!latest) return false;
    activeSolve = latest;
    return true;
  }

  function saveActiveNote() {
    if (!activeSolve || !noteInput) return;
    const nextComment = String(noteInput.value || "").trim();
    const prevComment = String(activeSolve.comment || "").trim();
    if (nextComment === prevComment || !refreshActiveSolve()) return;
    if (nextComment) {
      activeSolve.comment = nextComment;
    } else {
      delete activeSolve.comment;
    }
    activeSolve.updatedAt = Date.now();
    appStore.saveSessions?.();
    getStatsCtrl()?.updateStatsTable?.();
  }

  function syncPenaltyButtons(solve) {
    const pen = normalizeSolvePenalty(solve?.penalty);
    const isOk = pen === null;
    const isP2 = pen === "+2";
    const isDnf = pen === "DNF";
    if (penaltyOkBtn) {
      penaltyOkBtn.classList.toggle("active", isOk);
      penaltyOkBtn.setAttribute("aria-pressed", String(isOk));
    }
    if (penaltyPlus2Btn) {
      penaltyPlus2Btn.classList.toggle("active", isP2);
      penaltyPlus2Btn.setAttribute("aria-pressed", String(isP2));
    }
    if (penaltyDnfBtn) {
      penaltyDnfBtn.classList.toggle("active", isDnf);
      penaltyDnfBtn.setAttribute("aria-pressed", String(isDnf));
    }
  }

  function setActivePenalty(targetPenalty, { toggle = false } = {}) {
    if (!refreshActiveSolve()) return;
    applySolvePenalty(activeSolve, targetPenalty, { toggle });
    const st = appStore?.state;
    const last = st?.lastSolve;
    if (last && last !== activeSolve && ((activeSolve.uid && last.uid === activeSolve.uid) || (last.at === activeSolve.at && last.rawMs === activeSolve.rawMs))) {
      last.penalty = activeSolve.penalty;
      last.rawMs = activeSolve.rawMs;
      last.ms = activeSolve.ms;
      last.updatedAt = activeSolve.updatedAt;
    }
    if (typeof appStore?.setSolves === "function") {
      appStore.setSolves(appStore.getSolves?.() || []);
    } else {
      appStore?.saveSessions?.();
    }
    if (timeEl) timeEl.textContent = formatSolveDisplay(activeSolve);
    syncPenaltyButtons(activeSolve);
    getSessionModal()?.populateSessionSelect?.();
    getSolvePanel()?.renderSolvePanel?.();
    getStatsCtrl()?.updateStatsTable?.();
  }

  function open(solve, solveNum, { focusBetterLayer = false } = {}) {
    if (!solve || !modal) return;
    activeSolve = solve;
    activeSolveNum = solveNum;
    activeTwoByTwoAnalysis = null;
    betterLayerShowAll = false;
    activeBetterSolIdx = -1;
    const sess = appStore.getActiveSession();

    if (titleEl) titleEl.textContent = `Solve #${solveNum} (${sess.name})`;
    if (timeEl) timeEl.textContent = formatSolveDisplay(solve);
    syncPenaltyButtons(solve);
    if (scrambleEl) scrambleEl.textContent = solve.scramble || "(no scramble recorded)";
    if (dateEl) dateEl.textContent = formatSolveDate(solve.at);
    if (noteInput) noteInput.value = solve.comment || "";
    if (copyScrambleBtn) copyScrambleBtn.textContent = "Copy";

    if (phasesField && phasesContent) {
      const hasPhases = Boolean(solve.timer || solve.pickupMs != null || solve.putdownMs != null);
      if (hasPhases || solve.inspectionMs != null) {
        phasesField.hidden = false;
        if (phasesLabel) {
          phasesLabel.textContent = hasPhases
            ? `${solve.timer || "Timer"} · Pick-up & Put-down`
            : "Inspection Time";
        }
        const cell = (label, ms, hint) => `
          <div class="solve-phase-cell" title="${escapeHtml(hint)}">
            <span class="solve-phase-label">${label}</span>
            <strong class="solve-phase-val">${formatCfopSplitMs(ms)}</strong>
          </div>`;
        const cells = [];
        if (solve.inspectionMs != null) {
          cells.push(cell("Inspection", solve.inspectionMs, "Inspection time before timer start"));
        }
        if (hasPhases) {
          const timerLabel = solve.timer || "Timer";
          cells.push(cell("Timer", solve.rawMs ?? solve.ms, `Time recorded by ${timerLabel}`));
          cells.push(cell("Pick-up", solve.pickupMs, "Timer start → first smart cube turn"));
          cells.push(cell("Cube solve", solve.cubeMs, "First turn → smart cube solved"));
          cells.push(cell("Put-down", solve.putdownMs, "Smart cube solved → timer stopped"));
        }
        phasesContent.innerHTML = cells.join("");
      } else {
        phasesField.hidden = true;
        phasesContent.innerHTML = "";
      }
    }

    const is222 = solve?.puzzle === "222";
    const twoMethod = appStore?.state?.twoByTwoMethod || "cll";
    const turnMetric = sanitizeTurnMetric(appStore?.state?.turnMetric);
    const doubleTurnDelayMs = sanitizeDoubleTurnDelayMs(appStore?.state?.doubleTurnDelayMs);
    const metricOpts = { turnMetric, doubleTurnDelayMs };
    if (cfopLabel) {
      cfopLabel.textContent = is222
        ? "2x2 Phase Splits, Cases & Pauses"
        : "CFOP Phase Splits, Cases & Pauses";
    }
    if (cfopField && cfopContent) {
      if (is222) {
        const analysis = ensureSolveTwoByTwo(solve, {
          twoByTwoMethod: twoMethod,
          layerTargetFaces: appStore?.state?.layerTargetFaces,
          ...metricOpts
        });
        activeTwoByTwoAnalysis = analysis || null;
        if (analysis && (analysis.steps?.length > 0 || analysis.cllCase || analysis.egCase)) {
          cfopField.hidden = false;
          const totalPauses = analysis.pauses
            ? `${analysis.pauses.totalCount} pause(s) (${formatCfopSplitMs(analysis.pauses.totalMs)} total)`
            : "0";
          const layerMs = analysis.splits?.layer ?? analysis.splits?.face;
          const isFaceMethod = analysis.method === "ortega" || analysis.method === "eg1" || analysis.method === "eg2";
          const layerLabel = isFaceMethod ? "1st Face" : "1st Layer";
          const egLabel = analysis.egCase ? escapeHtml(String(analysis.method || "eg").toUpperCase()) : "";
          cfopContent.innerHTML = `
            <div class="solve-modal-cfop-summary-bar">
              <span><strong>${layerLabel}:</strong> ${escapeHtml(analysis.layerColor || "White")}${layerMs != null ? ` (${formatCfopSplitMs(layerMs)}, ${analysis.steps?.[0]?.moveCount || 0}m)` : ""}</span>
              ${analysis.cllCase ? `<span><strong>CLL:</strong> ${escapeHtml(analysis.cllCase.name)} (${formatCfopSplitMs(analysis.cllCase.ms)})</span>` : ""}
              ${analysis.egCase ? `<span><strong>${egLabel}:</strong> ${escapeHtml(analysis.egCase.name)} (${formatCfopSplitMs(analysis.egCase.ms)})</span>` : ""}
              ${analysis.splits?.auf != null ? `<span><strong>AUF:</strong> ${formatCfopSplitMs(analysis.splits.auf)}</span>` : ""}
              <span><strong>Total Pauses:</strong> ${totalPauses}</span>
            </div>
            ${renderCfopStepTable(solve, { detailed: true, twoByTwoMethod: twoMethod, layerTargetFaces: appStore?.state?.layerTargetFaces, ...metricOpts })}
          `;
        } else {
          cfopField.hidden = true;
          cfopContent.innerHTML = "";
        }
      } else {
        const cfop = ensureSolveCfop(solve, metricOpts);
        if (cfop && (cfop.steps?.length > 0 || cfop.ollCase || cfop.pllCase)) {
          cfopField.hidden = false;
          const totalPauses = cfop.pauses ? `${cfop.pauses.totalCount} pause(s) (${formatCfopSplitMs(cfop.pauses.totalMs)} total)` : "0";
          cfopContent.innerHTML = `
            <div class="solve-modal-cfop-summary-bar">
              <span><strong>Cross Color:</strong> ${escapeHtml(cfop.crossColor || "White")}</span>
              ${cfop.splits?.f2lTotal != null ? `<span><strong>F2L &Sigma;:</strong> ${formatCfopSplitMs(cfop.splits.f2lTotal)}</span>` : ""}
              ${cfop.ollCase ? `<span><strong>OLL:</strong> ${escapeHtml(cfop.ollCase.name)} (${formatCfopSplitMs(cfop.ollCase.ms)})</span>` : ""}
              ${cfop.pllCase ? `<span><strong>PLL:</strong> ${escapeHtml(cfop.pllCase.name)} (${formatCfopSplitMs(cfop.pllCase.ms)})</span>` : ""}
              <span><strong>Total Pauses:</strong> ${totalPauses}</span>
            </div>
            ${renderCfopStepTable(solve, { detailed: true, ...metricOpts })}
          `;
        } else {
          cfopField.hidden = true;
          cfopContent.innerHTML = "";
        }
      }
    }

    if (movesField) {
      if (solve.moves && solve.moves.length > 0) {
        movesField.hidden = false;
        const metricMoves = countMovesForMetric(solve.moves, metricOpts);
        const tpsBaseMs = solve.cubeMs ?? solve.rawMs ?? solve.ms ?? 0;
        const metricTps = tpsBaseMs > 0 ? Number((metricMoves / (tpsBaseMs / 1000)).toFixed(2)) : (solve.tps || 0);
        if (movesCountEl) movesCountEl.textContent = `${metricMoves} moves (${turnMetric.toUpperCase()})`;
        if (tpsEl) tpsEl.textContent = `${metricTps} TPS`;
        if (deviceEl) deviceEl.textContent = solve.smartCube || "Smart Cube";
        if (movesTapeEl) {
          movesTapeEl.innerHTML = solve.moves.map((m, i) => {
            const safeMove = escapeHtml(m.move);
            const hasSplit = typeof m.split === "number" && Number.isFinite(m.split);
            const hasTotal = typeof m.t === "number" && Number.isFinite(m.t);
            const tipParts = [
              `Move ${i + 1}: ${safeMove}`,
              hasSplit ? `+${(m.split / 1000).toFixed(2)}s` : null,
              hasTotal ? `total ${(m.t / 1000).toFixed(2)}s` : null
            ].filter(Boolean);
            return `<span class="solve-tape-item" title="${tipParts.join(" · ")}">${i + 1}. ${safeMove}</span>`;
          }).join("");
        }
      } else {
        movesField.hidden = true;
      }
    }

    if (replayBtn) {
      if (solve.moves && solve.moves.length > 0) {
        replayBtn.hidden = false;
        replayBtn.onclick = () => {
          close();
          solveReplayViewer.open(solve, `Solve #${solveNum} (${sess.name})`);
        };
      } else {
        replayBtn.hidden = true;
      }
    }

    if (reanalyzeBtn) {
      const hasMoves = Array.isArray(solve.moves) && solve.moves.length > 0;
      const canAnalyze = hasMoves && (is222 || solve.puzzle === "333" || solve.puzzle === "333oh");
      reanalyzeBtn.hidden = !canAnalyze;
      reanalyzeBtn.disabled = false;
      reanalyzeBtn.textContent = "↻ Re-analyze";
      reanalyzeBtn.onclick = canAnalyze
        ? async () => {
            reanalyzeBtn.disabled = true;
            reanalyzeBtn.textContent = "Re-analyzing…";
            try {
              if (is222) {
                await initTwoByTwoAnalyzer();
                ensureSolveTwoByTwo(solve, {
                  twoByTwoMethod: appStore?.state?.twoByTwoMethod || "cll",
                  layerTargetFaces: appStore?.state?.layerTargetFaces,
                  turnMetric,
                  doubleTurnDelayMs,
                  force: true
                });
              } else {
                await initCfopAnalyzer();
                ensureSolveCfop(solve, { turnMetric, doubleTurnDelayMs, force: true });
              }
              solve.updatedAt = Date.now();
              appStore.saveSessions?.();
              open(solve, solveNum);
              getSolvePanel()?.renderSolvePanel?.();
              getStatsCtrl()?.updateStatsTable?.();
              showToast(`Re-analyzed solve #${solveNum}.`, "success", 2000);
            } finally {
              reanalyzeBtn.disabled = false;
              reanalyzeBtn.textContent = "↻ Re-analyze";
            }
          }
        : null;
    }

    modalManager.open(modal, {
      onClose: () => {
        saveActiveNote();
        teardownBetter3dCube();
        activeSolve = null;
        activeSolveNum = null;
        activeTwoByTwoAnalysis = null;
        betterLayerRenderGen++;
        currentBetterSolutions = [];
      }
    });
    void renderBetterLayerOptions(solve, activeTwoByTwoAnalysis);
    if (focusBetterLayer && betterLayerField && !betterLayerField.hidden && typeof betterLayerField.scrollIntoView === "function") {
      try {
        betterLayerField.scrollIntoView({ behavior: "smooth", block: "nearest" });
      } catch {}
    }
  }

  betterLayerScopeMyBtn?.addEventListener("click", () => {
    if (betterLayerScope === "configured") return;
    betterLayerScope = "configured";
    betterLayerShowAll = false;
    if (activeSolve) void renderBetterLayerOptions(activeSolve, activeTwoByTwoAnalysis);
  });

  betterLayerScopeAllBtn?.addEventListener("click", () => {
    if (betterLayerScope === "all") return;
    betterLayerScope = "all";
    betterLayerShowAll = false;
    if (activeSolve) void renderBetterLayerOptions(activeSolve, activeTwoByTwoAnalysis);
  });

  const handleBetterStyleSwitch = (nextStyle) => {
    const clean = nextStyle === "bar" ? "bar" : "optimal";
    if ((appStore?.state?.layerSolutionStyle === "bar" ? "bar" : "optimal") === clean) return;
    if (typeof appStore?.setLayerSolutionStyle === "function") {
      appStore.setLayerSolutionStyle(clean);
    } else if (appStore?.state) {
      appStore.state.layerSolutionStyle = clean;
      appStore.saveSettings?.();
    }
    betterLayerShowAll = false;
    if (activeSolve) void renderBetterLayerOptions(activeSolve, activeTwoByTwoAnalysis);
  };

  betterStyleOptBtn?.addEventListener("click", () => handleBetterStyleSwitch("optimal"));
  betterStyleBarBtn?.addEventListener("click", () => handleBetterStyleSwitch("bar"));

  const handleBetterFMoveSwitch = (nextMode) => {
    const clean = normalizeFMoveMode(nextMode, "sledge-only");
    if (normalizeFMoveMode(appStore?.state?.layerFMoveMode, "sledge-only") === clean) return;
    if (typeof appStore?.setLayerFMoveMode === "function") {
      appStore.setLayerFMoveMode(clean);
    } else if (appStore?.state) {
      appStore.state.layerFMoveMode = clean;
      appStore.saveSettings?.();
    }
    betterLayerShowAll = false;
    if (activeSolve) void renderBetterLayerOptions(activeSolve, activeTwoByTwoAnalysis);
  };

  betterFMoveNoBtn?.addEventListener("click", () => handleBetterFMoveSwitch("no-f"));
  betterFMoveSledgeBtn?.addEventListener("click", () => handleBetterFMoveSwitch("sledge-only"));
  betterFMoveAllBtn?.addEventListener("click", () => handleBetterFMoveSwitch("allow"));

  toggleHideBadBtn?.addEventListener("click", () => {
    if (!refreshActiveSolve()) return;
    const nextHidden = !Boolean(activeSolve.hideBadFirstLayer);
    if (nextHidden) {
      activeSolve.hideBadFirstLayer = true;
    } else {
      delete activeSolve.hideBadFirstLayer;
    }
    activeSolve.updatedAt = Date.now();
    appStore.saveSessions?.();
    syncHideBadButton(activeSolve);
    getStatsCtrl()?.updateStatsTable?.();
    showToast(
      nextHidden
        ? `Hidden solve #${activeSolveNum ?? ""} from bad 1st layer list.`
        : `Restored solve #${activeSolveNum ?? ""} to bad 1st layer list.`,
      "info",
      2200
    );
  });

  betterLayerList?.addEventListener("click", (e) => {
    const showBtn = e.target?.closest?.("#solveBetterShowToggleBtn");
    if (showBtn) {
      betterLayerShowAll = !betterLayerShowAll;
      if (activeSolve) {
        const goalMode = betterLayerList.dataset.goalMode || "layer";
        const phaseLabel = goalMode === "face" ? "1st Face" : "1st Layer";
        const userLayerStep = activeTwoByTwoAnalysis?.steps?.find(st => st.phase === "layer" || st.phase === "face") || null;
        renderBetterSolutionsList(activeSolve, currentBetterSolutions, {
          goalMode,
          phaseLabel,
          userMoves: userLayerStep?.moveCount ?? null,
          userColor: (activeTwoByTwoAnalysis?.layerColor || "").toLowerCase(),
          layerTargetFaces: appStore?.state?.layerTargetFaces
        });
      }
      return;
    }

    const simBtnEl = e.target?.closest?.(".solve-better-sim-btn");
    if (simBtnEl && activeSolve && typeof onQuickSimSolutions === "function") {
      const idx = Number(simBtnEl.dataset.betterIdx);
      const goalMode = betterLayerList.dataset.goalMode || "layer";
      onQuickSimSolutions({
        puzzle: "222",
        scramble: activeSolve.scramble,
        solutions: currentBetterSolutions.map(s => ({
          label: `${capitalizeFace(s.face)} (${formatLayerSolutionBadge(s, { compact: true })})`,
          face: s.face,
          moves: s.moves,
          moveCount: s.moveCount,
          inspection: s.inspection || "none",
          bottomPerm: s.bottomPerm || null,
          caseId: s.caseId || null
        })),
        activeIndex: Number.isFinite(idx) ? idx : 0,
        title: goalMode === "face" ? "2x2 1st Face Option Simulator" : "2x2 1st Layer Option Simulator"
      });
      return;
    }

    const copyBtnEl = e.target?.closest?.(".solve-better-copy-btn");
    if (copyBtnEl && activeSolve) {
      const sol = currentBetterSolutions[Number(copyBtnEl.dataset.betterIdx)];
      if (!sol) return;
      const goalMode = betterLayerList.dataset.goalMode || "layer";
      const label = goalMode === "face" ? "1st Face" : "1st Layer";
      const text = formatLayerSolutionCopyText(sol, { scramble: activeSolve.scramble, phaseLabel: label });
      void copyTextWithButtonFeedback(text, copyBtnEl, "Copy");
      return;
    }

    const rowOrPreviewEl = e.target?.closest?.(".solve-better-preview-btn, .solve-better-layer-row");
    if (rowOrPreviewEl && activeSolve) {
      const idx = Number(rowOrPreviewEl.dataset.betterIdx);
      const sol = currentBetterSolutions[idx];
      if (!sol) return;
      void mountBetter3dCube(activeSolve.scramble, { solution: sol, solIdx: idx, autoPlay: true });
    }
  });

  betterPlayBtn?.addEventListener("click", () => {
    if (!betterCubeEl?.player?.controller || activeBetterSolIdx < 0) return;
    if (betterAtEnd && betterCombinedMoveCount > betterSetupMoveCount) {
      void seekBetterCubeToSetup().then(() => {
        setTimeout(() => { try { betterCubeEl?.player?.play?.(); } catch {} }, 40);
      });
      return;
    }
    try { betterCubeEl.player.controller.togglePlay(); } catch {}
  });

  betterScrambleBtn?.addEventListener("click", () => {
    if (!betterCubeEl?.player) return;
    void seekBetterCubeToSetup();
  });

  betterResetCamBtn?.addEventListener("click", () => {
    void resetBetter3dCamera();
  });

  function close() {
    if (modal) modalManager.close(modal);
  }

  closeBtn?.addEventListener("click", close);
  dismissBtn?.addEventListener("click", close);
  penaltyOkBtn?.addEventListener("click", () => setActivePenalty(null, { toggle: false }));
  penaltyPlus2Btn?.addEventListener("click", () => setActivePenalty("+2", { toggle: true }));
  penaltyDnfBtn?.addEventListener("click", () => setActivePenalty("DNF", { toggle: true }));
  noteInput?.addEventListener("change", saveActiveNote);
  noteInput?.addEventListener("blur", saveActiveNote);

  deleteBtn?.addEventListener("click", async () => {
    if (!activeSolve) return;
    const targetSolve = activeSolve;
    const targetNum = activeSolveNum;
    const label = targetNum != null ? `#${targetNum} ` : "";
    const ok = await modalManager.confirmDialog({
      title: "Delete Solve",
      message: `Delete solve ${label}(${formatSolveDisplay(targetSolve)})?`,
      confirmLabel: "Delete",
      danger: true
    });
    if (!ok) return;

    const allSolves = appStore.getSolves?.() || [];
    let idx = allSolves.indexOf(targetSolve);
    if (idx < 0) {
      idx = allSolves.findIndex(sv =>
        sv && ((targetSolve.uid && sv.uid === targetSolve.uid) || (sv.at === targetSolve.at && sv.ms === targetSolve.ms))
      );
    }
    if (idx >= 0) {
      const [removed] = allSolves.splice(idx, 1);
      const fp = getSolveFingerprint(removed);
      if (fp) recordTombstone("solves", fp);
      const st = appStore.state;
      if (st.lastSolve === removed || (st.lastSolve && st.lastSolve.at === removed.at && st.lastSolve.ms === removed.ms)) {
        st.lastSolve = allSolves.length ? allSolves[allSolves.length - 1] : null;
      }
      appStore.setSolves(allSolves);
    }
    activeSolve = null;
    activeSolveNum = null;
    close();
    getSessionModal()?.populateSessionSelect?.();
    getSolvePanel()?.renderSolvePanel?.();
    getStatsCtrl()?.updateStatsTable?.();
    showToast("Solve deleted", "info", 1800);
  });

  copyScrambleBtn?.addEventListener("click", () => {
    if (!activeSolve?.scramble) return;
    void copyTextWithButtonFeedback(activeSolve.scramble, copyScrambleBtn, "Copy");
  });

  reattemptBtn?.addEventListener("click", () => {
    if (!activeSolve?.scramble) return;
    const scr = activeSolve.scramble;
    const title = titleEl ? titleEl.textContent : "solve";
    close();
    getSolvePanel()?.reattemptScramble?.(scr, title);
  });

  simBtn?.addEventListener("click", () => {
    if (!activeSolve?.scramble) return;
    const scr = activeSolve.scramble;
    close();
    getNavCtrl()?.setMode?.("simulate");
    getSimulatorCtrl()?.loadExternalScramble?.(scr);
  });

  return { open, close };
}

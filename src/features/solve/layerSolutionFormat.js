// Shared formatting helpers for Optimal vs Bar-First + Trigger 2x2 1st-layer solutions

import { escapeHtml } from '../../services/htmlUtils.js';

/**
 * Render the move-count / step-count badge label for a 2x2 1st-layer option.
 */
export function formatLayerSolutionBadge(sol, { compact = false } = {}) {
  if (sol?.style === "bar" && sol.stepCount != null) {
    const stepWord = sol.stepCount === 1 ? "step" : "steps";
    return `${sol.stepCount} ${stepWord} · ${sol.moveCount}m`;
  }
  if (compact) {
    return `${sol?.moveCount ?? 0}m`;
  }
  const m = sol?.moveCount ?? 0;
  return `${m} move${m === 1 ? "" : "s"}`;
}

/**
 * Render a compact `<R, U>` / `No F` pill when a non-empty 1st-layer solution uses zero F moves.
 */
export function renderLayerFMoveBadge(sol) {
  if (!sol || !sol.moveCount || sol.fMoveCount !== 0) return "";
  return `<span class="badge layer-sol-ru-badge" title="Pure &lt;R, U&gt; (no F moves)">No F</span>`;
}

/**
 * Render the solution move sequence — highlighting Bar setup and speedcubing triggers
 * (`R U R'`, `Righty`, `Sledge`, `Hedge`, etc.) as visual chunks in Bar+Trigger mode.
 */
export function renderLayerSolutionMovesHtml(sol) {
  if (!sol || sol.style !== "bar") {
    return `<div class="layer-sol-moves">${escapeHtml(sol?.moves || "(already solved)")}</div>`;
  }

  let barBadge;
  if (sol.barMoveCount === 0 && !sol.barRotation) {
    barBadge = `<span class="layer-chunk-bar is-ready" title="Left bar (DFL + DBL) is already solved">Bar: Ready</span>`;
  } else {
    const turnStr = sol.barTurnMoves !== undefined ? sol.barTurnMoves : sol.barMoves;
    const turnHtml = turnStr
      ? `<span class="layer-chunk-bar" title="Build bar in ${sol.barMoveCount} move${sol.barMoveCount === 1 ? "" : "s"}">Bar: ${escapeHtml(turnStr)}</span>`
      : "";
    const rotHtml = sol.barRotation
      ? `<span class="layer-chunk-rot" title="Cube rotation to place bar on Left">${escapeHtml(sol.barRotation)}</span>`
      : "";
    barBadge = turnHtml && rotHtml
      ? `${turnHtml}<span class="layer-chunk-sep" aria-hidden="true">·</span>${rotHtml}`
      : (turnHtml || rotHtml);
  }

  const chunks = Array.isArray(sol.finishChunks) ? sol.finishChunks : [];
  const chunkHtml = chunks.map((ch) => {
    if (ch.isTrigger) {
      const hasNamedAlias = ch.label && ch.label !== ch.moves;
      return `<span class="layer-chunk-trigger" title="Trigger (${ch.htm}m raw): ${escapeHtml(ch.moves)}">${escapeHtml(ch.label)}${hasNamedAlias ? ` <small>(${escapeHtml(ch.moves)})</small>` : ""}</span>`;
    }
    return `<span class="layer-chunk-move" title="Single turn">${escapeHtml(ch.moves)}</span>`;
  }).join(`<span class="layer-chunk-sep" aria-hidden="true">·</span>`);

  return `
    <div class="layer-sol-chunks" aria-label="${escapeHtml(sol.moves || "Bar + Trigger sequence")}">
      ${barBadge}
      ${chunks.length > 0 ? `<span class="layer-chunk-arrow" aria-hidden="true">&rarr;</span>${chunkHtml}` : ""}
    </div>
    <div class="layer-sol-raw-moves" title="Full raw move sequence"><code>${escapeHtml(sol.moves || "(already solved)")}</code></div>
  `;
}

/**
 * Format a clean copyable text block for a 1st-layer or 1st-face solution.
 */
export function formatLayerSolutionCopyText(sol, { scramble = "", phaseLabel = "1st Layer", extraAlgNote = "" } = {}) {
  const faceName = sol?.face || "white";
  const capFace = faceName.charAt(0).toUpperCase() + faceName.slice(1);
  const lines = [
    scramble ? `Scramble: ${scramble}` : "",
    `Face: ${capFace}`,
    sol?.inspection && sol.inspection !== "none" ? `Inspection: ${sol.inspection}` : ""
  ];

  if (sol?.style === "bar") {
    const barDesc = sol.barMoveCount === 0 ? "Ready" : sol.barMoves;
    const chunksDesc = Array.isArray(sol.finishChunks)
      ? sol.finishChunks.map(c => (c.label && c.label !== c.moves ? `${c.label} (${c.moves})` : c.moves)).join(" · ")
      : (sol.finishMoves || "");
    lines.push(`Bar: ${barDesc}`);
    if (chunksDesc) lines.push(`Finish: ${chunksDesc}`);
    lines.push(`${phaseLabel}: ${sol.moves || "(already solved)"} (${sol.stepCount} steps, ${sol.moveCount}m)`);
  } else {
    lines.push(`${phaseLabel}: ${sol?.moves || "(already solved)"}`);
  }

  if (sol?.caseId) {
    lines.push(`Leaves: ${sol.caseId}${extraAlgNote}`);
  }
  return lines.filter(Boolean).join("\n");
}

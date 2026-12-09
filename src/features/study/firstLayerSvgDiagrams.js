// Shared First-Layer Metadata, Helpers, 2D SVG Diagrams, and Display Seeking Utilities

import { FIRST_LAYER_BAR_CASES } from '../../data/firstLayerBarData.js';
import {
  FIRST_LAYER_DIAG_CASES,
  FIRST_LAYER_THREE_BOTTOM_CASES,
  FIRST_LAYER_BAR_PURE_CASES
} from '../../data/firstLayerBottomData.js';
import { escapeHtml } from '../../services/htmlUtils.js';
import { cleanAlg, parseScrambleInput } from '../../algParser.js';
import { loadScrambleDisplay } from '../../cube/scrambleDisplayLoader.js';

export async function getFlbScrambleDisplay() {
  return loadScrambleDisplay();
}

export const TOTAL_LAYER_CASES =
  FIRST_LAYER_BAR_PURE_CASES.length +
  FIRST_LAYER_DIAG_CASES.length +
  FIRST_LAYER_THREE_BOTTOM_CASES.length;

export const QUIZ_GROUP_ORDER = ['two-bar', 'two-diag', 'three-bottom'];

export function normalizeGroupId(groupId) {
  if (QUIZ_GROUP_ORDER.includes(groupId)) {
    return groupId;
  }
  return 'two-bar';
}

export const EXPLORER_GROUP_TABS = [
  { id: 'two-bar', label: `2 Bottom: Bar (${FIRST_LAYER_BAR_PURE_CASES.length})`, count: FIRST_LAYER_BAR_PURE_CASES.length },
  { id: 'two-diag', label: `2 Bottom: Diagonal (${FIRST_LAYER_DIAG_CASES.length})`, count: FIRST_LAYER_DIAG_CASES.length },
  { id: 'three-bottom', label: `3 in Bottom (${FIRST_LAYER_THREE_BOTTOM_CASES.length})`, count: FIRST_LAYER_THREE_BOTTOM_CASES.length }
];

export const QUIZ_GROUP_TABS = EXPLORER_GROUP_TABS;

export function getCasesForGroup(groupId) {
  const norm = normalizeGroupId(groupId);
  if (norm === 'two-diag') return FIRST_LAYER_DIAG_CASES;
  if (norm === 'three-bottom') return FIRST_LAYER_THREE_BOTTOM_CASES;
  return FIRST_LAYER_BAR_PURE_CASES;
}

export function getGroupBanner(groupId) {
  const norm = normalizeGroupId(groupId);
  if (norm === 'two-diag') {
    return '2 corners solved Diagonally (DBL + DFR solved). Resolve the remaining DFL + DBR pair cleanly in 3–6 <R, U, F> moves (no cube rotation needed).';
  }
  if (norm === 'three-bottom') {
    return '3 corners solved in Bottom (DFL + DBL + DBR). Only DFR remains — and when all 4 corners are solved, you are straight into CLL!';
  }
  return '2 corners solved Adjacent on the Left (DFL + DBL Bar; excludes the 5 cases where DBR is already solved in 3 in Bottom).';
}

export function getExplorerPool(state) {
  const allInGroup = getCasesForGroup(state.explorerGroup || 'two-bar');
  const byShape = allInGroup.filter(c => c.subShape === state.activeShape);
  return byShape.length ? byShape : allInGroup;
}

export function hasWrongSlotWhiteDown(c) {
  return c?.fpWhite === 'D' || c?.bpWhite === 'D' || c?.flWhite === 'D' || c?.brWhite === 'D' || c?.partnerWhite === 'D';
}

export function getCaseCodeBadge(c) {
  if (c.group === 'two-diag') return `D-${c.index}`;
  if (c.group === 'three-bottom') return `3B-${c.threeIndex || c.index} (#${c.index})`;
  return `#${c.index}`;
}

export function getCasePrimaryMoves(c) {
  return c.fullRuAlg || c.fullAlg || '';
}

export function usesSledgeHedgeShorthand(display) {
  return /\b[SH]\b/.test(display || '');
}

export function getCaseMoveCount(c) {
  return c.ruMoves ?? c.moveCount ?? 0;
}

export function getCaseCornerOverlay(c) {
  if (c.group === 'two-diag') {
    return {
      solvedBottomSlots: ['DBL', 'DFR'],
      pieceA: { slot: c.flSlot, white: c.flWhite, label: 'A', tagText: `DFL: ${c.flSlot} (${c.flWhite})` },
      pieceB: { slot: c.brSlot, white: c.brWhite, label: 'B', tagText: `DBR: ${c.brSlot} (${c.brWhite})` },
      footerU: 'Front (F) · Diag Fixed',
      footerD: 'A = DFL · B = DBR'
    };
  }
  return {
    solvedBottomSlots: c.group === 'three-bottom' ? ['DBL', 'DFL', 'DBR'] : ['DBL', 'DFL'],
    pieceA: { slot: c.fpSlot, white: c.fpWhite, label: 'A', tagText: `FP: ${c.fpSlot} (${c.fpWhite})` },
    pieceB: { slot: c.bpSlot, white: c.bpWhite, label: 'B', tagText: `BP: ${c.bpSlot} (${c.bpWhite})` },
    footerU: 'Front (F) · Left Bar Fixed',
    footerD: 'A = FP (DFR) · B = BP (DBR)'
  };
}

const RIM_ORDER = { front: 0, top: 1, back: 2 };
export const RIM_BAR_CASES = FIRST_LAYER_BAR_CASES
  .filter(c => c.isRimBar)
  .sort((a, b) => (RIM_ORDER[a.rimBarType] ?? 9) - (RIM_ORDER[b.rimBarType] ?? 9));

export function whiteDirLabel(dir) {
  const names = { U: 'Up (U)', D: 'Down (D)', F: 'Front (F)', R: 'Right (R)', B: 'Back (B)', L: 'Left (L)' };
  return names[dir] || dir;
}

/**
 * Dual SVG #1 (PDF #1): Top Layer (U) + Bottom Layer (D with Solved Left Bar DFL+DBL),
 * plotting FP (A) & BP (B) slots and White-sticker side tabs / inner tiles.
 */
export function renderTopBottomMapSvg(c) {
  const S = 44;
  const uX = 28;
  const dX = 188;
  const Y = 28;
  const overlay = getCaseCornerOverlay(c);
  const solvedSet = new Set(overlay.solvedBottomSlots);

  const slotRect = {
    UBL: { x: uX, y: Y, col: 0, row: 0, layer: 'U' },
    UBR: { x: uX + S, y: Y, col: 1, row: 0, layer: 'U' },
    UFL: { x: uX, y: Y + S, col: 0, row: 1, layer: 'U' },
    UFR: { x: uX + S, y: Y + S, col: 1, row: 1, layer: 'U' },
    DBL: { x: dX, y: Y, col: 0, row: 0, layer: 'D' },
    DBR: { x: dX + S, y: Y, col: 1, row: 0, layer: 'D' },
    DFL: { x: dX, y: Y + S, col: 0, row: 1, layer: 'D' },
    DFR: { x: dX + S, y: Y + S, col: 1, row: 1, layer: 'D' }
  };

  function stickerMarker(slotName, whiteDir, badgeLetter, color) {
    const r = slotRect[slotName];
    if (!r) return '';
    const cx = r.x + S / 2;
    const cy = r.y + S / 2;
    let tab = '';

    if (whiteDir === 'U' || whiteDir === 'D') {
      tab = `<rect x="${r.x + 5}" y="${r.y + 5}" width="${S - 10}" height="${S - 10}" rx="5" fill="#ffffff" stroke="${color}" stroke-width="2.4"/>`;
    } else if (whiteDir === 'F') {
      tab = `<rect x="${r.x + 4}" y="${r.y + S + 3}" width="${S - 8}" height="9" rx="2.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"/>`;
    } else if (whiteDir === 'B') {
      tab = `<rect x="${r.x + 4}" y="${r.y - 12}" width="${S - 8}" height="9" rx="2.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"/>`;
    } else if (whiteDir === 'R') {
      tab = `<rect x="${r.x + S + 3}" y="${r.y + 4}" width="9" height="${S - 8}" rx="2.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"/>`;
    } else if (whiteDir === 'L') {
      tab = `<rect x="${r.x - 12}" y="${r.y + 4}" width="9" height="${S - 8}" rx="2.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"/>`;
    }

    const badge = `
      <circle cx="${cx}" cy="${cy}" r="12" fill="${color}" stroke="#0f172a" stroke-width="1.5"/>
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11.5" font-weight="800" fill="#ffffff" font-family="system-ui, sans-serif">${badgeLetter}</text>
    `;
    return `${tab}${badge}`;
  }

  function renderDSlot(slotName) {
    const r = slotRect[slotName];
    if (solvedSet.has(slotName)) {
      return `
        <rect x="${r.x}" y="${r.y}" width="${S}" height="${S}" fill="#15803d" stroke="#1e293b" stroke-width="1.4" rx="2"/>
        <rect x="${r.x + 5}" y="${r.y + 5}" width="${S - 10}" height="${S - 10}" rx="4" fill="#ffffff" opacity="0.92"/>
        <text x="${r.x + S / 2}" y="${r.y + S / 2 + 3}" text-anchor="middle" font-size="8" font-weight="800" fill="#166534" font-family="system-ui, sans-serif">${slotName} ✓</text>
      `;
    }
    return `
      <rect x="${r.x}" y="${r.y}" width="${S}" height="${S}" fill="#334155" stroke="#1e293b" stroke-width="1.4" rx="2"/>
      <text x="${r.x + 6}" y="${r.y + 12}" font-size="7.5" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">${slotName}</text>
    `;
  }

  return `
    <svg viewBox="0 0 304 150" class="flb-svg flb-topbottom-svg" role="img" aria-label="Top and Bottom Layer diagram">
      <text x="${uX + S}" y="12" text-anchor="middle" font-size="10.5" font-weight="800" fill="currentColor" font-family="system-ui, sans-serif">TOP LAYER (U)</text>
      <text x="${dX + S}" y="12" text-anchor="middle" font-size="10.5" font-weight="800" fill="currentColor" font-family="system-ui, sans-serif">BOTTOM LAYER (D · White)</text>

      <rect x="${uX}" y="${Y}" width="${S}" height="${S}" fill="#334155" stroke="#1e293b" stroke-width="1.4" rx="2"/>
      <rect x="${uX + S}" y="${Y}" width="${S}" height="${S}" fill="#334155" stroke="#1e293b" stroke-width="1.4" rx="2"/>
      <rect x="${uX}" y="${Y + S}" width="${S}" height="${S}" fill="#334155" stroke="#1e293b" stroke-width="1.4" rx="2"/>
      <rect x="${uX + S}" y="${Y + S}" width="${S}" height="${S}" fill="#334155" stroke="#1e293b" stroke-width="1.4" rx="2"/>

      <text x="${uX + 6}" y="${Y + 12}" font-size="7.5" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">UBL</text>
      <text x="${uX + S + 6}" y="${Y + 12}" font-size="7.5" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">UBR</text>
      <text x="${uX + 6}" y="${Y + S + 12}" font-size="7.5" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">UFL</text>
      <text x="${uX + S + 6}" y="${Y + S + 12}" font-size="7.5" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">UFR</text>

      ${renderDSlot('DBL')}
      ${renderDSlot('DBR')}
      ${renderDSlot('DFL')}
      ${renderDSlot('DFR')}

      ${overlay.pieceA ? stickerMarker(overlay.pieceA.slot, overlay.pieceA.white, 'A', '#2563eb') : ''}
      ${overlay.pieceB && !solvedSet.has(overlay.pieceB.slot) ? stickerMarker(overlay.pieceB.slot, overlay.pieceB.white, 'B', '#d97706') : ''}

      <text x="${uX + S}" y="138" text-anchor="middle" font-size="8.5" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">${escapeHtml(overlay.footerU)}</text>
      <text x="${dX + S}" y="138" text-anchor="middle" font-size="8.5" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">${escapeHtml(overlay.footerD)}</text>
    </svg>
  `;
}

/**
 * Dual SVG #2 (PDF #2): Side-View looking directly at the R-face (Front on left, Back on right),
 * highlighting Rim Bars & clockwise R turn arrow.
 */
export function renderRFaceSideSvg(c) {
  const S = 44;
  const X = 42;
  const Y = 30;
  const slots = {
    UFR: { x: X, y: Y },
    UBR: { x: X + S, y: Y },
    DFR: { x: X, y: Y + S },
    DBR: { x: X + S, y: Y + S }
  };
  const overlay = getCaseCornerOverlay(c);
  const solvedSet = new Set(overlay.solvedBottomSlots);

  function drawPieceOnR(slotName, whiteDir, letter, color) {
    const pos = slots[slotName];
    if (!pos) return '';
    const cx = pos.x + S / 2;
    const cy = pos.y + S / 2;
    let tab = '';
    if (whiteDir === 'R') {
      tab = `<rect x="${pos.x + 5}" y="${pos.y + 5}" width="${S - 10}" height="${S - 10}" rx="5" fill="#ffffff" stroke="${color}" stroke-width="2.4"/>`;
    } else if (whiteDir === 'U') {
      tab = `<rect x="${pos.x + 4}" y="${pos.y - 11}" width="${S - 8}" height="8" rx="2.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"/>`;
    } else if (whiteDir === 'D') {
      tab = `<rect x="${pos.x + 4}" y="${pos.y + S + 3}" width="${S - 8}" height="8" rx="2.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"/>`;
    } else if (whiteDir === 'F') {
      tab = `<rect x="${pos.x - 11}" y="${pos.y + 4}" width="8" height="${S - 8}" rx="2.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"/>`;
    } else if (whiteDir === 'B') {
      tab = `<rect x="${pos.x + S + 3}" y="${pos.y + 4}" width="8" height="${S - 8}" rx="2.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"/>`;
    }
    return `
      ${tab}
      <circle cx="${cx}" cy="${cy}" r="11.5" fill="${color}" stroke="#0f172a" stroke-width="1.5"/>
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff" font-family="system-ui, sans-serif">${letter}</text>
    `;
  }

  let rimOverlay = '';
  if (c.rimBarType === 'front') {
    rimOverlay = `<rect x="${X - 14}" y="${Y + 2}" width="14" height="${2 * S - 4}" rx="4" fill="none" stroke="#22c55e" stroke-width="2.6"/>`;
  } else if (c.rimBarType === 'top') {
    rimOverlay = `<rect x="${X + 2}" y="${Y - 14}" width="${2 * S - 4}" height="14" rx="4" fill="none" stroke="#22c55e" stroke-width="2.6"/>`;
  } else if (c.rimBarType === 'back') {
    rimOverlay = `<rect x="${X + 2 * S}" y="${Y + 2}" width="14" height="${2 * S - 4}" rx="4" fill="none" stroke="#22c55e" stroke-width="2.6"/>`;
  }

  const offSliceNotes = [];
  if (overlay.pieceA && !slots[overlay.pieceA.slot]) offSliceNotes.push(`A (${overlay.pieceA.slot}:${overlay.pieceA.white})`);
  if (overlay.pieceB && !slots[overlay.pieceB.slot]) offSliceNotes.push(`B (${overlay.pieceB.slot}:${overlay.pieceB.white})`);
  const algText = c.ruAlg || c.alg || getCasePrimaryMoves(c);
  const mvCount = getCaseMoveCount(c);

  return `
    <svg viewBox="0 0 184 150" class="flb-svg flb-rface-svg" role="img" aria-label="R-Face side view">
      <text x="${X + S}" y="12" text-anchor="middle" font-size="10.5" font-weight="800" fill="currentColor" font-family="system-ui, sans-serif">R-FACE VIEW (Front ← → Back)</text>
      <rect x="${X}" y="${Y}" width="${S}" height="${S}" fill="#b91c1c" opacity="0.22" stroke="#1e293b" stroke-width="1.4" rx="2"/>
      <rect x="${X + S}" y="${Y}" width="${S}" height="${S}" fill="#b91c1c" opacity="0.22" stroke="#1e293b" stroke-width="1.4" rx="2"/>
      <rect x="${X}" y="${Y + S}" width="${S}" height="${S}" fill="${solvedSet.has('DFR') ? '#15803d' : '#b91c1c'}" opacity="${solvedSet.has('DFR') ? '0.45' : '0.22'}" stroke="#1e293b" stroke-width="1.4" rx="2"/>
      <rect x="${X + S}" y="${Y + S}" width="${S}" height="${S}" fill="${solvedSet.has('DBR') ? '#15803d' : '#b91c1c'}" opacity="${solvedSet.has('DBR') ? '0.45' : '0.22'}" stroke="#1e293b" stroke-width="1.4" rx="2"/>

      <text x="${X - 4}" y="${Y + S}" text-anchor="end" font-size="8" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">F</text>
      <text x="${X + 2 * S + 6}" y="${Y + S}" text-anchor="start" font-size="8" font-weight="700" fill="#94a3b8" font-family="system-ui, sans-serif">B</text>

      ${overlay.pieceA ? drawPieceOnR(overlay.pieceA.slot, overlay.pieceA.white, 'A', '#2563eb') : ''}
      ${overlay.pieceB && !solvedSet.has(overlay.pieceB.slot) ? drawPieceOnR(overlay.pieceB.slot, overlay.pieceB.white, 'B', '#d97706') : ''}
      ${solvedSet.has('DFR') ? `<text x="${X + S / 2}" y="${Y + S + S / 2 + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#22c55e" font-family="system-ui, sans-serif">✓</text>` : ''}
      ${solvedSet.has('DBR') ? `<text x="${X + S + S / 2}" y="${Y + S + S / 2 + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#22c55e" font-family="system-ui, sans-serif">✓</text>` : ''}
      ${rimOverlay}

      <text x="${X + S}" y="135" text-anchor="middle" font-size="8.5" font-weight="700" fill="${c.isRimBar ? '#22c55e' : '#94a3b8'}" font-family="system-ui, sans-serif">
        ${c.isRimBar
          ? `Rim Bar (${c.rimBarType}) → 1 move: ${algText}`
          : (offSliceNotes.length ? `On L side: ${offSliceNotes.join(' · ')}` : `${escapeHtml(algText)} (${mvCount}m)`)}
      </text>
    </svg>
  `;
}

/**
 * Render bottom-face comparison SVGs for 1st Face Study view.
 */
export function renderBottomOutcomeSvg(kind) {
  const S = 30;
  const P = 14;
  const barTop = kind === 'bar' ? '#22c55e' : kind === 'solved' ? '#22c55e' : '#f59e0b';
  const colors = kind === 'solved'
    ? ['#16a34a', '#16a34a', '#2563eb', '#2563eb', '#ef4444', '#ef4444', '#f97316', '#f97316']
    : kind === 'bar'
      ? ['#16a34a', '#16a34a', '#2563eb', '#ef4444', '#f97316', '#f97316', '#ef4444', '#2563eb']
      : ['#16a34a', '#2563eb', '#ef4444', '#16a34a', '#f97316', '#2563eb', '#ef4444', '#f97316'];

  // 2x2 white center with top/bottom/left/right side perimeter bars
  return `
    <svg viewBox="0 0 88 88" class="ff-outcome-svg" aria-hidden="true">
      <rect x="${P}" y="${P}" width="${S}" height="${S}" fill="#ffffff" stroke="#1e293b" stroke-width="1.3" rx="2"/>
      <rect x="${P + S}" y="${P}" width="${S}" height="${S}" fill="#ffffff" stroke="#1e293b" stroke-width="1.3" rx="2"/>
      <rect x="${P}" y="${P + S}" width="${S}" height="${S}" fill="#ffffff" stroke="#1e293b" stroke-width="1.3" rx="2"/>
      <rect x="${P + S}" y="${P + S}" width="${S}" height="${S}" fill="#ffffff" stroke="#1e293b" stroke-width="1.3" rx="2"/>

      <!-- Back edge bar (top in diagram) -->
      <rect x="${P}" y="4" width="${S}" height="7" fill="${colors[0]}" stroke="#1e293b" stroke-width="1" rx="1"/>
      <rect x="${P + S}" y="4" width="${S}" height="7" fill="${colors[1]}" stroke="#1e293b" stroke-width="1" rx="1"/>
      <!-- Front edge -->
      <rect x="${P}" y="${P + 2 * S + 3}" width="${S}" height="7" fill="${colors[2]}" stroke="#1e293b" stroke-width="1" rx="1"/>
      <rect x="${P + S}" y="${P + 2 * S + 3}" width="${S}" height="7" fill="${colors[3]}" stroke="#1e293b" stroke-width="1" rx="1"/>
      <!-- Left edge -->
      <rect x="4" y="${P}" width="7" height="${S}" fill="${colors[4]}" stroke="#1e293b" stroke-width="1" rx="1"/>
      <rect x="4" y="${P + S}" width="7" height="${S}" fill="${colors[5]}" stroke="#1e293b" stroke-width="1" rx="1"/>
      <!-- Right edge -->
      <rect x="${P + 2 * S + 3}" y="${P}" width="7" height="${S}" fill="${colors[6]}" stroke="#1e293b" stroke-width="1" rx="1"/>
      <rect x="${P + 2 * S + 3}" y="${P + S}" width="7" height="${S}" fill="${colors[7]}" stroke="#1e293b" stroke-width="1" rx="1"/>
      ${kind === 'diag'
        ? `<line x1="22" y1="22" x2="66" y2="66" stroke="${barTop}" stroke-width="2.5" stroke-dasharray="4 3"/>
           <line x1="66" y1="22" x2="22" y2="66" stroke="${barTop}" stroke-width="2.5" stroke-dasharray="4 3"/>`
        : ''}
    </svg>
  `;
}

export function parseSetupAndAlg(setupStr, algStr) {
  const rawSetup = `z2 ${setupStr || ''}`.trim();
  const parsedSetup = parseScrambleInput(rawSetup);
  const setupMoves = parsedSetup.ok ? parsedSetup.moves : cleanAlg(rawSetup).split(/\s+/).filter(Boolean);
  const cleanSol = cleanAlg(algStr || '');
  const parsedSol = cleanSol ? parseScrambleInput(cleanSol) : { ok: false };
  const algMoves = parsedSol.ok ? parsedSol.moves : (cleanSol ? cleanSol.split(/\s+/).filter(Boolean) : []);
  return {
    setupMoves,
    algMoves,
    combinedMoves: [...setupMoves, ...algMoves]
  };
}

export async function resetDisplayCamera(el) {
  if (!el?.player) return;
  try {
    const p = await el.player.experimentalCurrentThreeJSPuzzleObject?.();
    if (p) {
      p.quaternion.set(0, 0, 0, 1);
      p.rotation.set(0, 0, 0);
      p.scheduleRenderCallback?.();
    }
  } catch {}
  try {
    el.player.cameraLatitude = 25;
    el.player.cameraLongitude = 30;
    el.player.cameraDistance = 6;
  } catch {}
  try {
    el.player.experimentalModel?.twistySceneModel?.orbitCoordinatesRequest?.set?.('auto');
  } catch {}
}

export function seekPlayerWithIndexer(el, idx, setupCount, totalCount, targetCount) {
  const clamped = Math.max(setupCount, Math.min(totalCount, targetCount));
  if (clamped <= 0) {
    el.player.controller?.jumpToStart?.({ flash: false });
    return 0;
  }
  if (clamped >= totalCount) {
    el.player.controller?.jumpToEnd?.({ flash: false });
    return totalCount;
  }
  const targetIdx = clamped - 1;
  const endTs = idx.indexToMoveStartTimestamp(targetIdx) + idx.moveDuration(targetIdx);
  el.player.experimentalModel.timestampRequest.set(endTs);
  return clamped;
}

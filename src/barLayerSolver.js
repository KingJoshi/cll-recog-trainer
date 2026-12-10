/**
 * Bar-First + Trigger-Aware 2x2 First Layer Solver
 *
 * Mimics how speedcubers actually blockbuild a 2x2 1st Layer:
 *  Stage 1: Build (or keep) a 2-piece Bar on D-Left (DFL + DBL) in 0–3 moves.
 *  Stage 2: Solve the remaining Front-Right (DFR) + Back-Right (DBR) corners
 *           using single turns (<R, U>) plus common speedcubing triggers
 *           (R U R', R U' R', R U2 R', R' U' R, R' U R, R' U2 R, F' U' F,
 *           F' U F, F' U2 F, Righty, Inv Righty, Sledge, Hedge) weighted as 1 step.
 */

import { Alg } from 'cubing/alg';
import { OPPOSITE_COLOR } from './cube/cubeUtils.js';
import {
    PIECE_COLORS,
    FACE_ORDER,
    getSolverContext,
    getSolvedBottomLayer,
    identifyCaseUniversal,
    countFaceOnD,
    getInspComplexity,
    pack2x2CornersKey,
    normalizeFMoveMode,
    countFMoveStats
} from './layerSolver.js';

const RU_MOVES = ['R', 'R2', "R'", 'U', 'U2', "U'"];

export const BAR_FINISH_CHUNKS = [
    // Single turns (1.0 step)
    { id: 'U', moves: 'U', label: 'U', isSingle: true, isTrigger: false, stepCost: 1.0, htm: 1, ruOnly: true, firstFace: 'U', lastFace: 'U' },
    { id: "U'", moves: "U'", label: "U'", isSingle: true, isTrigger: false, stepCost: 1.0, htm: 1, ruOnly: true, firstFace: 'U', lastFace: 'U' },
    { id: 'U2', moves: 'U2', label: 'U2', isSingle: true, isTrigger: false, stepCost: 1.0, htm: 1, ruOnly: true, firstFace: 'U', lastFace: 'U' },
    { id: 'R', moves: 'R', label: 'R', isSingle: true, isTrigger: false, stepCost: 1.0, htm: 1, ruOnly: true, firstFace: 'R', lastFace: 'R' },
    { id: "R'", moves: "R'", label: "R'", isSingle: true, isTrigger: false, stepCost: 1.0, htm: 1, ruOnly: true, firstFace: 'R', lastFace: 'R' },
    { id: 'R2', moves: 'R2', label: 'R2', isSingle: true, isTrigger: false, stepCost: 1.0, htm: 1, ruOnly: true, firstFace: 'R', lastFace: 'R' },

    // Pure <R, U> triggers (counted as 1 step; slight tie-breaker over raw 1-move turns)
    { id: 'rur', moves: "R U R'", label: "R U R'", isSingle: false, isTrigger: true, stepCost: 1.05, htm: 3, ruOnly: true, firstFace: 'R', lastFace: 'R' },
    { id: 'ruprp', moves: "R U' R'", label: "R U' R'", isSingle: false, isTrigger: true, stepCost: 1.05, htm: 3, ruOnly: true, firstFace: 'R', lastFace: 'R' },
    { id: 'ru2rp', moves: "R U2 R'", label: "R U2 R'", isSingle: false, isTrigger: true, stepCost: 1.06, htm: 3, ruOnly: true, firstFace: 'R', lastFace: 'R' },
    { id: 'rpupR', moves: "R' U' R", label: "R' U' R", isSingle: false, isTrigger: true, stepCost: 1.05, htm: 3, ruOnly: true, firstFace: 'R', lastFace: 'R' },
    { id: 'rpUR', moves: "R' U R", label: "R' U R", isSingle: false, isTrigger: true, stepCost: 1.05, htm: 3, ruOnly: true, firstFace: 'R', lastFace: 'R' },
    { id: 'rpU2R', moves: "R' U2 R", label: "R' U2 R", isSingle: false, isTrigger: true, stepCost: 1.06, htm: 3, ruOnly: true, firstFace: 'R', lastFace: 'R' },
    { id: 'righty', moves: "R U R' U'", label: 'Righty', isSingle: false, isTrigger: true, stepCost: 1.08, htm: 4, ruOnly: true, firstFace: 'R', lastFace: 'U' },
    { id: 'inv_righty', moves: "U R U' R'", label: 'Inv Righty', isSingle: false, isTrigger: true, stepCost: 1.08, htm: 4, ruOnly: true, firstFace: 'U', lastFace: 'R' },

    // Front-slot & Sledge/Hedge/Alg-F triggers (counted as 1 step)
    { id: 'fpupf', moves: "F' U' F", label: "F' U' F", isSingle: false, isTrigger: true, stepCost: 1.07, htm: 3, ruOnly: false, algFriendlyF: false, firstFace: 'F', lastFace: 'F' },
    { id: 'fpUf', moves: "F' U F", label: "F' U F", isSingle: false, isTrigger: true, stepCost: 1.07, htm: 3, ruOnly: false, algFriendlyF: false, firstFace: 'F', lastFace: 'F' },
    { id: 'fpU2f', moves: "F' U2 F", label: "F' U2 F", isSingle: false, isTrigger: true, stepCost: 1.08, htm: 3, ruOnly: false, algFriendlyF: false, firstFace: 'F', lastFace: 'F' },
    { id: 'sledge', moves: "R' F R F'", label: 'Sledge', isSingle: false, isTrigger: true, stepCost: 1.09, htm: 4, ruOnly: false, algFriendlyF: true, firstFace: 'R', lastFace: 'F' },
    { id: 'hedge', moves: "F R' F' R", label: 'Hedge', isSingle: false, isTrigger: true, stepCost: 1.09, htm: 4, ruOnly: false, algFriendlyF: true, firstFace: 'F', lastFace: 'R' },
    { id: 'r2_sledge', moves: "R2 F R F'", label: "R2 F R F'", isSingle: false, isTrigger: true, stepCost: 1.10, htm: 4, ruOnly: false, algFriendlyF: true, firstFace: 'R', lastFace: 'F' },
    { id: 'hedge_r2', moves: "F R' F' R2", label: "F R' F' R2", isSingle: false, isTrigger: true, stepCost: 1.10, htm: 4, ruOnly: false, algFriendlyF: true, firstFace: 'F', lastFace: 'R' }
];

// Slots outside the DFL(5)+DBL(6) Left Bar
export const BAR_FREE_SLOTS = [0, 1, 2, 3, 4, 7];
const SLOT_TO_FREE_IDX = new Int8Array(8).fill(-1);
BAR_FREE_SLOTS.forEach((slot, idx) => { SLOT_TO_FREE_IDX[slot] = idx; });

// State index in [0..269]: ((fpFreeIdx * 3 + fpRelOri) * 18) + (bpFreeIdx * 3 + bpRelOri)
function encodeBarStateIdx(fpSlot, fpRelOri, bpSlot, bpRelOri) {
    const fpF = SLOT_TO_FREE_IDX[fpSlot];
    const bpF = SLOT_TO_FREE_IDX[bpSlot];
    if (fpF < 0 || bpF < 0 || fpSlot === bpSlot) return -1;
    return (fpF * 3 + fpRelOri) * 18 + (bpF * 3 + bpRelOri);
}

// Goal state in canonical Bar-on-Left frame: FP at slot 4 (ori 0), BP at slot 7 (ori 0)
export const GOAL_BAR_STATE_IDX = encodeBarStateIdx(4, 0, 7, 0);

let cachedBarTriggerTables = null;

/**
 * Given a pattern with known bottom color `bottomColor`, compute the sticker-relative
 * orientation in `{0, 1, 2}` (`0` = bottomColor on U/D, `1` = on CW side, `2` = on CCW side).
 */
function getRelOriAtSlot(patternDataCorners, slot, bottomColor) {
    const pId = patternDataCorners.pieces[slot];
    const ori = patternDataCorners.orientation[slot];
    const colors = PIECE_COLORS[pId];
    if (colors[(3 - ori) % 3] === bottomColor) return 0;
    if (colors[(4 - ori) % 3] === bottomColor) return 1;
    if (colors[(5 - ori) % 3] === bottomColor) return 2;
    return -1;
}

/**
 * Build the 18-entry single-piece forward mapping `(slot, relOri) -> (nextSlot, nextRelOri)`
 * for an arbitrary transformation `trans` preserving DFL+DBL, by finding where `FP` (canonical
 * white-blue-red piece `1`) lands when placed at every `(slot, relOri)`.
 */
function buildSinglePieceMap(ctx, baseSolved, algStr) {
    const alg = new Alg(algStr);
    const trans = ctx.kp.algToTransformation(alg);
    const KPattern = baseSolved.constructor;
    const baseCorners = baseSolved.patternData['CORNERS'];
    const fwdMap = new Array(18);
    const invMap = new Array(18);

    for (let f = 0; f < 6; f++) {
        const srcSlot = BAR_FREE_SLOTS[f];
        for (let srcOri = 0; srcOri < 3; srcOri++) {
            const pieces = [...baseCorners.pieces];
            const orientation = [...baseCorners.orientation];
            // Place canonical FP piece 1 (white on D when ori=0) at (srcSlot, srcOri)
            const prevPieceAtSrc = pieces[srcSlot];
            if (srcSlot !== 4) {
                pieces[4] = prevPieceAtSrc;
                pieces[srcSlot] = 1;
            }
            orientation[srcSlot] = srcOri;
            const testPat = new KPattern(ctx.kp, {
                CORNERS: { pieces, orientation }
            });

            const afterPat = testPat.applyTransformation(trans);
            const ad = afterPat.patternData['CORNERS'];
            const dstSlot = ad.pieces.indexOf(1);
            const dstOri = getRelOriAtSlot(ad, dstSlot, 'white');
            const fromIdx = f * 3 + srcOri;
            const toIdx = SLOT_TO_FREE_IDX[dstSlot] * 3 + dstOri;
            fwdMap[fromIdx] = toIdx;
            invMap[toIdx] = fromIdx;
        }
    }
    return { fwdMap, invMap };
}

function buildDijkstraTable(chunks, singlePieceMaps) {
    // 270 possible valid (fp, bp) states in a 324-slot table (diagonal fpFreeIdx === bpFreeIdx unused)
    const dist = new Float64Array(324).fill(Infinity);
    const stepArr = new Uint8Array(324);
    const htmArr = new Uint8Array(324);
    const nextStateArr = new Int16Array(324).fill(-1);
    const nextChunkArr = new Int8Array(324).fill(-1);

    dist[GOAL_BAR_STATE_IDX] = 0;

    // Simple priority queue / bucket loop (at most 324 states, takes < 0.3ms)
    const visited = new Uint8Array(324);
    while (true) {
        let bestIdx = -1;
        let bestCost = Infinity;
        for (let i = 0; i < 324; i++) {
            if (!visited[i] && dist[i] < bestCost) {
                bestCost = dist[i];
                bestIdx = i;
            }
        }
        if (bestIdx === -1) break;
        visited[bestIdx] = 1;

        const dstFpCode = Math.floor(bestIdx / 18);
        const dstBpCode = bestIdx % 18;
        const firstNextChunkIdx = nextChunkArr[bestIdx];
        const firstNextChunk = firstNextChunkIdx >= 0 ? chunks[firstNextChunkIdx] : null;

        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
            const c = chunks[cIdx];
            // Never emit a trailing U move right before reaching solved bottom layer
            if (bestIdx === GOAL_BAR_STATE_IDX && c.isSingle && c.lastFace === 'U') continue;
            // Prune consecutive chunks whose boundary moves touch the same face (avoids R + R' cancellations or split R2)
            if (firstNextChunk && c.lastFace === firstNextChunk.firstFace) {
                continue;
            }

            const inv = singlePieceMaps[c.id].invMap;
            const srcFpCode = inv[dstFpCode];
            const srcBpCode = inv[dstBpCode];
            const prevIdx = srcFpCode * 18 + srcBpCode;
            if (visited[prevIdx]) continue;

            const nextCost = bestCost + c.stepCost;
            const nextSteps = stepArr[bestIdx] + 1;
            const nextHtm = htmArr[bestIdx] + c.htm;

            const prevCost = dist[prevIdx];
            if (
                nextCost < prevCost - 1e-6 ||
                (Math.abs(nextCost - prevCost) <= 1e-6 && nextHtm < htmArr[prevIdx])
            ) {
                dist[prevIdx] = nextCost;
                stepArr[prevIdx] = nextSteps;
                htmArr[prevIdx] = nextHtm;
                nextStateArr[prevIdx] = bestIdx;
                nextChunkArr[prevIdx] = cIdx;
            }
        }
    }

    const entries = new Array(324).fill(null);
    for (let fpF = 0; fpF < 6; fpF++) {
        for (let fpO = 0; fpO < 3; fpO++) {
            for (let bpF = 0; bpF < 6; bpF++) {
                if (fpF === bpF) continue;
                for (let bpO = 0; bpO < 3; bpO++) {
                    const startIdx = (fpF * 3 + fpO) * 18 + (bpF * 3 + bpO);
                    if (!Number.isFinite(dist[startIdx])) continue;
                    const seq = [];
                    let cur = startIdx;
                    while (cur !== GOAL_BAR_STATE_IDX && nextChunkArr[cur] >= 0) {
                        const ch = chunks[nextChunkArr[cur]];
                        seq.push({
                            id: ch.id,
                            moves: ch.moves,
                            label: ch.label,
                            isTrigger: ch.isTrigger,
                            htm: ch.htm
                        });
                        cur = nextStateArr[cur];
                    }
                    entries[startIdx] = {
                        cost: dist[startIdx],
                        stepCount: stepArr[startIdx],
                        htm: htmArr[startIdx],
                        chunks: seq
                    };
                }
            }
        }
    }

    return entries;
}

export async function getBarTriggerTables(ctxArg = null) {
    if (cachedBarTriggerTables) return cachedBarTriggerTables;
    const ctx = ctxArg || (await getSolverContext());
    const baseSolved = ctx.def.applyAlg(new Alg('z2 y2'));

    const singlePieceMaps = {};
    for (const c of BAR_FINISH_CHUNKS) {
        singlePieceMaps[c.id] = buildSinglePieceMap(ctx, baseSolved, c.moves);
    }

    const ruChunks = BAR_FINISH_CHUNKS.filter(c => c.ruOnly);
    const sledgeChunks = BAR_FINISH_CHUNKS.filter(c => c.ruOnly || c.algFriendlyF);
    const allTable = buildDijkstraTable(BAR_FINISH_CHUNKS, singlePieceMaps);
    const sledgeTable = buildDijkstraTable(sledgeChunks, singlePieceMaps);
    const ruTable = buildDijkstraTable(ruChunks, singlePieceMaps);

    cachedBarTriggerTables = { allTable, sledgeTable, ruTable };
    return cachedBarTriggerTables;
}

/**
 * Check if `pattern` has a solved Left Bar (`DFL` slot 5 + `DBL` slot 6) for bottom color `face`.
 * Returns full color-frame descriptor `{ bottom, top, left, right, front, back }` or `null`.
 */
export function hasSolvedBarOnLeft(pattern, face) {
    const d = pattern.patternData['CORNERS'];
    const p = d.pieces;
    const o = d.orientation;

    const s5_d = PIECE_COLORS[p[5]][(3 - o[5]) % 3];
    const s6_d = PIECE_COLORS[p[6]][(3 - o[6]) % 3];
    if (s5_d !== face || s6_d !== face) return null;

    const s5_l = PIECE_COLORS[p[5]][(4 - o[5]) % 3];
    const s6_l = PIECE_COLORS[p[6]][(5 - o[6]) % 3];
    if (s5_l !== s6_l) return null;

    const s5_f = PIECE_COLORS[p[5]][(5 - o[5]) % 3];
    const s6_b = PIECE_COLORS[p[6]][(4 - o[6]) % 3];
    return {
        bottom: face,
        top: OPPOSITE_COLOR[face],
        left: s5_l,
        right: OPPOSITE_COLOR[s5_l],
        front: s5_f,
        back: s6_b
    };
}

/**
 * Check if `pattern` has a solved Back Bar (`DBL` slot 6 + `DBR` slot 7) for bottom color `face`.
 * Applying `y'` rotates Back Bar to Left Bar (`DFL + DBL`).
 */
export function hasSolvedBackBar(pattern, face) {
    const d = pattern.patternData['CORNERS'];
    const p = d.pieces;
    const o = d.orientation;

    const s6_d = PIECE_COLORS[p[6]][(3 - o[6]) % 3];
    const s7_d = PIECE_COLORS[p[7]][(3 - o[7]) % 3];
    if (s6_d !== face || s7_d !== face) return false;

    const s6_b = PIECE_COLORS[p[6]][(4 - o[6]) % 3];
    const s7_b = PIECE_COLORS[p[7]][(5 - o[7]) % 3];
    return s6_b === s7_b;
}

/**
 * Check if `pattern` has a solved Front Bar (`DFL` slot 5 + `DFR` slot 4) for bottom color `face`.
 * Applying `y` rotates Front Bar to Left Bar (`DFL + DBL`).
 */
export function hasSolvedFrontBar(pattern, face) {
    const d = pattern.patternData['CORNERS'];
    const p = d.pieces;
    const o = d.orientation;

    const s5_d = PIECE_COLORS[p[5]][(3 - o[5]) % 3];
    const s4_d = PIECE_COLORS[p[4]][(3 - o[4]) % 3];
    if (s5_d !== face || s4_d !== face) return false;

    const s5_f = PIECE_COLORS[p[5]][(5 - o[5]) % 3];
    const s4_f = PIECE_COLORS[p[4]][(4 - o[4]) % 3];
    return s5_f === s4_f;
}

/**
 * Extract `(fpSlot, fpRelOri, bpSlot, bpRelOri)` and state table index from any `pattern`
 * that already has `barFrame` solved on `DFL + DBL`.
 */
export function extractBarState(pattern, barFrame) {
    const d = pattern.patternData['CORNERS'];
    const fpKey = [barFrame.bottom, barFrame.front, barFrame.right].sort().join(',');
    const bpKey = [barFrame.bottom, barFrame.right, barFrame.back].sort().join(',');

    let fpSlot = -1;
    let fpRelOri = -1;
    let bpSlot = -1;
    let bpRelOri = -1;

    for (const s of BAR_FREE_SLOTS) {
        const pieceKey = [...PIECE_COLORS[d.pieces[s]]].sort().join(',');
        if (pieceKey === fpKey) {
            fpSlot = s;
            fpRelOri = getRelOriAtSlot(d, s, barFrame.bottom);
        } else if (pieceKey === bpKey) {
            bpSlot = s;
            bpRelOri = getRelOriAtSlot(d, s, barFrame.bottom);
        }
    }

    if (fpSlot < 0 || bpSlot < 0 || fpRelOri < 0 || bpRelOri < 0) return null;
    const stateIdx = encodeBarStateIdx(fpSlot, fpRelOri, bpSlot, bpRelOri);
    return stateIdx >= 0 ? { fpSlot, fpRelOri, bpSlot, bpRelOri, stateIdx } : null;
}

function areChunkListsEqual(a = [], b = []) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i].moves !== b[i].moves) return false;
    }
    return true;
}

/**
 * Find 2x2 1st Layer solutions that first form (or reuse) a Left Bar (`DFL + DBL`)
 * and then finish the remaining 2 right-side corners (`DFR + DBR`) using common triggers
 * (R U R', Righty, Sledge, Hedge, F' U' F, etc.) weighted as 1 conceptual step each.
 * Supports `fMoveMode`: `'no-f' | 'sledge-only' | 'allow'` (default `'sledge-only'`).
 */
export async function findBarTriggerLayerSolutions(
    scramble,
    targetFaces = ['white'],
    { maxBarDepth = 2, fMoveMode = 'sledge-only' } = {}
) {
    if (!scramble || !scramble.trim()) return [];

    const mode = normalizeFMoveMode(fMoveMode, 'sledge-only');
    const allowedFaces = new Set((targetFaces && targetFaces.length > 0 ? targetFaces : ['white']).map(f => String(f).toLowerCase()));
    const ctx = await getSolverContext();
    const { allTable, sledgeTable, ruTable } = await getBarTriggerTables(ctx);
    const primaryTable = mode === 'no-f' ? ruTable : (mode === 'sledge-only' ? sledgeTable : allTable);

    let scrambled;
    try {
        scrambled = ctx.def.applyAlg(new Alg(scramble.trim()));
    } catch {
        return [];
    }

    const scrambleCounts = {};
    for (const f of allowedFaces) {
        scrambleCounts[f] = countFaceOnD(scrambled, f);
    }

    const rawCandidates = [];

    const runBarBfs = (startPat, depthLimit, movesAllowed, onVisit) => {
        if (depthLimit <= 0) return;
        const visited = new Map();
        visited.set(pack2x2CornersKey(startPat), 0);
        let queue = [{ pattern: startPat, moves: [] }];
        for (let depth = 1; depth <= depthLimit; depth++) {
            const nextQueue = [];
            for (const item of queue) {
                const lastFace = item.moves.length > 0 ? item.moves[item.moves.length - 1][0] : '';
                for (const m of movesAllowed) {
                    if (m[0] === lastFace) continue;
                    const nextPat = item.pattern.applyTransformation(ctx.moveTrans[m]);
                    const stateKey = pack2x2CornersKey(nextPat);
                    const seenDepth = visited.get(stateKey);
                    if (seenDepth !== undefined && seenDepth <= depth) continue;
                    visited.set(stateKey, depth);

                    const nextMoves = [...item.moves, m];
                    const shouldStop = onVisit(nextPat, nextMoves);
                    if (!shouldStop && depth < depthLimit) {
                        nextQueue.push({ pattern: nextPat, moves: nextMoves });
                    }
                }
            }
            queue = nextQueue;
        }
    };

    const searchWithBarDepth = (barLimit) => {
        for (const insp of ctx.orientations) {
            const orientedPattern = insp ? scrambled.applyAlg(new Alg(insp)) : scrambled;
            const d = orientedPattern.patternData['CORNERS'];
            const dblColor = PIECE_COLORS[d.pieces[6]][(3 - d.orientation[6]) % 3];
            const dflColor = PIECE_COLORS[d.pieces[5]][(3 - d.orientation[5]) % 3];
            const orientFaces = new Set([dblColor, dflColor].filter(c => allowedFaces.has(c)));
            if (orientFaces.size === 0) continue;

            for (const face of orientFaces) {
                const orientedDCount = countFaceOnD(orientedPattern, face);
                const scrambleDCount = scrambleCounts[face] || 0;
                const keepsScrambleD = (!insp || insp === 'none' || insp === 'y' || insp === 'y2' || insp === "y'");
                const inspComplexity = getInspComplexity(insp);

                const canLeftBar = dblColor === face;
                const canBackBarRU = dblColor === face;
                const canFrontBarRU = dflColor === face;

                const barMatches = [];
                const initBar = canLeftBar ? hasSolvedBarOnLeft(orientedPattern, face) : null;
                if (initBar) {
                    barMatches.push({ pattern: orientedPattern, barFrame: initBar, barTurns: [], barRotation: '' });
                } else if (barLimit > 0) {
                    // Pass A: Pure <R, U> bar creation (Back Bar + y', Front Bar + y) — zero F moves
                    if (canBackBarRU || canFrontBarRU) {
                        runBarBfs(orientedPattern, barLimit, RU_MOVES, (nextPat, nextMoves) => {
                            let matchedAny = false;
                            if (canBackBarRU && hasSolvedBackBar(nextPat, face)) {
                                const rotPat = nextPat.applyTransformation(ctx.yRots["y'"]);
                                const barFrame = hasSolvedBarOnLeft(rotPat, face);
                                if (barFrame) {
                                    barMatches.push({ pattern: rotPat, barFrame, barTurns: nextMoves, barRotation: "y'" });
                                    matchedAny = true;
                                }
                            }
                            if (canFrontBarRU && hasSolvedFrontBar(nextPat, face)) {
                                const rotPat = nextPat.applyTransformation(ctx.yRots.y);
                                const barFrame = hasSolvedBarOnLeft(rotPat, face);
                                if (barFrame) {
                                    barMatches.push({ pattern: rotPat, barFrame, barTurns: nextMoves, barRotation: 'y' });
                                    matchedAny = true;
                                }
                            }
                            return matchedAny;
                        });
                    }

                    // Pass B: Direct {R, U, F} Left Bar creation (omitted in no-f mode)
                    if (mode !== 'no-f' && canLeftBar) {
                        runBarBfs(orientedPattern, barLimit, ctx.moveNames, (nextPat, nextMoves) => {
                            const barFrame = hasSolvedBarOnLeft(nextPat, face);
                            if (barFrame) {
                                barMatches.push({ pattern: nextPat, barFrame, barTurns: nextMoves, barRotation: '' });
                                return true;
                            }
                            return false;
                        });
                    }
                }

                for (const { pattern: barPat, barFrame, barTurns, barRotation } of barMatches) {
                    const state = extractBarState(barPat, barFrame);
                    if (!state) continue;

                    const finishes = [];
                    const primary = primaryTable[state.stateIdx];
                    if (primary) finishes.push(primary);
                    if (mode !== 'no-f') {
                        const ruAlt = ruTable[state.stateIdx];
                        if (ruAlt && (!primary || (!areChunkListsEqual(ruAlt.chunks, primary.chunks) && ruAlt.stepCount <= primary.stepCount + 1))) {
                            finishes.push(ruAlt);
                        }
                    }

                    for (const finish of finishes) {
                        const finishMovesStr = finish.chunks.map(c => c.moves).join(' ');
                        const barTurnMoves = barTurns.join(' ');
                        const barMovesStr = [...barTurns, ...(barRotation ? [barRotation] : [])].join(' ');
                        const fullMovesStr = [barMovesStr, finishMovesStr].filter(Boolean).join(' ');

                        const { fMoveCount, nonSledgeFCount } = countFMoveStats(fullMovesStr);
                        if (mode === 'no-f' && fMoveCount > 0) continue;

                        const finalPat = finishMovesStr ? barPat.applyAlg(new Alg(finishMovesStr)) : barPat;
                        const solvedLayer = getSolvedBottomLayer(finalPat);
                        if (!solvedLayer || solvedLayer.bottom !== face) continue;

                        const stepCount = barTurns.length + finish.stepCount;
                        const moveCount = barTurns.length + finish.htm;
                        const rotPenalty = barRotation ? (mode === 'allow' ? 0.25 : 0.15) : 0;
                        const rankScore = mode === 'sledge-only'
                            ? stepCount + nonSledgeFCount * 0.8 + rotPenalty
                            : stepCount + rotPenalty;

                        const caseId = identifyCaseUniversal(finalPat, ctx, solvedLayer);
                        rawCandidates.push({
                            face,
                            inspection: insp || 'none',
                            moves: fullMovesStr,
                            moveCount,
                            stepCount,
                            rankScore,
                            barMoves: barMovesStr,
                            barTurnMoves,
                            barRotation,
                            barMoveCount: barTurns.length,
                            finishMoves: finishMovesStr,
                            finishStepCount: finish.stepCount,
                            finishChunks: finish.chunks,
                            triggersUsed: finish.chunks.filter(c => c.isTrigger).map(c => c.label),
                            fMoveCount,
                            nonSledgeFCount,
                            caseId,
                            style: 'bar',
                            orientedDCount,
                            scrambleDCount,
                            keepsScrambleD,
                            inspComplexity
                        });
                    }
                }
            }
        }
    };

    searchWithBarDepth(maxBarDepth);
    if (rawCandidates.length === 0 && maxBarDepth < 3) {
        searchWithBarDepth(3);
    }

    rawCandidates.sort((a, b) => {
        if (Math.abs(a.rankScore - b.rankScore) > 1e-6) return a.rankScore - b.rankScore;
        if (a.stepCount !== b.stepCount) return a.stepCount - b.stepCount;
        if (a.barMoveCount !== b.barMoveCount) return a.barMoveCount - b.barMoveCount;
        if (a.moveCount !== b.moveCount) return a.moveCount - b.moveCount;
        if (a.scrambleDCount > 0 || b.scrambleDCount > 0) {
            if (a.keepsScrambleD !== b.keepsScrambleD) {
                return (b.keepsScrambleD ? 1 : 0) - (a.keepsScrambleD ? 1 : 0);
            }
        }
        if (a.inspComplexity !== b.inspComplexity) return a.inspComplexity - b.inspComplexity;
        return (FACE_ORDER[a.face] ?? 99) - (FACE_ORDER[b.face] ?? 99);
    });

    const seenExact = new Set();
    const seenPlan = new Set();
    const unique = [];

    for (const sol of rawCandidates) {
        const exactKey = `${sol.face}|${sol.inspection}|${sol.moves}`;
        if (seenExact.has(exactKey)) continue;
        seenExact.add(exactKey);

        // Collapse symmetric inspection duplicates that yield the exact same bar + finish plan on the same face
        const planKey = `${sol.face}|${sol.barMoves}|${sol.finishMoves}`;
        if (seenPlan.has(planKey)) continue;
        seenPlan.add(planKey);

        unique.push(sol);
        if (unique.length >= 24) break;
    }

    return unique;
}

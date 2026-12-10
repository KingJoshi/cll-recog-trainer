/**
 * 2x2 First Layer Solver for CLL Practice (Multi-Face / Color Neutral)
 *
 * Uses official WCA puzzle definitions and transformation engines from cubing.js
 * to ensure 100% mathematical fidelity for any valid scramble (including L2, B2, D2, etc.).
 *
 * Finds optimal solutions to solve any selected first layer face (White, Yellow, Green,
 * Blue, Red, Orange) on D (bottom) with matching bottom-side colors (CLL first layer),
 * and accurately identifies the resulting top-layer CLL case (e.g. S1..S6, T1..T6, Solved, PBL, etc.).
 */

import { Alg } from 'cubing/alg';
import { cllCases } from './data/cllData.js';
import { ORIENTATIONS_24, OPPOSITE_COLOR, getKpuzzle } from './cube/cubeUtils.js';

let solverContextPromise = null;

export const PIECE_COLORS = [
    ['white', 'red', 'green'],    // 0: UFR
    ['white', 'blue', 'red'],     // 1: UBR
    ['white', 'orange', 'blue'],  // 2: UBL
    ['white', 'green', 'orange'], // 3: UFL
    ['yellow', 'green', 'red'],   // 4: DFR
    ['yellow', 'orange', 'green'],// 5: DFL
    ['yellow', 'blue', 'orange'], // 6: DBL
    ['yellow', 'red', 'blue']     // 7: DBR
];

const CANONICAL_PIECE_MAP = new Map();
PIECE_COLORS.forEach((colors, id) => {
    CANONICAL_PIECE_MAP.set([...colors].sort().join(','), id);
});

const UNROTATE = {
    '1,2,3,0': '',
    '0,1,2,3': "y'",
    '3,0,1,2': 'y2',
    '2,3,0,1': 'y'
};

export const FACE_ORDER = { white: 0, yellow: 1, green: 2, blue: 3, red: 4, orange: 5 };

export const VALID_FMOVE_MODES = ['no-f', 'sledge-only', 'allow'];

/**
 * Normalize an F-move preference string (`'no-f' | 'sledge-only' | 'allow'`).
 */
export function normalizeFMoveMode(val, fallback = 'allow') {
    const clean = typeof val === 'string' ? val.trim().toLowerCase() : '';
    return VALID_FMOVE_MODES.includes(clean) ? clean : fallback;
}

export const COMMON_ALG_F_SEQUENCES = [
    // Sledge / Hedge and R2 variants (F2L, OLL, CLL)
    ["R'", 'F', 'R', "F'"],
    ['F', "R'", "F'", 'R'],
    ['R2', 'F', 'R', "F'"],
    ['F', "R'", "F'", 'R2'],
    ["R'", 'F', 'R2', "F'"],
    ['F', 'R2', "F'", 'R'],
    // F + Righty / Inv Righty + F' and OLL-37 wrap
    ['F', 'R', 'U', "R'", "U'", "F'"],
    ['F', 'U', 'R', "U'", "R'", "F'"],
    ['F', 'R', "U'", "R'", "U'", 'R', 'U', "R'", "F'"],
    // Jb / T / Y / CLL triggers & R2 F2 pairs (also covers R2 F2 R2 / F2 R2 F2)
    ['R', 'U', "R'", "F'"],
    ['F', 'R', "U'", "R'"],
    ["R'", 'F', 'R2'],
    ['R2', "F'", 'R'],
    ['R2', 'F2'],
    ['F2', 'R2']
];

/**
 * Count total F moves (`fMoveCount`) and awkward F moves outside common fingertrick-friendly
 * F2L / CLL / OLL / PLL algorithm sequences (`nonSledgeFCount`).
 */
export function countFMoveStats(moves) {
    const tokens = Array.isArray(moves)
        ? moves.filter(Boolean)
        : String(moves || '').trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return { fMoveCount: 0, nonSledgeFCount: 0 };

    const algCovered = new Uint8Array(tokens.length);
    for (const seq of COMMON_ALG_F_SEQUENCES) {
        const len = seq.length;
        if (tokens.length < len) continue;
        for (let i = 0; i <= tokens.length - len; i++) {
            let match = true;
            for (let j = 0; j < len; j++) {
                if (tokens[i + j] !== seq[j]) {
                    match = false;
                    break;
                }
            }
            if (match) {
                for (let j = 0; j < len; j++) {
                    algCovered[i + j] = 1;
                }
            }
        }
    }

    let fMoveCount = 0;
    let nonSledgeFCount = 0;
    for (let i = 0; i < tokens.length; i++) {
        if (tokens[i][0] === 'F') {
            fMoveCount++;
            if (!algCovered[i]) nonSledgeFCount++;
        }
    }
    return { fMoveCount, nonSledgeFCount };
}

export async function getSolverContext() {
    if (!solverContextPromise) {
        solverContextPromise = (async () => {
            const kp = await getKpuzzle('2x2x2');
            const def = kp.defaultPattern();
            const moveNames = ['R', 'R2', "R'", 'F', 'F2', "F'", 'U', 'U2', "U'"];
            const moveTrans = {};
            for (const m of moveNames) {
                moveTrans[m] = kp.algToTransformation(new Alg(m));
            }
            const yRots = {
                y: kp.algToTransformation(new Alg('y')),
                y2: kp.algToTransformation(new Alg('y2')),
                "y'": kp.algToTransformation(new Alg("y'"))
            };

            const baseSolved = def.applyAlg(new Alg('z2 y2'));
            const solvedTops = ['', 'U', 'U2', "U'"].map(u => (u ? baseSolved.applyAlg(new Alg(u)) : baseSolved));
            const cllLookup = new Map();
            const caseAlgs = [];

            for (const c of cllCases) {
                const solAlg = c.algs?.[0]?.alg || c.solutionAlg;
                if (!solAlg) continue;
                const shortGroup = c.group ? c.group.replace(/-Group$/, '') : c.id[0];
                for (const auf of ['', 'U', 'U2', "U'"]) {
                    const algStr = auf ? auf + ' ' + solAlg : solAlg;
                    const parsedAlg = new Alg(algStr);
                    const trans = kp.algToTransformation(parsedAlg);
                    caseAlgs.push({
                        id: c.id,
                        group: shortGroup,
                        trans
                    });
                    const invTrans = kp.algToTransformation(parsedAlg.invert());
                    for (const solvedPat of solvedTops) {
                        const prePat = solvedPat.applyTransformation(invTrans);
                        const cd = prePat.patternData['CORNERS'];
                        const key = `${cd.pieces[0]},${cd.pieces[1]},${cd.pieces[2]},${cd.pieces[3]}|${cd.orientation[0]},${cd.orientation[1]},${cd.orientation[2]},${cd.orientation[3]}`;
                        if (!cllLookup.has(key)) {
                            cllLookup.set(key, c.id);
                        }
                    }
                }
            }

            return { kp, def, moveNames, moveTrans, yRots, orientations: ORIENTATIONS_24, caseAlgs, cllLookup };
        })().catch(err => {
            solverContextPromise = null;
            throw err;
        });
    }
    return solverContextPromise;
}

export function pack2x2CornersKey(pat) {
    const d = pat.patternData['CORNERS'];
    const p = d.pieces;
    const o = d.orientation;
    const pPack = ((p[0] | (p[1] << 3) | (p[2] << 6) | (p[3] << 9) | (p[4] << 12) | (p[5] << 15) | (p[6] << 18) | (p[7] << 21)) >>> 0);
    const oPack = ((o[0] | (o[1] << 2) | (o[2] << 4) | (o[3] << 6) | (o[4] << 8) | (o[5] << 10) | (o[6] << 12) | (o[7] << 14)) >>> 0);
    return `${pPack}:${oPack}`;
}

// Solver context initializes lazily on first solver call.

export function getSolvedBottomLayer(pattern) {
    const d = pattern.patternData['CORNERS'];
    const p = d.pieces;
    const o = d.orientation;

    const s4_d = PIECE_COLORS[p[4]][(3 - o[4]) % 3];
    const s4_f = PIECE_COLORS[p[4]][(4 - o[4]) % 3];
    const s4_r = PIECE_COLORS[p[4]][(5 - o[4]) % 3];

    const s5_d = PIECE_COLORS[p[5]][(3 - o[5]) % 3];
    const s5_l = PIECE_COLORS[p[5]][(4 - o[5]) % 3];
    const s5_f = PIECE_COLORS[p[5]][(5 - o[5]) % 3];

    const s6_d = PIECE_COLORS[p[6]][(3 - o[6]) % 3];
    const s6_b = PIECE_COLORS[p[6]][(4 - o[6]) % 3];
    const s6_l = PIECE_COLORS[p[6]][(5 - o[6]) % 3];

    const s7_d = PIECE_COLORS[p[7]][(3 - o[7]) % 3];
    const s7_r = PIECE_COLORS[p[7]][(4 - o[7]) % 3];
    const s7_b = PIECE_COLORS[p[7]][(5 - o[7]) % 3];

    // All 4 D-stickers must match
    if (s4_d !== s5_d || s4_d !== s6_d || s4_d !== s7_d) return null;

    // Side colors must match around the bottom layer
    if (s4_f !== s5_f || s4_r !== s7_r || s6_b !== s7_b || s5_l !== s6_l) return null;

    return {
        bottom: s4_d,
        top: OPPOSITE_COLOR[s4_d],
        front: s4_f,
        right: s4_r,
        back: s6_b,
        left: s5_l
    };
}

export function identifyCaseUniversal(pattern, ctx, layer) {
    if (!layer) return 'Unknown';

    // If bottom is already white, check canonical match directly
    if (layer.bottom === 'white') {
        const data = pattern.patternData['CORNERS'];
        const bottomKey = data.pieces.slice(4).join(',');
        const fixY = UNROTATE[bottomKey];
        const aligned = fixY ? pattern.applyTransformation(ctx.yRots[fixY]) : pattern;

        const topOri = aligned.patternData['CORNERS'].orientation;
        const topPieces = aligned.patternData['CORNERS'].pieces;
        if (topOri[0] === 0 && topOri[1] === 0 && topOri[2] === 0 && topOri[3] === 0) {
            const topP = `${topPieces[0]},${topPieces[1]},${topPieces[2]},${topPieces[3]}`;
            if (topP === '7,4,5,6' || topP === '4,5,6,7' || topP === '5,6,7,4' || topP === '6,7,4,5') {
                return 'Solved';
            }
            return 'PBL';
        }

        const fastKey = `${topPieces[0]},${topPieces[1]},${topPieces[2]},${topPieces[3]}|${topOri[0]},${topOri[1]},${topOri[2]},${topOri[3]}`;
        const fastMatch = ctx.cllLookup?.get(fastKey);
        if (fastMatch) return fastMatch;

        for (const item of ctx.caseAlgs) {
            const testP = aligned.applyTransformation(item.trans);
            const td = testP.patternData['CORNERS'];
            if (td.orientation.every(x => x === 0)) {
                const topP = td.pieces.slice(0, 4).join(',');
                if (topP === '7,4,5,6' || topP === '4,5,6,7' || topP === '5,6,7,4' || topP === '6,7,4,5') {
                    return item.id;
                }
            }
        }
        return 'Unknown';
    }

    // Map non-white bottom layer (matching canonPieces[4..7] = [1, 2, 3, 0] -> z2 y2 frame)
    // to canonical White bottom, Yellow top, Blue front, Red right, Green back, Orange left.
    const colorMap = {
        [layer.bottom]: 'white',
        [layer.top]: 'yellow',
        [layer.front]: 'blue',
        [layer.right]: 'red',
        [layer.back]: 'green',
        [layer.left]: 'orange'
    };

    const d = pattern.patternData['CORNERS'];
    const canonPieces = new Array(8);
    const canonOri = new Array(8);

    canonPieces[4] = 1; canonPieces[5] = 2; canonPieces[6] = 3; canonPieces[7] = 0;
    canonOri[4] = 0; canonOri[5] = 0; canonOri[6] = 0; canonOri[7] = 0;

    for (let slot = 0; slot < 4; slot++) {
        const pId = d.pieces[slot];
        const pOri = d.orientation[slot];
        const originalColors = PIECE_COLORS[pId];

        const sU = colorMap[originalColors[(3 - pOri) % 3]];
        const sSide1 = colorMap[originalColors[(4 - pOri) % 3]];
        const sSide2 = colorMap[originalColors[(5 - pOri) % 3]];

        const cId = CANONICAL_PIECE_MAP.get([sU, sSide1, sSide2].sort().join(','));
        canonPieces[slot] = cId;

        if (sU === 'yellow') {
            canonOri[slot] = 0;
        } else if (sSide1 === 'yellow') {
            canonOri[slot] = 1;
        } else {
            canonOri[slot] = 2;
        }
    }

    if (canonOri[0] === 0 && canonOri[1] === 0 && canonOri[2] === 0 && canonOri[3] === 0) {
        const topP = `${canonPieces[0]},${canonPieces[1]},${canonPieces[2]},${canonPieces[3]}`;
        if (topP === '7,4,5,6' || topP === '4,5,6,7' || topP === '5,6,7,4' || topP === '6,7,4,5') {
            return 'Solved';
        }
        return 'PBL';
    }

    const canonKey = `${canonPieces[0]},${canonPieces[1]},${canonPieces[2]},${canonPieces[3]}|${canonOri[0]},${canonOri[1]},${canonOri[2]},${canonOri[3]}`;
    const canonMatch = ctx.cllLookup?.get(canonKey);
    if (canonMatch) return canonMatch;

    for (const item of ctx.caseAlgs) {
        const perm = item.trans.transformationData['CORNERS'].permutation;
        const oDelta = item.trans.transformationData['CORNERS'].orientationDelta;
        let allZero = true;
        for (let j = 0; j < 4; j++) {
            const no = (canonOri[perm[j]] + oDelta[j]) % 3;
            if (no !== 0) {
                allZero = false;
                break;
            }
        }
        if (allZero) {
            const p0 = canonPieces[perm[0]];
            const p1 = canonPieces[perm[1]];
            const p2 = canonPieces[perm[2]];
            const p3 = canonPieces[perm[3]];
            const topP = p0 + ',' + p1 + ',' + p2 + ',' + p3;
            if (topP === '7,4,5,6' || topP === '4,5,6,7' || topP === '5,6,7,4' || topP === '6,7,4,5') {
                return item.id;
            }
        }
    }

    return 'Unknown';
}

export function countFaceOnD(pattern, color) {
    const d = pattern.patternData['CORNERS'];
    let count = 0;
    for (let s = 4; s <= 7; s++) {
        const pieceColor = PIECE_COLORS[d.pieces[s]][(3 - d.orientation[s]) % 3];
        if (pieceColor === color) count++;
    }
    return count;
}

/**
 * Classifies the bottom-layer permutation once all 4 D-face stickers match `face`:
 * returns 'Layer Solved', 'Adj Bar', or 'Opp (No Bar)'.
 */
function classifyBottomFacePerm(pattern, face) {
    const d = pattern.patternData['CORNERS'];
    const opposite = OPPOSITE_COLOR[face];
    // For each D slot (4:DFR, 5:DFL, 6:DBL, 7:DBR), get the two side colors
    // Using D sticker at (3 - ori) % 3, the next two stickers are clockwise/CCW around the corner
    const sideColors = {};
    for (let s = 4; s <= 7; s++) {
        const colors = PIECE_COLORS[d.pieces[s]];
        const o = d.orientation[s];
        // Pick the two non-D colors in order around the slot
        sideColors[s] = [colors[(4 - o) % 3], colors[(5 - o) % 3]];
    }
    // Check if any two adjacent slots share a matching side color on the same face
    // Slot 4 (DFR): +F, +R; Slot 5 (DFL): +L, +F; Slot 6 (DBL): +B, +L; Slot 7 (DBR): +R, +B
    // Actually in PIECE_COLORS:
    //   0:UFR [U,R,F], 1:UBR [U,B,R], 2:UBL [U,O,B], 3:UFL [U,G,O] -> [D, sideCW, sideCCW]
    //   4:DFR [Y,G,R] -> [D, F, R] (4-o = F, 5-o = R)
    //   5:DFL [Y,O,G] -> [D, L, F] (4-o = L, 5-o = F)
    //   6:DBL [Y,B,O] -> [D, B, L] (4-o = B, 5-o = L)
    //   7:DBR [Y,R,B] -> [D, R, B] (4-o = R, 5-o = B)
    const fMatch = sideColors[4][0] === sideColors[5][1];
    const lMatch = sideColors[5][0] === sideColors[6][1];
    const bMatch = sideColors[6][0] === sideColors[7][1];
    const rMatch = sideColors[7][0] === sideColors[4][1];
    const matches = [fMatch, lMatch, bMatch, rMatch].filter(Boolean).length;
    if (matches === 4) return 'Layer Solved';
    if (matches >= 1) return 'Adj Bar';
    // Sanity check: opposite colors on adjacent corners means Opp
    void opposite;
    return 'Opp (No Bar)';
}

export function getInspComplexity(insp) {
    if (!insp || insp === 'none') return 0;
    const parts = insp.trim().split(/\s+/);
    // Pure y rotation (yaw around vertical axis: bottom stays on bottom)
    if (parts.length === 1 && parts[0].startsWith('y')) return 1;
    // Pure x roll or z2 (pitch roll forward/back, or 180 flip)
    if (parts.length === 1 && (parts[0].startsWith('x') || parts[0] === 'z2')) return 2;
    // Single z tilt
    if (parts.length === 1) return 3;
    // Standard compound x + y roll
    if (!insp.includes('z')) return 4;
    // Awkward compound z rotation (e.g. z' y, z' y2)
    return 5;
}

/**
 * Searches for 1st Face (Ortega) solutions on specified face(s).
 */
export async function findFaceSolutions(scramble, targetFaces = ['white'], maxDepth = 4) {
    return search2x2BottomSolutions(scramble, targetFaces, maxDepth, 'face');
}

/**
 * Searches for first layer solutions on specified face(s).
 * @param {string} scramble - The 2x2 scramble string
 * @param {Array<string>} targetFaces - Array of faces to solve (e.g. ['white'], ['white', 'yellow'], etc.)
 * @param {number} maxDepth - Max search depth (default 5, auto falls back to 6 if needed)
 * @param {{ fMoveMode?: 'no-f' | 'sledge-only' | 'allow' }} [options]
 * @returns {Promise<Array<{face: string, inspection: string, moves: string, moveCount: number, caseId: string, fixedCount: number, orientedDCount: number, fMoveCount: number, nonSledgeFCount: number}>>}
 */
export async function findLayerSolutions(scramble, targetFaces = ['white'], maxDepth = 5, options = {}) {
    return search2x2BottomSolutions(scramble, targetFaces, maxDepth, 'layer', options);
}

const RU_MOVES = ['R', 'R2', "R'", 'U', 'U2', "U'"];

async function search2x2BottomSolutions(scramble, targetFaces = ['white'], maxDepth = 5, goalMode = 'layer', options = {}) {
    if (!scramble || !scramble.trim()) return [];

    const fMoveMode = normalizeFMoveMode(options?.fMoveMode, 'allow');
    const allowedFaces = new Set((targetFaces && targetFaces.length > 0 ? targetFaces : ['white']).map(f => f.toLowerCase()));

    const ctx = await getSolverContext();
    let scrambled;
    try {
        scrambled = ctx.def.applyAlg(new Alg(scramble.trim()));
    } catch {
        return [];
    }

    // Pre-calculate target colors on D in the original scramble
    const scrambleCounts = {};
    for (const f of allowedFaces) {
        scrambleCounts[f] = countFaceOnD(scrambled, f);
    }

    const computeErgonomicCost = (count, fStats) => {
        if (fMoveMode === 'no-f') return count + fStats.fMoveCount * 2.5;
        if (fMoveMode === 'sledge-only') return count + fStats.nonSledgeFCount * 1.5;
        return count;
    };

    const rawSolutions = [];

    const effectiveMaxDepth = fMoveMode !== 'allow' ? Math.max(maxDepth, 5) : maxDepth;
    const depths = effectiveMaxDepth < 6 ? [effectiveMaxDepth, 6] : [effectiveMaxDepth];
    for (const curMax of depths) {
        for (const insp of ctx.orientations) {
            const orientedPattern = insp ? scrambled.applyAlg(new Alg(insp)) : scrambled;

            const d = orientedPattern.patternData['CORNERS'];
            const dblColor = PIECE_COLORS[d.pieces[6]][(3 - d.orientation[6]) % 3];

            // Moves R, U, F can NEVER touch DBL (slot 6). If DBL does not match an allowed target face,
            // it is mathematically impossible to solve any allowed layer with R, U, F moves.
            if (!allowedFaces.has(dblColor)) {
                continue;
            }

            const face = dblColor;
            const orientedDCount = countFaceOnD(orientedPattern, face);
            const scrambleDCount = scrambleCounts[face] || 0;
            const keepsScrambleD = (!insp || insp === 'none' || insp === 'y' || insp === 'y2' || insp === "y'");
            const inspComplexity = getInspComplexity(insp);

            const dflIsTarget = PIECE_COLORS[d.pieces[5]][(3 - d.orientation[5]) % 3] === face;
            const dbrIsTarget = PIECE_COLORS[d.pieces[7]][(3 - d.orientation[7]) % 3] === face;
            const dfrIsTarget = PIECE_COLORS[d.pieces[4]][(3 - d.orientation[4]) % 3] === face;

            const calcFixedCount = (moves) => {
                let fixed = 1; // DBL is always fixed throughout any R, U, F sequence
                const hasF = moves.some(m => m[0] === 'F');
                const hasR = moves.some(m => m[0] === 'R');
                if (dflIsTarget && !hasF) fixed++;
                if (dbrIsTarget && !hasR) fixed++;
                if (dfrIsTarget && !hasF && !hasR) fixed++;
                return fixed;
            };

            const checkSolvedGoal = (pat) => {
                if (goalMode === 'face') {
                    if (countFaceOnD(pat, face) === 4) {
                        return { bottom: face, caseId: classifyBottomFacePerm(pat) };
                    }
                    return null;
                }
                const layer = getSolvedBottomLayer(pat);
                if (layer && allowedFaces.has(layer.bottom)) {
                    return { bottom: layer.bottom, caseId: identifyCaseUniversal(pat, ctx, layer) };
                }
                return null;
            };

            const pushRawCandidate = (movesArr, goal) => {
                const fStats = countFMoveStats(movesArr);
                rawSolutions.push({
                    face: goal.bottom,
                    insp,
                    moves: movesArr,
                    count: movesArr.length,
                    fMoveCount: fStats.fMoveCount,
                    nonSledgeFCount: fStats.nonSledgeFCount,
                    ergonomicCost: computeErgonomicCost(movesArr.length, fStats),
                    caseId: goal.caseId,
                    fixedCount: calcFixedCount(movesArr),
                    orientedDCount,
                    scrambleDCount,
                    keepsScrambleD,
                    inspComplexity
                });
            };

            const initGoal = checkSolvedGoal(orientedPattern);
            if (initGoal) {
                pushRawCandidate([], initGoal);
            }

            const visitedDepth = new Map();
            const initKey = fMoveMode !== 'allow' ? `${pack2x2CornersKey(orientedPattern)}|0` : pack2x2CornersKey(orientedPattern);
            visitedDepth.set(initKey, 0);
            let queue = [{ pattern: orientedPattern, moves: [], hasF: false }];
            for (let depth = 1; depth <= curMax; depth++) {
                const nextQueue = [];
                for (const item of queue) {
                    const lastFace = item.moves.length > 0 ? item.moves[item.moves.length - 1][0] : '';
                    for (const m of ctx.moveNames) {
                        if (m[0] === lastFace) continue;
                        const nextHasF = item.hasF || m[0] === 'F';
                        const nextPattern = item.pattern.applyTransformation(ctx.moveTrans[m]);
                        const rawKey = pack2x2CornersKey(nextPattern);
                        const stateKey = fMoveMode !== 'allow' ? `${rawKey}|${nextHasF ? 1 : 0}` : rawKey;
                        const seenDepth = visitedDepth.get(stateKey);
                        if (seenDepth !== undefined && seenDepth < depth) continue;
                        if (seenDepth === undefined) visitedDepth.set(stateKey, depth);

                        const nextMoves = [...item.moves, m];
                        const goal = checkSolvedGoal(nextPattern);
                        if (goal) {
                            while (nextMoves.length > 0 && nextMoves[nextMoves.length - 1][0] === 'U') {
                                nextMoves.pop();
                            }
                            pushRawCandidate(nextMoves, goal);
                        } else if (depth < curMax) {
                            nextQueue.push({ pattern: nextPattern, moves: nextMoves, hasF: nextHasF });
                        }
                    }
                }
                queue = nextQueue;
            }

            // In No-F mode, when DFL + DBL already form a Left Bar, search pure <R, U> up to depth 7
            // so a 6–7 move F-free <R, U> solution is discovered even when shorter F-move solutions exist.
            if (fMoveMode === 'no-f' && !initGoal) {
                const s5l = PIECE_COLORS[d.pieces[5]][(4 - d.orientation[5]) % 3];
                const s6l = PIECE_COLORS[d.pieces[6]][(5 - d.orientation[6]) % 3];
                if (dflIsTarget && s5l === s6l) {
                    const ruMax = Math.max(curMax, 7);
                    const ruVisited = new Map();
                    ruVisited.set(pack2x2CornersKey(orientedPattern), 0);
                    let ruQueue = [{ pattern: orientedPattern, moves: [] }];
                    for (let depth = 1; depth <= ruMax; depth++) {
                        const nextRuQueue = [];
                        for (const item of ruQueue) {
                            const lastFace = item.moves.length > 0 ? item.moves[item.moves.length - 1][0] : '';
                            for (const m of RU_MOVES) {
                                if (m[0] === lastFace) continue;
                                const nextPattern = item.pattern.applyTransformation(ctx.moveTrans[m]);
                                const stateKey = pack2x2CornersKey(nextPattern);
                                const seenDepth = ruVisited.get(stateKey);
                                if (seenDepth !== undefined && seenDepth < depth) continue;
                                if (seenDepth === undefined) ruVisited.set(stateKey, depth);

                                const nextMoves = [...item.moves, m];
                                const goal = checkSolvedGoal(nextPattern);
                                if (goal) {
                                    while (nextMoves.length > 0 && nextMoves[nextMoves.length - 1][0] === 'U') {
                                        nextMoves.pop();
                                    }
                                    pushRawCandidate(nextMoves, goal);
                                } else if (depth < ruMax) {
                                    nextRuQueue.push({ pattern: nextPattern, moves: nextMoves });
                                }
                            }
                        }
                        ruQueue = nextRuQueue;
                    }
                }
            }
        }

        if (rawSolutions.length > 0) break;
    }

    // Sort priority:
    // 1. Ergonomic cost ascending (incorporates F-move avoidance when enabled)
    // 2. Move count ascending (shortest solutions first)
    // 3. If scramble already had target color on D, strongly prefer keeping the scramble's bottom face!
    // 4. Simpler inspection rotation ascending (none < y < x < z < compound)
    // 5. Fixed target pieces in bottom layer throughout solution descending (more fixed pieces is better)
    // 6. Initial target pieces on bottom after inspection descending (more on bottom is better: 3 > 2 > 1)
    // 7. Preferred face order (white first, etc.)
    rawSolutions.sort((a, b) => {
        if (Math.abs(a.ergonomicCost - b.ergonomicCost) > 1e-6) return a.ergonomicCost - b.ergonomicCost;
        if (a.count !== b.count) return a.count - b.count;
        if (a.scrambleDCount > 0 || b.scrambleDCount > 0) {
            if (a.keepsScrambleD !== b.keepsScrambleD) {
                return (b.keepsScrambleD ? 1 : 0) - (a.keepsScrambleD ? 1 : 0);
            }
        }
        if (a.inspComplexity !== b.inspComplexity) return a.inspComplexity - b.inspComplexity;
        if (a.fixedCount !== b.fixedCount) return b.fixedCount - a.fixedCount;
        if (a.orientedDCount !== b.orientedDCount) return b.orientedDCount - a.orientedDCount;
        return (FACE_ORDER[a.face] ?? 99) - (FACE_ORDER[b.face] ?? 99);
    });

    // Deduplicate
    const seen = new Set();
    const unique = [];

    for (const sol of rawSolutions) {
        const moveStr = sol.moves.join(' ');
        const key = `${sol.face}|${sol.insp || 'none'}|${moveStr}`;
        if (!seen.has(key)) {
            seen.add(key);
            unique.push({
                face: sol.face,
                inspection: sol.insp || 'none',
                moves: moveStr,
                moveCount: sol.count,
                fMoveCount: sol.fMoveCount,
                nonSledgeFCount: sol.nonSledgeFCount,
                caseId: sol.caseId,
                fixedCount: sol.fixedCount,
                orientedDCount: sol.orientedDCount,
                scrambleDCount: sol.scrambleDCount,
                keepsScrambleD: sol.keepsScrambleD,
                inspComplexity: sol.inspComplexity
            });
        }
    }

    return unique;
}

/**
 * Backward compatibility alias for white-only solver
 */
export async function findWhiteLayerSolutions(scramble, maxDepth = 5) {
    return findLayerSolutions(scramble, ['white'], maxDepth);
}

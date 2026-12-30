// Solves an FTO scramble step by step with the Cuboss method, for the walkthrough in Learn.
//
//   1. three white edges      2. three white corners       3. six middle edges
//   4. top corners (sledge)   5. top edges (one 3-cycle)   6. triangles
//
// "beginner" uses only the algorithms of the first video; "faster" adds the clockwise edge cycle and the
// six triangle cycles of the second one.

import {
  FTO_COLOR_NAMES,
  FTO_FACES,
  FTO_ORIENTATIONS,
  FTO_STICKERS,
  applyFtoAlg,
  cleanFtoAlg,
  countFtoMoves,
  ftoAlgToCubing,
  ftoFaceColors,
  invertFtoAlg,
  isFtoSolved
} from "./ftoEngine.js";
import { resolveFtoAlg } from "./ftoHolds.js";
import { FTO_YELLOW_TOP } from "../data/ftoData.js";

const FACE_TURNS = FTO_FACES.flatMap(face => [face, `${face}'`]);
const then = (state, perm) => perm.map(i => state[i]);
const inverse = perm => {
  const out = [];
  perm.forEach((from, to) => { out[from] = to; });
  return out;
};
const joinAlg = (...parts) => parts.filter(Boolean).join(" ");

const HOME = applyFtoAlg(FTO_YELLOW_TOP);
const HOME_COLORS = ftoFaceColors(HOME);
const FACE_SIZE = 9;
const faceOf = position => FTO_STICKERS[position].face;

// Positions of each piece: the stickers of an edge or corner lie on the same line from the centre.
function pieces(kind, size) {
  const byPlace = new Map();
  for (const s of FTO_STICKERS.filter(sticker => sticker.kind === kind)) {
    const strongest = s.pos.map(v => (Math.abs(v) >= (kind === "corner" ? 5 : 3) ? Math.sign(v) : 0));
    const key = String(strongest);
    if (!byPlace.has(key)) byPlace.set(key, []);
    byPlace.get(key).push(s.index);
  }
  const list = [...byPlace.values()];
  if (list.some(p => p.length !== size)) throw new Error("FTO piece table is wrong");
  return list;
}
const CORNERS = pieces("corner", 4);
const EDGES = pieces("edge", 2);
const touches = (piece, face) => piece.some(position => faceOf(position) === face);

const WHITE_EDGES = EDGES.filter(p => touches(p, "D"));
const TOP_EDGES = EDGES.filter(p => touches(p, "U"));
const MIDDLE_EDGES = EDGES.filter(p => !touches(p, "U") && !touches(p, "D"));
const WHITE_CORNERS = CORNERS.filter(p => touches(p, "D"));
const TOP_CORNERS = CORNERS.filter(p => touches(p, "U"));

const inPlace = (state, piece) => piece.every(position => state[position] === HOME[position]);
const allInPlace = (state, list) => list.every(piece => inPlace(state, piece));

// ---------------------------------------------------------------------------
// Building blocks: algorithms executed in one of the 24 orientations
// ---------------------------------------------------------------------------

const ORIENTATION_PERMS = new Map(FTO_ORIENTATIONS.map(rotation => [rotation, applyFtoAlg(rotation)]));
const ROTATION_BY_PERM = new Map([...ORIENTATION_PERMS].map(([rotation, perm]) => [String(perm), rotation]));
const AROUND_TOP = ["", "Uo", "Uo'"];

function block(text, rotation, hold = "corner") {
  const resolved = resolveFtoAlg(text, { hold });
  const turn = ORIENTATION_PERMS.get(rotation);
  return { text, rotation, resolved, perm: then(then(turn, applyFtoAlg(resolved.alg)), inverse(turn)) };
}

const RIGHT_INSERT = "{U,L} R U R' U' y L' U' L U";
const LEFT_INSERT = "{U,R} L' U' L U y' R U R' U'";
const SLEDGE = "R' L R L'";
const EDGES_CCW = "(R U' R' U') (R U' R' U')";
const EDGES_CW = "(R U R' U) (R U R' U)";
const TRIANGLE_SWAP = "R U' Rs' U R' U' Rs U";
const TRIANGLE_CYCLES = [
  "R U' Rs U R' U' Rs' U",
  "U' Rs U R U' Rs' U R'",
  "L' U Ls' U' L U Ls U'",
  "U Ls' U' L' U Ls U' L"
];

const topTurns = ["", "U", "U'"];
const lazy = make => {
  let value;
  return () => (value ??= make());
};

const insertBlocks = lazy(() => AROUND_TOP.flatMap(rotation => topTurns.flatMap(turn => [
  { side: "right", ...block(joinAlg(turn && `(${turn})`, RIGHT_INSERT), rotation) },
  { side: "left", ...block(joinAlg(turn && `(${turn})`, LEFT_INSERT), rotation) }
])));

const moved = perm => perm.flatMap((from, to) => (from === to ? [] : [to]));

/**
 * The shortest way to do every 3-cycle of triangles: hold, setup turns, algorithm, setup turns undone.
 * `join` lets the setup turns run into the algorithm. Without it they stay apart and easy to follow.
 */
function triangleTable(algs, { maxSetup, join }) {
  const setups = [""];
  for (const a of FACE_TURNS) setups.push(a);
  if (maxSetup > 1) for (const a of FACE_TURNS) for (const b of FACE_TURNS) if (a.replace("'", "") !== b.replace("'", "")) setups.push(`${a} ${b}`);
  const best = new Map();
  for (const alg of algs) {
    for (const setup of setups) {
      const joined = cleanFtoAlg(joinAlg(setup, alg, invertFtoAlg(setup)));
      const cancels = countFtoMoves(joined) < countFtoMoves(alg) + 2 * countFtoMoves(setup);
      if (cancels && !join) continue;
      const text = cancels || !setup ? joined : `(${setup}) ${alg} (${invertFtoAlg(setup)})`;
      const resolved = resolveFtoAlg(text, { hold: "edge" });
      const base = applyFtoAlg(resolved.alg);
      const cost = countFtoMoves(text);
      for (const [rotation, turn] of ORIENTATION_PERMS) {
        const perm = then(then(turn, base), inverse(turn));
        const places = moved(perm);
        const key = places.map(p => `${p}<${perm[p]}`).join();
        const known = best.get(key);
        if (!known || cost < known[0].cost) best.set(key, [{ text, rotation, resolved, perm, places, setup, cancels, alg, cost }]);
        else if (cost === known[0].cost) known.push({ text, rotation, resolved, perm, places, setup, cancels, alg, cost });
      }
    }
  }
  return [...best.values()].flat();
}
const beginnerTriangles = lazy(() => triangleTable([TRIANGLE_SWAP], { maxSetup: 2, join: false }));
const fasterTriangles = lazy(() => triangleTable([TRIANGLE_SWAP, ...TRIANGLE_CYCLES], { maxSetup: 1, join: true }));

// ---------------------------------------------------------------------------
// Searches
// ---------------------------------------------------------------------------

/** Shortest turns from `turns` that reach `done`, trying shorter sequences first. */
function search(state, turns, done, maxDepth) {
  const visit = (current, depth, path, lastFace) => {
    if (depth === 0) return done(current) ? path : null;
    for (const [name, perm] of turns) {
      const face = name.replace("'", "");
      if (face === lastFace) continue;
      const found = visit(then(current, perm), depth - 1, [...path, name], face);
      if (found) return found;
    }
    return null;
  };
  for (let depth = 0; depth <= maxDepth; depth++) {
    const found = visit(state, depth, [], "");
    if (found) return found;
  }
  return null;
}

/** Shortest turns that bring the three white edges home; only those three are followed. */
function solveWhiteEdges(state) {
  // White is still on top here, so the goal is the solved state itself.
  const targets = EDGES.filter(p => touches(p, "U")).map(p => p[0]);
  const turns = FACE_TURNS.map(name => [name, inverse(applyFtoAlg(name))]);
  const start = targets.map(target => state.indexOf(target));
  const seen = new Map([[String(start), []]]);
  const queue = [start];
  for (const places of queue) {
    const path = seen.get(String(places));
    if (places.every((place, i) => place === targets[i])) return path;
    for (const [name, moveTo] of turns) {
      const next = places.map(place => moveTo[place]);
      if (seen.has(String(next))) continue;
      seen.set(String(next), [...path, name]);
      queue.push(next);
    }
  }
  return [];
}

// ---------------------------------------------------------------------------
// The walkthrough
// ---------------------------------------------------------------------------

const STAGES = {
  edges1: "First layer: white edges",
  corners1: "First layer: white corners",
  middle: "Middle edges",
  corners2: "Top corners",
  edges2: "Top edges",
  triangles: "Triangles"
};

const colorAt = (state, position) => FTO_COLOR_NAMES[ftoFaceColors(state)[position]];
const cap = text => text.charAt(0).toUpperCase() + text.slice(1);
const colorsOf = piece => piece.map(position => FTO_COLOR_NAMES[HOME_COLORS[position]]);

/**
 * Returns { steps, totalMoves }. Each step has the moves up to it (`setupBefore`), its own `moves` for the 3D
 * player, the text to read and the hold in which it is shown.
 */
export function solveFtoCuboss(scramble, { style = "beginner" } = {}) {
  const faster = style === "faster";
  const start = applyFtoAlg(scramble);
  const steps = [];
  let done = ftoAlgToCubing(cleanFtoAlg(scramble));
  let orientation = ORIENTATION_PERMS.get("");

  function addStep(stage, title, chosen, description) {
    const wanted = ORIENTATION_PERMS.get(chosen.rotation);
    const turn = ftoAlgToCubing(ROTATION_BY_PERM.get(String(then(inverse(orientation), wanted))));
    orientation = wanted;
    const { resolved } = chosen;
    const setupBefore = joinAlg(done, stage === "edges1" ? "" : turn);
    done = joinAlg(setupBefore, resolved.alg);
    steps.push({
      id: `fto-cuboss-${steps.length + 1}`,
      stage,
      stageLabel: STAGES[stage],
      title,
      description,
      setupBefore,
      moves: resolved.alg,
      displayMoves: resolved.display,
      labels: resolved.steps.map(step => step.label),
      moveCount: countFtoMoves(resolved.alg),
      view: { hold: resolved.hold, cameraLongitude: resolved.longitude }
    });
  }

  // 1. White edges, with white on top.
  const edgeMoves = solveWhiteEdges(start).join(" ");
  addStep("edges1", "Place the three white edges", block(edgeMoves, ""),
    "Hold white on top and green in front. Put the three white edges around the white face in the right order: red, purple, blue clockwise. The triangles do not matter until the last step.");
  let state = then(start, applyFtoAlg(edgeMoves));

  // From here on yellow is on top.
  state = then(state, HOME);
  done = joinAlg(done, FTO_YELLOW_TOP);

  // 2. White corners. In each hold the slot is at the lower right (DR), below the R face.
  const cornerTurns = ["U", "U'", "R", "R'", "L", "L'", "B", "B'"];
  let missing = WHITE_CORNERS.filter(corner => !inPlace(state, corner));
  let first = true;
  while (missing.length) {
    const solved = WHITE_CORNERS.filter(corner => !missing.includes(corner));
    const options = missing.map(corner => {
      const rotation = AROUND_TOP.find(r => {
        const turn = ORIENTATION_PERMS.get(r);
        return corner.some(position => faceOf(turn.indexOf(position)) === "R");
      });
      const turns = cornerTurns.map(name => [name, block(name, rotation).perm]);
      const path = search(state, turns, s => allInPlace(s, WHITE_EDGES) && allInPlace(s, [...solved, corner]), 5);
      return path && { corner, rotation, path };
    }).filter(Boolean).sort((a, b) => a.path.length - b.path.length);
    if (!options.length) throw new Error("No way found to place a white corner");
    const { corner, rotation, path } = options[0];
    const chosen = block(path.join(" "), rotation);
    addStep("corners1", `White corner: ${colorsOf(corner).filter(c => c !== "white").join(", ")}`, chosen,
      `${first ? "Turn the puzzle over: white is now at the bottom and yellow on top. " : ""}The corner belongs at the lower right. Turn the top until its path down is straight, then one turn puts it in. If white would point to the side, choose the other side to come from.`);
    state = then(state, chosen.perm);
    missing = WHITE_CORNERS.filter(c => !inPlace(state, c));
    first = false;
  }

  // 3. Middle edges, one at a time.
  const firstLayer = [...WHITE_EDGES, ...WHITE_CORNERS];
  const countMiddle = s => MIDDLE_EDGES.filter(edge => inPlace(s, edge)).length;
  for (let guard = 0; countMiddle(state) < 6 && guard < 12; guard++) {
    const before = countMiddle(state);
    const direct = insertBlocks()
      .map(chosen => ({ chosen, next: then(state, chosen.perm) }))
      .filter(({ next }) => countMiddle(next) > before)
      .sort((a, b) => a.chosen.text.length - b.chosen.text.length)[0];
    if (direct) {
      const placed = MIDDLE_EDGES.find(edge => inPlace(direct.next, edge) && !inPlace(state, edge));
      addStep("middle", `Middle edge: ${colorsOf(placed).join(" and ")}`, direct.chosen,
        `This edge has no yellow, so it belongs in the middle. Match its front colour with the face below, turn the top so that the edge points away from its place, then do the ${direct.chosen.side} trigger first and the other trigger after a small turn of the puzzle.`);
      state = direct.next;
      continue;
    }
    // Every free edge has yellow: any insertion pushes a wrong edge out. Take one that can go home at once.
    const freeing = insertBlocks()
      .map(chosen => ({ chosen, next: then(state, chosen.perm) }))
      .filter(({ next }) => countMiddle(next) === before && insertBlocks().some(b => countMiddle(then(next, b.perm)) > before))
      .sort((a, b) => a.chosen.text.length - b.chosen.text.length)[0];
    if (!freeing) throw new Error("No way found to free a middle edge");
    addStep("middle", "Free a middle edge", freeing.chosen,
      "All edges on top have yellow, but a middle edge is in the wrong place. Insert any top edge there to push the middle edge out.");
    state = freeing.next;
  }

  // 4. Top corners: no sledge or one or two, then turn the top.
  const lower = [...firstLayer, ...MIDDLE_EDGES];
  const cornersFit = s => topTurns.find(turn => allInPlace(then(s, applyFtoAlg(turn)), TOP_CORNERS));
  let sledges = 0;
  while (cornersFit(state) === undefined) {
    if (++sledges > 2) throw new Error("The top corners do not fit");
    const tries = AROUND_TOP.map(rotation => {
      const chosen = block(SLEDGE, rotation);
      return { chosen, next: then(state, chosen.perm) };
    });
    const hit = tries.find(({ next }) => cornersFit(next) !== undefined) || tries[0];
    addStep("corners2", "Flip two top corners", hit.chosen,
      "Two top corners have yellow on the side. Hold them on the right with a corner in front, and do the sledge.");
    state = hit.next;
  }
  const align = cornersFit(state);
  if (align) {
    addStep("corners2", "Turn the top into place", block(align, ""), "All top corners now fit: turn the top until their colours match the faces.");
    state = then(state, applyFtoAlg(align));
  }

  // 5. Top edges.
  if (!allInPlace(state, TOP_EDGES)) {
    const ccw = block(EDGES_CCW, "", "edge");
    const once = then(state, ccw.perm);
    if (allInPlace(once, TOP_EDGES)) {
      addStep("edges2", "Cycle the top edges anticlockwise", ccw, "The three top edges must move anticlockwise. The algorithm works from every side.");
      state = once;
    } else if (faster) {
      const cw = block(EDGES_CW, "", "edge");
      addStep("edges2", "Cycle the top edges clockwise", cw, "The three top edges must move clockwise. This is the reverse of the first edge algorithm.");
      state = then(state, cw.perm);
    } else {
      addStep("edges2", "Cycle the top edges", ccw, "The three top edges must move clockwise. With one algorithm: do the anticlockwise cycle twice.");
      addStep("edges2", "The same algorithm again", ccw, "The second time brings all top edges home.");
      state = then(once, ccw.perm);
    }
  }
  if (!allInPlace(state, [...lower, ...TOP_CORNERS, ...TOP_EDGES])) throw new Error("The edges do not fit");

  // 6. Triangles.
  const table = faster ? fasterTriangles() : beginnerTriangles();
  const wrong = s => ftoFaceColors(s).reduce((n, color, i) => n + (color === HOME_COLORS[i] ? 0 : 1), 0);
  for (let guard = 0; wrong(state) > 0 && guard < 24; guard++) {
    const colors = ftoFaceColors(state);
    const bottomNow = faceUnder(orientation, "D");
    let bestScore = -Infinity;
    let chosen = null;
    for (const entry of table) {
      let gain = 0;
      for (const place of entry.places) {
        gain += (colors[entry.perm[place]] === HOME_COLORS[place] ? 1 : 0) - (colors[place] === HOME_COLORS[place] ? 1 : 0);
      }
      if (gain <= 0) continue;
      const turn = ORIENTATION_PERMS.get(entry.rotation);
      const regrip = turn === orientation ? 0 : faceUnder(turn, "D") === bottomNow ? 1 : 2;
      const score = gain * 12 - entry.cost - regrip;
      if (score > bestScore) {
        bestScore = score;
        chosen = { ...entry, gain };
      }
    }
    if (!chosen) throw new Error("No triangle algorithm helps");
    const held = then(HOME, ORIENTATION_PERMS.get(chosen.rotation));
    const bottom = colorAt(held, FTO_FACES.indexOf("D") * FACE_SIZE);
    // With an edge in front, the front face is the one that is at R with a corner in front.
    const front = colorAt(held, FTO_FACES.indexOf("R") * FACE_SIZE);
    const what = chosen.alg === TRIANGLE_SWAP
      ? "swap the bottom triangle in front with the upper right triangle of the front face"
      : `do the three-cycle ${chosen.alg}`;
    addStep("triangles", `Triangles: ${["one", "two", "three"][chosen.gain - 1]} more solved`, chosen, [
      `Hold ${bottom} at the bottom and ${front} in front.`,
      chosen.setup ? `Set up with ${chosen.setup}, ${what}, then undo the setup.` : `${cap(what)}.`,
      chosen.cancels ? "A setup turn joins with a turn of the algorithm." : ""
    ].filter(Boolean).join(" "));
    state = then(state, chosen.perm);
  }
  if (!isFtoSolved(applyFtoAlg(done))) throw new Error("The walkthrough does not end solved");

  return { steps, totalMoves: steps.reduce((sum, step) => sum + step.moveCount, 0) };
}

/** Which face of the yellow-top hold is at `face` after the turn. */
function faceUnder(turn, face) {
  return faceOf(turn[FTO_FACES.indexOf(face) * FACE_SIZE]);
}

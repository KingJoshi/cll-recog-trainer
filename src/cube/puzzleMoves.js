// Which turns and rotations each puzzle has, as cubing.js tokens with the labels we show.
// Pure: no DOM and no 3D code.

import { PUZZLES } from '../data/algRegistry.js';

const NONE = Object.freeze([]);
const list = arr => Object.freeze(arr.flat().map(Object.freeze));

// A move and its inverse.
const pair = (move, label, what) => [
  { move, label, title: `${what} clockwise` },
  { move: `${move}'`, label: `${label}'`, title: `${what} counter-clockwise` }
];

const FACE_NAMES = {
  U: "up", D: "down", L: "left", R: "right", F: "front", B: "back",
  BL: "back-left", BR: "back-right", FL: "front-left", FR: "front-right",
  DL: "down-left", DR: "down-right"
};

const faces = (names, part = "face") =>
  list(names.map(f => pair(f, f, `Turn the ${f} (${FACE_NAMES[f]}) ${part}`)));

const CUBE_ROTATIONS = list([
  pair("x", "x", "Rotate the whole puzzle about the right face,"),
  pair("y", "y", "Rotate the whole puzzle about the top face,"),
  pair("z", "z", "Rotate the whole puzzle about the front face,")
]);

// cubing.js writes a rotation about a face or corner as "Uv".
const aboutFaces = (names, suffix, part = "face") =>
  list(names.map(f => pair(`${f}v`, `${f}${suffix}`, `Rotate the whole puzzle about the ${f} (${FACE_NAMES[f]}) ${part}`)));

// The FTO community writes the same rotation as "Uo", and T for a quarter turn about a corner.
const FTO_ROTATIONS = list([
  aboutFaces(["U", "R", "L", "F"], "o"),
  pair("T", "T", "Rotate the whole puzzle a quarter turn about the front corner,")
]);

const CUBE_FACES = faces(["U", "D", "L", "R", "F", "B"]);
const CUBE_WIDE = list(["U", "D", "L", "R", "F", "B"].map(f => pair(`${f}w`, `${f}w`, `Turn two ${FACE_NAMES[f]} layers`)));
const FTO_FACE_NAMES = ["U", "L", "R", "F", "B", "BL", "BR", "D"];

const MOVES = {
  "222": { rotations: CUBE_ROTATIONS, faces: CUBE_FACES, wide: NONE },
  "333": { rotations: CUBE_ROTATIONS, faces: CUBE_FACES, wide: NONE },
  "444": { rotations: CUBE_ROTATIONS, faces: CUBE_FACES, wide: CUBE_WIDE },
  fto: {
    rotations: FTO_ROTATIONS,
    faces: faces(FTO_FACE_NAMES),
    wide: list(FTO_FACE_NAMES.map(f => pair(f.toLowerCase(), `${f}w`, `Turn two ${FACE_NAMES[f]} layers`)))
  },
  pyram: {
    rotations: aboutFaces(["U", "L", "R", "B"], "v", "corner"),
    faces: faces(["U", "L", "R", "B"], "corner with its layer"),
    wide: list(["U", "L", "R", "B"].map(f => pair(f.toLowerCase(), f.toLowerCase(), `Turn only the ${f} (${FACE_NAMES[f]}) tip`))),
    wideLabel: "Tips"
  },
  skewb: { rotations: CUBE_ROTATIONS, faces: faces(["U", "L", "R", "B"], "corner"), wide: NONE },
  // The rotations about the lower faces are the inverses of these.
  minx: {
    rotations: aboutFaces(["U", "R", "F", "L", "BR", "BL"], "v"),
    faces: faces(["U", "R", "F", "L", "BR", "BL", "FR", "FL", "DR", "DL", "B", "D"]),
    wide: NONE
  }
};
for (const id of ["555", "666", "777"]) MOVES[id] = MOVES["444"];

/** The puzzle that is turned: "333oh" and "333bf" are a 3x3, a custom event is the puzzle of its scramble. */
export function basePuzzleId(puzzleId) {
  const def = PUZZLES[puzzleId];
  const id = def?.isCustomEvent ? (def.wcaEvent || "none") : String(puzzleId || "");
  return id === "333oh" || id === "333bf" ? "333" : id;
}

const movesOf = puzzleId => MOVES[basePuzzleId(puzzleId)];

export const getRotationMoves = puzzleId => movesOf(puzzleId)?.rotations || NONE;
export const getFaceMoves = puzzleId => movesOf(puzzleId)?.faces || NONE;
export const getWideMoves = puzzleId => movesOf(puzzleId)?.wide || NONE;

/** Rows of the Free Face Turns keypad. `columns` is the number of keys side by side. */
export function getKeypadRows(puzzleId) {
  const cw = moves => moves.filter((_, i) => i % 2 === 0);
  const ccw = moves => moves.filter((_, i) => i % 2 === 1);
  const rotations = getRotationMoves(puzzleId);
  const faceMoves = getFaceMoves(puzzleId);
  const wide = getWideMoves(puzzleId);
  const wideLabel = movesOf(puzzleId)?.wideLabel || "Wide";
  const width = n => (n > 8 ? n / 2 : n); // the 12 faces of a Megaminx take two lines
  return [
    // Three axes fit on one line. With more, each inverse goes below its rotation.
    rotations.length <= 6
      ? { id: "rot", label: "Rotate:", columns: 6, moves: rotations }
      : { id: "rot", label: "Rotate:", columns: rotations.length / 2, moves: [...cw(rotations), ...ccw(rotations)] },
    { id: "cw", label: "CW:", columns: width(faceMoves.length / 2), moves: cw(faceMoves) },
    { id: "ccw", label: "CCW:", columns: width(faceMoves.length / 2), moves: ccw(faceMoves) },
    { id: "wide-cw", label: `${wideLabel} CW:`, columns: width(wide.length / 2), moves: cw(wide) },
    { id: "wide-ccw", label: `${wideLabel} CCW:`, columns: width(wide.length / 2), moves: ccw(wide) }
  ].filter(row => row.moves.length);
}

/** The label for a token in this puzzle, such as "Uo" for the FTO rotation "Uv". */
export function getMoveLabel(puzzleId, move) {
  const def = movesOf(puzzleId);
  const known = def && [...def.rotations, ...def.faces, ...def.wide].find(m => m.move === move);
  return known ? known.label : String(move || "");
}

const CUBE_TOKENS = {
  "222": /^[UDLRFBxyz]$/,
  "333": /^(?:[UDLRFB]w?|[udlrfbMESxyz])$/
};
const BIG_CUBE_TOKEN = /^(?:(?:\d+(?:-\d+)?)?(?:[UDLRFB]w?|[udlrfb])|[xyz])$/;

/** Whether the puzzle has this turn. An unknown token would stop the 3D view. */
export function isMoveSupported(puzzleId, move) {
  const id = basePuzzleId(puzzleId);
  const def = MOVES[id];
  if (!def) return false;
  const family = String(move || "").replace(/\d*'?$/, "");
  if (!family) return false;
  if (CUBE_TOKENS[id]) return CUBE_TOKENS[id].test(family);
  if (def.faces === CUBE_FACES) return BIG_CUBE_TOKEN.test(family);
  return [...def.rotations, ...def.faces, ...def.wide].some(m => m.move === family);
}

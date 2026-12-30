// Face-Turning Octahedron (FTO) model on sticker level. Pure and synchronous, without DOM or cubing.js.
//
// Hold ("corner in front", the WCA scramble hold): one corner points at you. Of the four faces that you
// see, U is above, R right, F below and L left. Behind them are B (behind U), BR (behind R), D (behind F)
// and BL (behind L). Every face turns by a third of a turn, so there are no double turns.
//
// Accepted notation (community form / cubing.js form):
//   R R'          face turn
//   Rw or r       face and the middle layer behind it
//   Rs or 2R      middle layer only, in the direction of R
//   Ro or Rv      whole puzzle about that face
//   T             whole puzzle a quarter turn clockwise about the corner that points at you

export const FTO_FACES = ["U", "R", "F", "L", "B", "BR", "D", "BL"];

export const FTO_COLOR_NAMES = {
  U: "white", F: "green", R: "red", L: "purple", B: "blue", D: "yellow", BR: "grey", BL: "orange"
};

export const FTO_OPPOSITE = { U: "D", D: "U", R: "BL", BL: "R", F: "B", B: "F", L: "BR", BR: "L" };

// Corners as signed axes: 1 = up-left, 2 = up-right, 3 = front. The negative is the opposite corner.
const UL = 1, UR = 2, FRONT = 3, DR = -1, DL = -2, BACK = -3;

// Corners of each face, clockwise as seen from outside.
export const FTO_FACE_CORNERS = {
  U: [FRONT, UL, UR],
  R: [FRONT, UR, DR],
  F: [FRONT, DR, DL],
  L: [FRONT, DL, UL],
  B: [BACK, UR, UL],
  BR: [BACK, DR, UR],
  D: [BACK, DL, DR],
  BL: [BACK, UL, DL]
};

// The nine stickers of a face in barycentric ninths of its corners (a, b, c):
// 0-2 corner tips, 3-5 edges (between a-b, b-c, c-a), 6-8 triangles (beside the tips a, b, c).
const STICKER_BARY = [
  [7, 1, 1], [1, 7, 1], [1, 1, 7],
  [4, 4, 1], [1, 4, 4], [4, 1, 4],
  [5, 2, 2], [2, 5, 2], [2, 2, 5]
];

export const FTO_STICKERS = [];
for (const face of FTO_FACES) {
  const corners = FTO_FACE_CORNERS[face];
  STICKER_BARY.forEach((bary, slot) => {
    const pos = [0, 0, 0];
    corners.forEach((corner, i) => { pos[Math.abs(corner) - 1] += Math.sign(corner) * bary[i]; });
    FTO_STICKERS.push({
      index: FTO_STICKERS.length,
      face,
      slot,
      kind: slot < 3 ? "corner" : slot < 6 ? "edge" : "triangle",
      bary,
      pos
    });
  });
}
const indexByPos = new Map(FTO_STICKERS.map(s => [`${s.face}:${s.pos}`, s.index]));

const faceSigns = Object.fromEntries(FTO_FACES.map(face => {
  const sign = [0, 0, 0];
  for (const corner of FTO_FACE_CORNERS[face]) sign[Math.abs(corner) - 1] = Math.sign(corner);
  return [face, sign];
}));
const faceBySign = new Map(FTO_FACES.map(face => [String(faceSigns[face]), face]));

/** Images of the three positive axes under the rotation that carries corner cycle[i] to cycle[i + 1]. */
function cornerRotation(cycle) {
  const image = [1, 2, 3];
  cycle.forEach((from, i) => {
    const to = cycle[(i + 1) % cycle.length];
    image[Math.abs(from) - 1] = Math.sign(from) * to;
  });
  return image;
}

function applyRotation(image, vec) {
  const out = [0, 0, 0];
  vec.forEach((v, i) => { out[Math.abs(image[i]) - 1] += Math.sign(image[i]) * v; });
  return out;
}

function buildPermutation(image, moves) {
  // perm[to] = from
  const perm = FTO_STICKERS.map(s => s.index);
  for (const s of FTO_STICKERS) {
    if (!moves(s)) continue;
    const pos = applyRotation(image, s.pos);
    const face = faceBySign.get(String(applyRotation(image, faceSigns[s.face])));
    perm[indexByPos.get(`${face}:${pos}`)] = s.index;
  }
  return perm;
}

const compose = (first, second) => second.map(i => first[i]);
const invertPerm = perm => {
  const out = [];
  perm.forEach((from, to) => { out[from] = to; });
  return out;
};

const MOVES = new Map();
function addMove(token, perm) {
  MOVES.set(token, perm);
  MOVES.set(`${token}'`, invertPerm(perm));
}
for (const face of FTO_FACES) {
  const image = cornerRotation(FTO_FACE_CORNERS[face]);
  // The corner coordinates of all stickers add up to 9 in absolute value; the cuts lie at a third of that.
  const depth = s => s.pos.reduce((sum, v, i) => sum + v * faceSigns[face][i], 0);
  addMove(face, buildPermutation(image, s => depth(s) > 3));
  addMove(`${face}s`, buildPermutation(image, s => Math.abs(depth(s)) < 3));
  addMove(`${face}w`, buildPermutation(image, s => depth(s) > -3));
  addMove(`${face}o`, buildPermutation(image, () => true));
}
addMove("T", buildPermutation(cornerRotation([UL, UR, DR, DL]), () => true));

const TOKEN_REGEX = /^(?:(2)(BL|BR|[URFLBD])|(BL|BR|[URFLBD])([wsov]?)|(bl|br|[urflbd])|(T))(2'|2|')?$/;

/** Parse one move in community or cubing.js form. Returns { base, amount } in community form, or null. */
export function parseFtoMove(token) {
  const m = TOKEN_REGEX.exec(String(token || "").replace(/[\u2018\u2019\u02bb\u02bc`]/g, "'"));
  if (!m) return null;
  let base;
  if (m[1]) base = `${m[2]}s`;
  else if (m[5]) base = `${m[5].toUpperCase()}w`;
  else if (m[6]) base = "T";
  else base = m[3] + (m[4] === "v" ? "o" : m[4]);
  const order = base === "T" ? 4 : 3;
  const raw = { "": 1, "'": -1, "2": 2, "2'": -2 }[m[7] || ""];
  return { base, order, amount: ((raw % order) + order) % order };
}

const suffixFor = ({ order, amount }) => amount === 1 ? "" : amount === order - 1 ? "'" : "2";

/** Expand groups such as (R U R')' or (R U)2 and return the plain tokens. */
export function tokenizeFtoAlg(alg = "") {
  let text = String(alg || "").replace(/[\u2018\u2019\u02bb\u02bc`]/g, "'").replace(/[[\],]/g, " ");
  const group = /\(([^()]*)\)(\d*)('?)/;
  for (let m = group.exec(text); m; m = group.exec(text)) {
    let tokens = m[1].trim().split(/\s+/).filter(Boolean);
    if (m[3]) tokens = tokens.reverse().map(t => invertFtoMove(t));
    const count = m[2] ? Number(m[2]) : 1;
    text = `${text.slice(0, m.index)} ${Array(count).fill(tokens.join(" ")).join(" ")} ${text.slice(m.index + m[0].length)}`;
  }
  return text.trim().split(/\s+/).filter(Boolean);
}

export function invertFtoMove(token) {
  const parsed = parseFtoMove(token);
  if (!parsed) return token;
  return parsed.base + suffixFor({ order: parsed.order, amount: (parsed.order - parsed.amount) % parsed.order });
}

export function isValidFtoAlg(alg) {
  return tokenizeFtoAlg(alg).every(t => parseFtoMove(t) !== null);
}

/** Community notation with neighbouring turns of the same layer combined (three R turns are none). */
export function cleanFtoAlg(alg = "") {
  const out = [];
  for (const token of tokenizeFtoAlg(alg)) {
    const parsed = parseFtoMove(token);
    if (!parsed) { out.push({ raw: token }); continue; }
    const prev = out[out.length - 1];
    if (prev?.base === parsed.base) {
      prev.amount = (prev.amount + parsed.amount) % parsed.order;
      if (prev.amount === 0) out.pop();
    } else if (parsed.amount !== 0) {
      out.push({ ...parsed });
    }
  }
  return out.map(m => m.raw ?? m.base + suffixFor(m)).join(" ");
}

export function invertFtoAlg(alg = "") {
  return cleanFtoAlg(tokenizeFtoAlg(alg).reverse().map(invertFtoMove).join(" "));
}

/** Convert to the form that cubing.js and its 3D player accept: Rw -> r, Rs -> 2R, Ro -> Rv. */
export function ftoAlgToCubing(alg = "") {
  return tokenizeFtoAlg(alg).map(token => {
    const parsed = parseFtoMove(token);
    if (!parsed) return token;
    const { base } = parsed;
    const face = base.slice(0, -1);
    const kind = base.length > 1 ? base.slice(-1) : "";
    const cubing = kind === "w" ? face.toLowerCase() : kind === "s" ? `2${face}` : kind === "o" ? `${face}v` : base;
    return cubing + suffixFor(parsed);
  }).join(" ");
}

/** Convert cubing.js tokens to the community notation shown to people: r -> Rw, 2R -> Rs, Rv -> Ro. */
export function ftoAlgToDisplay(alg = "") {
  return String(alg || "").replace(/[\u2018\u2019\u02bb\u02bc`]/g, "'").split(/(\s+|[()])/).map(part => {
    const parsed = parseFtoMove(part);
    return parsed ? parsed.base + suffixFor(parsed) : part;
  }).join("");
}

/** Turns that a person executes: rotations are not counted. */
export function countFtoMoves(alg = "") {
  return cleanFtoAlg(alg).split(" ").filter(t => t && !/^(?:T|(?:BL|BR|[URFLBD])o)/.test(t)).length;
}

const SOLVED = FTO_STICKERS.map(s => s.index);

/** State as a list: which solved sticker is now at each position. */
export function applyFtoAlg(alg = "", state = SOLVED) {
  let out = state;
  for (const token of tokenizeFtoAlg(alg)) {
    const parsed = parseFtoMove(token);
    if (!parsed) throw new Error(`Unknown FTO move "${token}"`);
    for (let i = 0; i < parsed.amount; i++) out = compose(out, MOVES.get(parsed.base));
  }
  return out;
}

/** Colour of every position, named after the face where that colour belongs. */
export function ftoFaceColors(state = SOLVED) {
  return state.map(i => FTO_STICKERS[i].face);
}

/** Solved in any orientation. Triangles of the same colour are interchangeable, as on the real puzzle. */
export function isFtoSolved(state) {
  const colors = ftoFaceColors(state);
  return FTO_FACES.every((_, f) => colors.slice(f * 9, f * 9 + 9).every(c => c === colors[f * 9]));
}

export function sameFtoColors(a, b) {
  return a.every((from, i) => FTO_STICKERS[from].face === FTO_STICKERS[b[i]].face);
}

/**
 * Try every orientation of the puzzle after `alg` and return the rotation sequence that makes it
 * look like `target`, or null.
 */
export function findFtoOrientation(state, target = SOLVED) {
  for (const rotation of FTO_ORIENTATIONS) {
    if (sameFtoColors(applyFtoAlg(rotation, state), target)) return rotation;
  }
  return null;
}

export const FTO_ORIENTATIONS = (() => {
  const seen = new Map([[String(SOLVED), ""]]);
  const queue = [["", SOLVED]];
  while (queue.length) {
    const [alg, state] = queue.shift();
    for (const move of ["Uo", "Uo'", "T", "T'", "Ro", "Ro'"]) {
      const next = applyFtoAlg(move, state);
      if (seen.has(String(next))) continue;
      const nextAlg = `${alg} ${move}`.trim();
      seen.set(String(next), nextAlg);
      queue.push([nextAlg, next]);
    }
  }
  return [...seen.values()];
})();

/** Rotation sequence that brings the faces to the given places, for example { D: "U", R: "R" }, or null. */
export function findFtoRotation(placement) {
  const wanted = Object.entries(placement);
  for (const rotation of FTO_ORIENTATIONS) {
    const colors = ftoFaceColors(applyFtoAlg(rotation));
    if (wanted.every(([face, place]) => colors[FTO_FACES.indexOf(place) * 9] === face)) return rotation;
  }
  return null;
}

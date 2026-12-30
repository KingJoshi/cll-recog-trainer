// The two ways to hold an FTO with one face on top, and what the move letters mean in each.
//
// Corner in front (WCA scramble hold): letters as in ftoEngine.js.
// Edge in front: the whole puzzle turned by a sixth of a turn, so that the top face U and the front face F
// share the edge in front of you. R and L are then the lower right and lower left faces beside F.
//
// Tutorials write "{top,front}" for a hold, with the letters of the corner-in-front hold, and "y" for the
// sixth of a turn between the two holds. This file turns such text into moves that cubing.js can play.

import {
  FTO_FACES,
  FTO_FACE_CORNERS,
  findFtoRotation,
  ftoAlgToCubing,
  parseFtoMove
} from "./ftoEngine.js";

// Position letter -> letter in the WCA hold, after walking 60 degrees to the right around the puzzle.
const EDGE_STEP = { U: "U", D: "D", F: "R", B: "BL", R: "BR", BL: "L", L: "F", BR: "B" };
const CORNER_STEP = { U: "U", D: "D", F: "BR", BR: "BL", BL: "F", L: "R", R: "B", B: "L" };

/** Letters for a view at `azimuth` sixths of a turn to the right of the WCA hold. */
function letterMap(azimuth) {
  const a = ((azimuth % 6) + 6) % 6;
  let map = Object.fromEntries(FTO_FACES.map(face => [face, face]));
  for (let i = 0; i < Math.floor(a / 2); i++) map = Object.fromEntries(FTO_FACES.map(face => [face, CORNER_STEP[map[face]]]));
  if (a % 2) {
    const base = map;
    map = Object.fromEntries(FTO_FACES.map(face => [face, base[EDGE_STEP[face]]]));
  }
  return map;
}
const LETTER_MAPS = [0, 1, 2, 3, 4, 5].map(letterMap);

const sharedCorners = (a, b) => FTO_FACE_CORNERS[a].filter(corner => FTO_FACE_CORNERS[b].includes(corner)).length;

const TRIGGERS = {
  "S": "(R' L R L')",
  "S'": "(L R' L' R)",
  "H": "(R B' R' B)",
  "H'": "(B' R B R')"
};

/** Write the shorthand S (sledge) and H (hedge) out as moves. */
export function expandFtoTriggers(text = "") {
  return String(text || "").replace(/(^|[\s(])([SH]'?)(?=[\s)]|$)/g, (_, before, trigger) => `${before}${TRIGGERS[trigger]}`)
    .replace(/\(\(/g, "(").replace(/\)\)/g, ")");
}

const signedAzimuth = a => (a > 3 ? a - 6 : a);

/**
 * Read an algorithm as people write it.
 *
 * `text` may contain "{top,front}" holds, "y" / "y'" between the holds, brackets, and S / H.
 * `hold` is the hold at the start when the text does not name one: "corner" or "edge".
 *
 * Returns
 *   display  the text to show, with S and H written out
 *   alg      the same turns for cubing.js, in letters of the WCA hold
 *   steps    [{ move, label }] for each token of `alg`
 *   hold     "corner" | "edge" at the first turn that is not a top-layer adjustment
 *   longitude camera angle that shows the hold
 */
export function resolveFtoAlg(text = "", { hold = "corner" } = {}) {
  const display = expandFtoTriggers(text).replace(/\s+/g, " ").trim();
  let azimuth = hold === "edge" ? 1 : 0;
  let firstAzimuth = null;
  let lastAzimuth = azimuth;
  const steps = [];
  const tokens = display.replace(/[()[\]]/g, " ").replace(/\{\s*([A-Z]+)\s*,\s*([A-Z]+)\s*\}/g, " {$1,$2} ").trim().split(/\s+/).filter(Boolean);

  for (const token of tokens) {
    const named = /^\{([A-Z]+),([A-Z]+)\}$/.exec(token);
    if (named) {
      const [, top, front] = named;
      const edge = sharedCorners(top, front) === 2;
      if (top === "U") {
        azimuth = LETTER_MAPS.findIndex(map => map.F === front);
      } else {
        const rotation = findFtoRotation({ [top]: "U", [front]: edge ? "R" : "F" });
        if (rotation == null) throw new Error(`Unknown FTO hold "${token}"`);
        for (const move of ftoAlgToCubing(rotation).split(" ").filter(Boolean)) steps.push({ move, label: token });
        azimuth = edge ? 1 : 0;
      }
      lastAzimuth = azimuth;
      continue;
    }
    if (token === "y" || token === "y'") {
      azimuth = (azimuth + (token === "y" ? 1 : 5)) % 6;
      lastAzimuth = azimuth;
      continue;
    }
    const parsed = parseFtoMove(token);
    if (!parsed) throw new Error(`Unknown FTO move "${token}" in "${text}"`);
    if (parsed.base === "T" && azimuth !== 0) throw new Error(`"T" needs the corner-in-front hold: "${text}"`);
    const match = /^(BL|BR|[URFLBD])(.*)$/.exec(token);
    const move = match ? LETTER_MAPS[azimuth][match[1]] + match[2] : token;
    steps.push({ move: ftoAlgToCubing(move), label: token });
    if (firstAzimuth === null && parsed.base[0] !== "U") firstAzimuth = azimuth;
  }

  if (firstAzimuth === null) firstAzimuth = azimuth;
  const from = signedAzimuth(firstAzimuth);
  const to = signedAzimuth(lastAzimuth);
  return {
    display,
    alg: steps.map(step => step.move).join(" "),
    steps,
    hold: firstAzimuth % 2 ? "edge" : "corner",
    longitude: (Math.abs(from - to) > 1 ? from : (from + to) / 2) * 60
  };
}

/** Camera height for a hold: the corner points straight at you, or the edge is a little above the middle. */
export function ftoCameraLatitude(hold) {
  return hold === "edge" ? 24 : 35;
}

/** The letter of each face in a hold, by its letter in the WCA hold: { R: "F", ... } for an edge in front. */
export function ftoHoldLetters(hold) {
  const map = LETTER_MAPS[hold === "edge" ? 1 : 0];
  return Object.fromEntries(FTO_FACES.map(letter => [map[letter], letter]));
}

// FTO case sets for Learn and Train: Cuboss, last two centres (L2C), OLP, TCP and 1L3T.
//
// Each algorithm has two forms:
//   alg      moves for cubing.js in the letters of the WCA hold (what the 3D player and the checks use)
//   display  the text to read, in the letters of the hold that the algorithm is executed in
//
// Setups start from a solved puzzle in the WCA hold (white up, green in front) and first turn the puzzle
// to the colours that the method uses.

import {
  FTO_FACES,
  FTO_FACE_CORNERS,
  applyFtoAlg,
  cleanFtoAlg,
  countFtoMoves,
  findFtoRotation,
  ftoAlgToCubing,
  ftoFaceColors,
  invertFtoAlg,
  isFtoSolved
} from "../cube/ftoEngine.js";
import { resolveFtoAlg } from "../cube/ftoHolds.js";
import { L2C_SET, L3T_SET, OLP_SET, TCP_SET } from "./ftoAlgSets.js";

export const FTO_SOURCES = {
  cubossBeginner: { label: "Cuboss: How to solve the FTO", url: "https://www.youtube.com/watch?v=_mcqziYumsE" },
  cubossFaster: { label: "Cuboss: Tips and tricks to get faster", url: "https://www.youtube.com/watch?v=waPFi2wpNdo" },
  benStreeter: { label: "Ben Streeter: Bencisco method videos", url: "https://www.youtube.com/playlist?list=PLmsIIxL8dGWubJDG6wD_KHaRxbxFhmXyA" },
  yutong: { label: "Yutong Liang: Bencisco and the Pyraminx connection (CC BY 4.0)", url: "https://yutongliang.com/blog/fto-bencisco" },
  benciscoDb: { label: "Bencisco algorithm collection by Cesar Brancalhao", url: "https://github.com/cesarbrancalhao/Bencisco" }
};

/** White at the bottom, yellow on top: the hold for everything after the first layer. */
export const FTO_YELLOW_TOP = ftoAlgToCubing(findFtoRotation({ D: "U" }));
/** White centre behind on the left (BL) and green centre behind on the right (BR), as in the Bencisco guides. */
export const FTO_WHITE_BACK_LEFT = ftoAlgToCubing(findFtoRotation({ U: "BL", F: "BR" }));

const joinAlg = (...parts) => parts.filter(Boolean).join(" ");

/** Read one algorithm text into the shape that the rest of the app uses. */
export function makeFtoAlg(id, text, { hold = "corner", note = "", isDefault = false } = {}) {
  const resolved = resolveFtoAlg(text, { hold });
  return {
    id,
    alg: resolved.alg,
    display: resolved.display,
    labels: resolved.steps.map(step => step.label),
    hold: resolved.hold,
    cameraLongitude: resolved.longitude,
    moveCount: countFtoMoves(resolved.alg),
    note: note || (resolved.hold === "edge" ? "Edge in front" : "Corner in front"),
    isDefault,
    startAuf: ""
  };
}

function makeCase({ id, name, group, description, focus = null, turn = FTO_YELLOW_TOP, setup = null, algs, goal = "solved", hold = "corner" }) {
  const built = algs.map((entry, i) => {
    const { text, ...options } = typeof entry === "string" ? { text: entry } : entry;
    return makeFtoAlg(`${id}-${i + 1}`, text, { hold, ...options, isDefault: i === 0 });
  });
  const from = setup == null ? ftoAlgToCubing(cleanFtoAlg(invertFtoAlg(built[0].alg))) : ftoAlgToCubing(cleanFtoAlg(setup));
  return {
    id,
    name,
    shortName: name,
    group,
    description,
    goal,
    setup: joinAlg(turn, from),
    hold: built[0].hold,
    cameraLongitude: built[0].cameraLongitude,
    // The diagram shows the hold of the first algorithm, unless that one starts by turning another face to the top.
    diagramLongitude: /^(?:\((?:U'?)\) )?\{[^U]/.test(built[0].display) ? 0 : Math.round(built[0].cameraLongitude / 60) * 60 || (built[0].hold === "edge" ? 60 * Math.sign(built[0].cameraLongitude) : 0),
    focus,
    turn,
    algs: built
  };
}

// ---------------------------------------------------------------------------
// Cuboss
// ---------------------------------------------------------------------------

export const CUBOSS_GROUPS = ["Middle Edges", "Top Corners", "Top Edges", "Triangles (Beginner)", "Triangles (Faster)"];

const cubossList = [
  {
    id: "fto-cuboss-edge-right",
    name: "Middle Edge: Right",
    group: "Middle Edges",
    focus: "edge",
    description: "The edge is on top with an edge in front of you. Its front colour matches the face below it, and its other colour belongs on the right. Turn the top away from the slot (U), then do the right trigger, turn the puzzle so that the corner points at you, and do the left trigger. The diagram shows the start after the top turn.",
    algs: [{ text: "{U,L} R U R' U' y L' U' L U", note: "Edge in front, then corner in front (y = a sixth of a turn)" }]
  },
  {
    id: "fto-cuboss-edge-left",
    name: "Middle Edge: Left",
    group: "Middle Edges",
    focus: "edge",
    description: "The mirror image: the other colour of the edge belongs on the left. Turn the top away from the slot (U'), do the left trigger, turn the corner to the front, and do the right trigger.",
    algs: [{ text: "{U,R} L' U' L U y' R U R' U'", note: "Edge in front, then corner in front (y' = a sixth of a turn)" }]
  },
  {
    id: "fto-cuboss-corner-flip",
    name: "Flip Two Top Corners (Sledge)",
    group: "Top Corners",
    description: "Hold a corner in front with the two wrong corners on the right side. Two corners are wrong or none is. After the sledge all corners fit after a turn of the top.",
    algs: ["R' L R L'"]
  },
  {
    id: "fto-cuboss-edges-ccw",
    name: "Top Edges: Anticlockwise",
    group: "Top Edges",
    description: "The corners are solved and the three top edges must move anticlockwise. Works from every side. If they must move clockwise, do it twice or use the clockwise algorithm.",
    hold: "edge",
    algs: ["(R U' R' U') (R U' R' U')"]
  },
  {
    id: "fto-cuboss-edges-cw",
    name: "Top Edges: Clockwise",
    group: "Top Edges",
    description: "The reverse of the anticlockwise algorithm. It saves doing the first one twice.",
    hold: "edge",
    algs: ["(R U R' U) (R U R' U)"]
  },
  {
    id: "fto-cuboss-swap",
    name: "Triangle Swap",
    group: "Triangles (Beginner)",
    description: "The only triangle algorithm of the beginner method. It exchanges the bottom triangle in front with the upper right triangle of the front face. A third triangle moves too, but it stays on a face of its own colour, so you see two triangles change places.",
    hold: "edge",
    algs: ["R U' Rs' U R' U' Rs U"]
  },
  {
    id: "fto-cuboss-left-ccw",
    name: "Bottom → Front → Back Left",
    group: "Triangles (Faster)",
    description: "The bottom front triangle goes to the upper right of the front face, that one goes to the back left face, and that one comes to the bottom. Starts with the interchange (R), then the insertion (U' Rs U).",
    hold: "edge",
    algs: ["R U' Rs U R' U' Rs' U"]
  },
  {
    id: "fto-cuboss-left-cw",
    name: "Bottom → Back Left → Front",
    group: "Triangles (Faster)",
    description: "The same three places in the other direction. Starts with the insertion (U' Rs U), then the interchange (R).",
    hold: "edge",
    algs: ["U' Rs U R U' Rs' U R'"]
  },
  {
    id: "fto-cuboss-right-cw",
    name: "Bottom → Front → Back Right",
    group: "Triangles (Faster)",
    description: "The mirror image with the left layer: the bottom front triangle goes to the upper left of the front face, that one to the back right face, and that one to the bottom.",
    hold: "edge",
    algs: ["L' U Ls' U' L U Ls U'"]
  },
  {
    id: "fto-cuboss-right-ccw",
    name: "Bottom → Back Right → Front",
    group: "Triangles (Faster)",
    description: "The mirror image in the other direction.",
    hold: "edge",
    algs: ["U Ls' U' L' U Ls U' L"]
  },
  {
    id: "fto-cuboss-back-right",
    name: "Bottom → Back Right → Back Left",
    group: "Triangles (Faster)",
    description: "For when the front face is finished. The first U is a setup turn; the turn back joins with the last turn of the cycle.",
    hold: "edge",
    algs: ["U L' U Ls' U' L U Ls U"]
  },
  {
    id: "fto-cuboss-back-left",
    name: "Bottom → Back Left → Back Right",
    group: "Triangles (Faster)",
    description: "The same three places in the other direction, with U' as the setup turn.",
    hold: "edge",
    algs: ["U' R U' Rs U R' U' Rs' U'"]
  }
];
export const cubossCases = cubossList.map(makeCase);

// ---------------------------------------------------------------------------
// Bencisco
// ---------------------------------------------------------------------------

export const L2C_GROUPS = [
  "Set 1: Bar", "Set 2: Bottom Pair", "Set 3: Top Pair", "Set 4: Half Trapezoid and Opposing Edge",
  "Set 5: Bottom Edge", "Set 6: Top Edge", "Set 7: Triangle", "Set 8: Nothing"
];

export const l2cCases = L2C_SET.map(([set, number, ...algs]) => makeCase({
  id: `fto-l2c-${set}-${String(number).padStart(2, "0")}`,
  name: `L2C ${set}.${number}`,
  group: L2C_GROUPS[set - 1],
  description: `Two centres are left, one on U and one on F. The set tells you what is already built on the front centre: ${L2C_GROUPS[set - 1].replace(/^Set \d: /, "").toLowerCase()}. The last three triples do not matter yet.`,
  turn: FTO_WHITE_BACK_LEFT,
  goal: "centers",
  algs
}));

export const OLP_GROUPS = ["Pair Formation"];
export const olpCases = OLP_SET.map(([shape, setup, ...algs]) => makeCase({
  id: `fto-olp-${shape.toLowerCase()}`,
  name: `OLP ${shape}`,
  group: OLP_GROUPS[0],
  description: "Look only at the yellow triangles. After the algorithm every top corner sits between the right kinds of triangles: yellow beside yellow, and a side colour beside a side colour. The puzzle is not solved yet; TCP or the two-step finish comes next.",
  setup,
  goal: "pairs",
  algs
}));

export const TCP_GROUPS = ["Even", "Odd", "2-Flip", "Two-Step Finish"];
const TCP_FAMILY_TEXT = {
  "Even": "The triples are in an even arrangement.",
  "Odd": "The triples are in an odd arrangement: turn the top layer first, and turn it back at the end.",
  "2-Flip": "Two triples are turned over in their places. This takes longer; a different last trigger while making the pairs avoids it."
};
export const signedCaseId = name => name.toLowerCase().replace("+", "-plus").replace(/-$/, "-minus");

export const tcpCases = [
  ...TCP_SET.map(([name, family, setup, ...algs]) => makeCase({
    id: `fto-tcp-${signedCaseId(name)}`,
    name,
    group: family,
    description: `Triples are paired; this finishes the puzzle. ${TCP_FAMILY_TEXT[family]}`,
    setup,
    algs
  })),
  ...[
    ["swap", "Two Triangles", "R U' Rs' U R' U' Rs U", "The corners are solved and two triangles on the sides must change places."],
    ["cycle-1", "Three Triangles: Back Left First", "U' R U' Rs U R' U' Rs' U'", "The corners are solved and three side triangles must move: bottom to back left to back right."],
    ["cycle-2", "Three Triangles: Back Right First", "U Rs U R U' Rs' U R' U", "The other direction: bottom to back right to back left."]
  ].map(([key, name, text, description]) => makeCase({
    id: `fto-tcp-2look-${key}`,
    name,
    group: TCP_GROUPS[3],
    description: `Second step of the beginner finish. ${description}`,
    hold: "edge",
    algs: [text]
  }))
];

export const L3T_GROUPS = [...new Set(L3T_SET.map(([, shape]) => `${shape} Shape`))];
export const l3tCases = L3T_SET.map(([name, shape, parity, setup, ...algs]) => makeCase({
  id: `fto-l3t-${signedCaseId(name)}`,
  name,
  group: `${shape} Shape`,
  description: `The whole last step in one algorithm. ${shape} is the pattern of the yellow triangles (as in OLP); the second letter and the sign say how the corners and triangles are arranged. Pair parity: ${parity.toLowerCase()}.`,
  setup,
  algs
}));

const byId = cases => new Map(cases.map(c => [c.id, c]));

export const FTO_TRACKS = [
  {
    id: "cuboss-guide",
    name: "Cuboss Method (Step-by-Step)",
    shortName: "Cuboss Guide",
    description: "Layer by layer with four short algorithms: first layer, middle edges, top corners, top edges, triangles. With tips to get under a minute.",
    studyOnly: true,
    tutorial: true,
    cases: [],
    caseById: new Map(),
    groups: ["First Layer", "Middle Edges", "Last Layer", "Triangles", "Get Faster"]
  },
  {
    id: "bencisco-guide",
    name: "Bencisco Method (Step-by-Step)",
    shortName: "Bencisco Guide",
    description: "Centres first, then corner-triangle triples. Fewer moves than layer by layer, with two flipping triggers and a short last step.",
    studyOnly: true,
    tutorial: true,
    cases: [],
    caseById: new Map(),
    groups: ["Centres", "Triples", "Last Three Triples"]
  },
  {
    id: "cuboss",
    name: `Cuboss Algorithms (${cubossCases.length} Cases)`,
    shortName: "Cuboss",
    description: "Every algorithm of the Cuboss beginner method and the triangle cycles from the video for faster solves",
    cases: cubossCases,
    caseById: byId(cubossCases),
    groups: CUBOSS_GROUPS
  },
  {
    id: "l2c",
    name: `Last Two Centres (${l2cCases.length} Cases)`,
    shortName: "L2C",
    description: "Intermediate Bencisco: finish the last two centres with R, U and Rw only",
    cases: l2cCases,
    caseById: byId(l2cCases),
    groups: L2C_GROUPS
  },
  {
    id: "olp",
    name: `OLP: One-Look Pairs (${olpCases.length} Cases)`,
    shortName: "OLP",
    description: "Intermediate Bencisco: make all three corner-triangle pairs in one look, with sledges and hedges",
    cases: olpCases,
    caseById: byId(olpCases),
    groups: OLP_GROUPS
  },
  {
    id: "tcp",
    name: `TCP: Triples in One Look (${tcpCases.length} Cases)`,
    shortName: "TCP",
    description: "Intermediate Bencisco: the pairs are made; solve corners and triangles together",
    cases: tcpCases,
    caseById: byId(tcpCases),
    groups: TCP_GROUPS
  },
  {
    id: "l3t",
    name: `1L3T: Last Three Triples (${l3tCases.length} Cases)`,
    shortName: "1L3T",
    description: "Advanced Bencisco: the whole last step in one algorithm, OLP and TCP combined",
    cases: l3tCases,
    caseById: byId(l3tCases),
    groups: L3T_GROUPS
  }
];

/**
 * Scramble for training a case, with the top turned at random before and after it.
 * No random turns where the top has to stay: while the centres are built, and once only triangles are left.
 */
export function buildFtoCaseScramble(caseObj, { allowAUF = true, random = Math.random } = {}) {
  const setup = caseObj?.setup || "";
  if (!allowAUF || caseObj?.goal === "centers" || /^(Triangles|Two-Step)/.test(caseObj?.group || "")) return setup;
  const turn = () => ["", "U", "U'"][Math.floor(random() * 3)];
  const rest = setup.slice(caseObj.turn.length).trim();
  return joinAlg(caseObj.turn, caseObj.goal === "solved" ? turn() : "", rest, turn());
}

// ---------------------------------------------------------------------------
// Does an algorithm do its job?
// ---------------------------------------------------------------------------

const position = (face, slot) => FTO_FACES.indexOf(face) * 9 + slot;
const TOP_CORNERS = [[3, "F"], [1, "BL"], [2, "BR"]];
const pairPositions = TOP_CORNERS.flatMap(([corner, below]) => ["U", below].map(face => {
  const tip = FTO_FACE_CORNERS[face].indexOf(corner);
  return [position(face, tip), position(face, tip + 6)];
}));

/** Every top corner lies between two triangles of its own kind (top colour or side colour). */
function pairsMade(state) {
  const colors = ftoFaceColors(state);
  const cornerColors = TOP_CORNERS.map(([corner]) => FTO_FACES
    .filter(face => FTO_FACE_CORNERS[face].includes(corner))
    .map(face => colors[position(face, FTO_FACE_CORNERS[face].indexOf(corner))]));
  const top = cornerColors[0].find(color => cornerColors.every(list => list.includes(color)));
  return pairPositions.every(([tip, triangle]) => (colors[tip] === top) === (colors[triangle] === top));
}

const CENTER_POSITIONS = ["U", "F", "BR", "BL"].flatMap(face => [3, 4, 5, 6, 7, 8].map(slot => position(face, slot)));

/** All four centres are complete and stand where they belong. */
function centersMade(state) {
  const colors = ftoFaceColors(state);
  const home = ftoFaceColors(applyFtoAlg(FTO_WHITE_BACK_LEFT));
  return CENTER_POSITIONS.every(i => colors[i] === home[i]);
}

const GOALS = { solved: isFtoSolved, pairs: pairsMade, centers: centersMade };

/** Where the last layer is at the end: an algorithm can start by turning the whole puzzle. */
function lastLayerFace(caseObj, end) {
  const topColor = ftoFaceColors(applyFtoAlg(caseObj.turn || ""))[position("U", 0)];
  const colors = ftoFaceColors(end);
  return FTO_FACES.find(face => colors.slice(position(face, 0), position(face, 9)).every(color => color === topColor)) || "U";
}

/**
 * Try an algorithm on a case. The top may be turned before and after it.
 * Returns { ok, startAuf } with the turn before the algorithm.
 */
export function checkFtoAlgForCase(caseObj, algText, { hold = "corner" } = {}) {
  const reached = GOALS[caseObj?.goal] || isFtoSolved;
  const { alg } = resolveFtoAlg(algText, { hold });
  const start = applyFtoAlg(caseObj.setup);
  for (const before of ["", "U", "U'"]) {
    const end = applyFtoAlg(alg, applyFtoAlg(before, start));
    const top = lastLayerFace(caseObj, end);
    for (const after of ["", top, `${top}'`]) {
      if (reached(applyFtoAlg(after, end))) return { ok: true, startAuf: before, endAuf: after };
    }
  }
  return { ok: false, startAuf: "", endAuf: "" };
}

// FTO diagrams: the puzzle seen from the front in the hold of the case, and beside it the view from behind.
// Pieces that already belong where they are (or do not matter yet) are drawn dark.

import {
  FTO_FACES,
  FTO_FACE_CORNERS,
  FTO_STICKERS,
  applyFtoAlg,
  ftoFaceColors
} from "./ftoEngine.js";

export const FTO_FACE_HEX = {
  U: "#f8fafc", F: "#35d400", R: "#ee1c25", L: "#9333ea", B: "#2563eb", D: "#facc15", BR: "#9ca3af", BL: "#ff8a00"
};

// Corners of the small triangles of a face, in thirds of its corners (a, b, c); same order as the stickers.
const SLOT_SHAPES = [
  [[3, 0, 0], [2, 1, 0], [2, 0, 1]], [[0, 3, 0], [0, 2, 1], [1, 2, 0]], [[0, 0, 3], [1, 0, 2], [0, 1, 2]],
  [[2, 1, 0], [1, 2, 0], [1, 1, 1]], [[0, 2, 1], [0, 1, 2], [1, 1, 1]], [[1, 0, 2], [2, 0, 1], [1, 1, 1]],
  [[2, 1, 0], [2, 0, 1], [1, 1, 1]], [[0, 2, 1], [1, 2, 0], [1, 1, 1]], [[1, 0, 2], [0, 1, 2], [1, 1, 1]]
];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (...terms) => [0, 1, 2].map(i => terms.reduce((sum, [k, v]) => sum + k * v[i], 0));
const unit = v => mix([1 / Math.hypot(...v), v]);

const cornerPoint = corner => [0, 1, 2].map(i => (Math.abs(corner) - 1 === i ? Math.sign(corner) : 0));
const TOP = unit([1, 1, 1]);
const FRONT = unit(mix([1, [0, 0, 1]], [-1 / Math.sqrt(3), TOP]));
const RIGHT = unit([-1, 1, 0]);

/** Directions of the picture for a camera at the given angles. `behind` looks from the opposite side. */
function camera(longitude, latitude, behind) {
  const lng = longitude * Math.PI / 180;
  const lat = latitude * Math.PI / 180;
  const level = mix([Math.cos(lng), FRONT], [Math.sin(lng), RIGHT]);
  const side = behind ? -1 : 1;
  return {
    toward: mix([side * Math.cos(lat), level], [side * Math.sin(lat), TOP]),
    right: mix([-side * Math.sin(lng), FRONT], [side * Math.cos(lng), RIGHT]),
    up: mix([-Math.sin(lat), level], [Math.cos(lat), TOP])
  };
}

function facePolygons(face) {
  const corners = FTO_FACE_CORNERS[face].map(cornerPoint);
  return SLOT_SHAPES.map(shape => shape.map(thirds => mix(...thirds.map((t, i) => [t / 3, corners[i]]))));
}
const FACE_POLYGONS = Object.fromEntries(FTO_FACES.map(face => [face, facePolygons(face)]));

function drawView({ longitude, latitude, behind, x, y, size, fills, letters }) {
  const cam = camera(longitude, latitude, behind);
  const half = size / 2;
  const project = p => [x + half + dot(p, cam.right) * half * 0.97, y + half - dot(p, cam.up) * half * 0.97];
  const points = list => list.map(p => p.map(n => n.toFixed(1)).join(",")).join(" ");
  let bodies = "";
  let stickers = "";
  let names = "";
  FTO_FACES.forEach((face, f) => {
    const corners = FTO_FACE_CORNERS[face].map(cornerPoint);
    if (dot(mix([1, corners[0]], [1, corners[1]], [1, corners[2]]), cam.toward) < 0.12) return;
    bodies += `<polygon points="${points(corners.map(project))}"/>`;
    if (letters) {
      const [cx, cy] = project(mix(...corners.map(corner => [1 / 3, corner])));
      names += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="8" stroke="#fff"/><text fill="#fff" x="${cx.toFixed(1)}" y="${(cy + 3.1).toFixed(1)}">${letters[face]}</text>`;
    }
    FACE_POLYGONS[face].forEach((polygon, slot) => {
      const flat = polygon.map(project);
      const cx = (flat[0][0] + flat[1][0] + flat[2][0]) / 3;
      const cy = (flat[0][1] + flat[1][1] + flat[2][1]) / 3;
      const inset = flat.map(([px, py]) => [cx + (px - cx) * 0.84, cy + (py - cy) * 0.84]);
      const { color, dim } = fills[f * 9 + slot];
      stickers += `<polygon points="${points(inset)}" fill="${color}"${dim ? ' opacity="0.34"' : ""}/>`;
    });
  });
  return `<g stroke="#0b0b0f" stroke-width="2" stroke-linejoin="round" fill="#0b0b0f">${bodies}</g><g>${stickers}</g>${names ? `<g fill="#0b0b0f" font-family="system-ui, sans-serif" font-size="9" font-weight="700" text-anchor="middle">${names}</g>` : ""}`;
}

const isTop = s => s.face === "U";
const edgeKey = s => {
  if (s.kind !== "edge") return "";
  const corners = FTO_FACE_CORNERS[s.face];
  return [corners[s.slot - 3], corners[(s.slot - 2) % 3]].sort((a, b) => a - b).join();
};

/** Which stickers to show in full colour. */
function focusFor(caseObj, state, home) {
  const colors = ftoFaceColors(state);
  const homeColors = ftoFaceColors(home);
  if (caseObj.goal === "centers") {
    const built = new Set(["U", "F", "BR", "BL"]);
    return FTO_STICKERS.map(s => built.has(s.face) && s.slot >= 3);
  }
  if (caseObj.focus === "edge") {
    // Only the edge to insert: it has no top colour and is not at home yet.
    const partner = FTO_STICKERS.map(s => FTO_STICKERS.findIndex(o => o.kind === "edge" && o.index !== s.index && edgeKey(o) === edgeKey(s)));
    return FTO_STICKERS.map((s, i) => s.kind === "edge" && colors[i] !== homeColors[i]
      && colors[i] !== homeColors[0] && colors[partner[i]] !== homeColors[0]);
  }
  if (caseObj.goal === "pairs") {
    const top = homeColors[0];
    return FTO_STICKERS.map((s, i) => colors[i] === top && s.slot !== 3 && s.slot !== 4 && s.slot !== 5);
  }
  return FTO_STICKERS.map((s, i) => colors[i] !== homeColors[i] || (isTop(s) && s.slot < 3));
}

/**
 * Picture of a state. `hold` is "corner" or "edge"; `longitude` turns the camera to that hold.
 */
export function renderFtoStateSvg({ state, focus = null, longitude = 0, hold = "corner", label = "FTO", back = true, letters = null } = {}) {
  const colors = ftoFaceColors(state);
  const fills = colors.map((face, i) => ({ color: FTO_FACE_HEX[face], dim: focus ? !focus[i] : false }));
  const latitude = hold === "edge" ? 24 : 35.264;
  const width = back ? 172 : 104;
  return `<svg viewBox="0 0 ${width} 104" class="case-svg case-svg-fto" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg">
    ${drawView({ longitude, latitude, behind: false, x: 2, y: 2, size: 100, fills, letters })}
    ${back ? drawView({ longitude, latitude, behind: true, x: 106, y: 20, size: 64, fills, letters }) : ""}
  </svg>`;
}

/** Leading whole-puzzle turns of a setup: they choose the colours, they do not scramble anything. */
function homeState(setup) {
  const turns = [];
  for (const token of String(setup || "").trim().split(/\s+/)) {
    if (!/^(?:T|(?:BL|BR|[URFLBD])[vo])/.test(token)) break;
    turns.push(token);
  }
  return applyFtoAlg(turns.join(" "));
}

export function renderFtoCaseSvg(caseObj) {
  const setup = caseObj.setup || "";
  const state = applyFtoAlg(setup);
  // The diagram keeps the top face of the setup on top. Algorithms that start in another hold turn there first.
  const longitude = caseObj.diagramLongitude ?? 0;
  return renderFtoStateSvg({
    state,
    focus: focusFor(caseObj, state, homeState(setup)),
    longitude,
    hold: Math.round(Math.abs(longitude) / 60) % 2 ? "edge" : "corner",
    label: `${caseObj.name || caseObj.id}: front view and view from behind`
  });
}

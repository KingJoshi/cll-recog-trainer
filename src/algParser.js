// Scramble and Algorithm Parser for 2x2, 3x3, and Big Cubes (4x4, 5x5, ...)
// Supports standard face turns, wide turns, slice turns (e.g. 2R, 3R), rotations, and layer ranges.
// FTO algorithms take their own path: pass { puzzle: "fto" }, or they are recognised by moves that no cube has.

import {
  cleanFtoAlg,
  countFtoMoves,
  ftoAlgToCubing,
  isValidFtoAlg,
  tokenizeFtoAlg
} from './cube/ftoEngine.js';

const FTO_ONLY_TOKEN = /(?:^|[\s(])(?:2?(?:BL|BR)[wsov]?|bl|br|[URFLBD][sov]|T)(?:2'|2|')?(?=[\s)]|$)/;

function usesFtoMoves(algStr, puzzle) {
  if (puzzle) return puzzle === 'fto';
  return FTO_ONLY_TOKEN.test(String(algStr || ''));
}

export const MOVE_TOKEN_REGEX = /^(?:(?:(\d+(?:-\d+)?)?([RUFBLD]w|[rufbld]|[RUFBLD]))|([MESxyz]))(2'|'2|3'|'3|''|2"|[23'])?$/;

// FTO (cubing.js notation): 8 faces, lowercase wide turns, rotations such as Uv, and T.
const FTO_TOKEN_REGEX = /^(T|(?:BL|BR|[URFLBD])v?|bl|br|[urflbd])(2'|[2'])?$/;

function parseFtoToken(token) {
  const match = token.match(FTO_TOKEN_REGEX);
  if (!match) return null;
  // Faces turn by thirds, so two turns are one turn back. T turns by quarters.
  const order = match[1] === "T" ? 4 : 3;
  let amount = (match[2] || "").includes("2") ? 2 : 1;
  if (match[2]?.includes("'")) amount = order - amount;
  const mod = amount === 1 ? "" : (amount === order - 1 ? "'" : "2");
  // Callers read 3 as one turn back.
  return { fullFace: match[1], mod, amount: mod === "'" ? 3 : amount, order };
}

function invertToken(token) {
  const parsed = parseToken(token) || parseFtoToken(token);
  if (!parsed) return token;
  if (parsed.amount === 2) return token;
  return parsed.amount === 1 ? `${parsed.fullFace}'` : parsed.fullFace;
}

function expandRepeats(str) {
  let prev;
  let curr = str;
  const repeatRegex = /\(([^()]+)\)\s*([2-9])?(')?/g;
  // Support nested trigger repeats and SiGN group inversions such as (R U R' U')2'
  do {
    prev = curr;
    curr = curr.replace(repeatRegex, (full, inner, countStr, prime) => {
      if (!countStr && !prime) return full;
      const count = countStr ? Number(countStr) : 1;
      const tokens = inner.trim().split(/\s+/).filter(Boolean);
      const seq = prime ? [...tokens].reverse().map(invertToken) : tokens;
      return Array(count).fill(seq.join(" ")).join(" ");
    });
  } while (curr !== prev);
  return curr;
}

function normalizePunctuation(raw) {
  const normalizedQuotes = raw.replace(/[‘’ʻʼ`]/g, "'");
  return expandRepeats(normalizedQuotes)
    .replace(/[()[\]{}]/g, " ")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseToken(token, puzzle = null) {
  if (puzzle === "fto") return parseFtoToken(token);
  const match = token.match(MOVE_TOKEN_REGEX);
  if (!match) return null;
  const layer = match[1] || "";
  const base = match[2] || match[3];
  const fullFace = layer + base;
  let mod = match[4] || "";
  if (mod === "'2" || mod === '2"' || mod === "''") mod = "2'";

  let amount = 1;
  if (mod === "'" || mod === "3") amount = 3;
  else if (mod === "2" || mod === "2'") amount = 2;
  else if (mod === "3'" || mod === "'3") amount = 1;

  return { fullFace, mod, amount };
}

/**
 * Normalizes algorithm strings, strips unwanted characters, expands trigger repeats,
 * and cancels or combines consecutive moves on the exact same layer/face.
 * Pass `puzzle: "fto"` for FTO notation.
 */
export function cleanAlg(algStr, { puzzle = null } = {}) {
  if (!algStr) return "";
  if (usesFtoMoves(algStr, puzzle)) return ftoAlgToCubing(cleanFtoAlg(algStr));
  const cleaned = normalizePunctuation(algStr);
  const tokens = cleaned ? cleaned.split(/\s+/) : [];
  const result = [];

  for (const token of tokens) {
    const parsed = parseToken(token, puzzle);
    if (!parsed) {
      result.push(token);
      continue;
    }

    if (result.length > 0) {
      const prevParsed = parseToken(result[result.length - 1], puzzle);
      if (prevParsed && prevParsed.fullFace === parsed.fullFace) {
        const signed = m => (m.amount === 3 ? -1 : m.amount);
        const order = parsed.order || 4;
        const turns = (signed(prevParsed) + signed(parsed) + 2 * order) % order;
        const total = turns === order - 1 ? 3 : turns;
        result.pop();
        if (total === 1) result.push(prevParsed.fullFace);
        else if (total === 2) result.push(prevParsed.fullFace + "2");
        else if (total === 3) result.push(prevParsed.fullFace + "'");
        continue;
      }
    }

    if (parsed.amount === 1) result.push(parsed.fullFace);
    else if (parsed.amount === 2) {
      result.push(parsed.mod === "2'" ? parsed.fullFace + "2'" : parsed.fullFace + "2");
    } else if (parsed.amount === 3) {
      result.push(parsed.fullFace + "'");
    }
  }
  return result.join(" ");
}

/**
 * Normalizes algorithm for comparison (e.g. converting 2' to 2).
 */
export function normalizeAlgForCompare(algStr) {
  if (!algStr) return "";
  return cleanAlg(algStr).replace(/2'/g, "2");
}

/**
 * Validates and parses raw scramble text into an array of clean move tokens,
 * isolating leading orientation rotations for cube setup.
 * Pass `puzzle: "fto"` for FTO notation.
 */
export function parseScrambleInput(raw, { puzzle = null } = {}) {
  if (!raw || typeof raw !== "string") {
    return { ok: false, error: "Please enter a scramble string." };
  }
  if (usesFtoMoves(raw, puzzle)) {
    const tokens = tokenizeFtoAlg(raw);
    if (!tokens.length) return { ok: false, error: "Scramble cannot be empty." };
    const bad = tokens.find(token => !isValidFtoAlg(token));
    if (bad) {
      return {
        ok: false,
        error: `Invalid move token "${bad}". Allowed FTO moves: U, R, F, L, D, B, BR and BL, wide (Rw), slice (Rs) and whole-puzzle (Ro, T) turns, each with an optional '.`
      };
    }
    return { ok: true, orientation: "", moves: ftoAlgToCubing(raw).split(" "), error: null };
  }
  const cleaned = normalizePunctuation(raw);
  if (!cleaned) {
    return { ok: false, error: "Scramble cannot be empty." };
  }

  let orientation = "";
  const orientMatch = cleaned.match(/^((?:[xyz](?:2'|'2|3'|'3|''|2"|[23'])?\s*)+)/);
  if (orientMatch) {
    orientation = cleanAlg(orientMatch[1]);
  }

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const moves = [];
  for (const token of tokens) {
    const parsed = parseToken(token, puzzle);
    if (!parsed) {
      return {
        ok: false,
        error: puzzle === "fto" ? `Invalid move token "${token}". Allowed moves: U, L, R, F, B, BL, BR, D, wide moves in lowercase (e.g. u, bl), and rotations (Uv, Rv, Lv, Fv, T), each with an optional '.` : `Invalid move token "${token}". Allowed moves: R, U, F, B, L, D, M, E, S, x, y, z, slice moves (e.g. 2R, 3R), and wide moves (e.g. Rw, 2Rw, 3Rw) with optional 2, ', or 2'.`
      };
    }
    const suffix = parsed.amount === 1
      ? ""
      : (parsed.amount === 2 ? (parsed.mod === "2'" ? "2'" : "2") : "'");
    moves.push(parsed.fullFace + suffix);
  }

  return {
    ok: true,
    orientation,
    moves,
    error: null
  };
}

const LEAD_TRAIL_AUF_OR_Y_REGEX = /^[Uy](?:2'|'2|3'|'3|''|2"|[23'])?$/;
const Y_ROTATION_REGEX = /^y(?:2'|'2|3'|'3|''|2"|[23'])?$/;

/**
 * Count execution moves for an algorithm under standard speedcubing conventions:
 * - Ignores leading pre-alignment U / y moves and trailing post-AUF U / restoring y moves
 * - Ignores mid-algorithm y rotations
 * - Counts x / z rotations as well as all face, wide, and slice turns
 */
export function countAlgMoves(algStr, { puzzle = null } = {}) {
  if (!algStr || typeof algStr !== "string") return 0;
  if (usesFtoMoves(algStr, puzzle)) return countFtoMoves(algStr);
  const cleaned = cleanAlg(algStr);
  if (!cleaned) return 0;

  const parsed = parseScrambleInput(cleaned);
  const tokens = parsed.ok
    ? [...parsed.moves]
    : cleaned.split(/\s+/).filter(Boolean);

  let start = 0;
  let end = tokens.length;
  while (start < end && LEAD_TRAIL_AUF_OR_Y_REGEX.test(tokens[start])) {
    start++;
  }
  while (end > start && LEAD_TRAIL_AUF_OR_Y_REGEX.test(tokens[end - 1])) {
    end--;
  }

  let count = 0;
  for (let i = start; i < end; i++) {
    if (!Y_ROTATION_REGEX.test(tokens[i])) {
      count++;
    }
  }
  return count;
}

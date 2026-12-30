import test from 'node:test';
import assert from 'node:assert/strict';
import { puzzles } from 'cubing/puzzles';
import { PUZZLES } from '../src/data/algRegistry.js';
import {
  basePuzzleId, getRotationMoves, getFaceMoves, getWideMoves, getKeypadRows, getMoveLabel, isMoveSupported
} from '../src/cube/puzzleMoves.js';
import { invertMove, invertMoves } from '../src/ui/freeMovesController.js';
import { cleanAlg, parseScrambleInput } from '../src/algParser.js';
import { rotationAxis, turned } from '../src/cube/viewRotation.js';

const KPUZZLES = {
  "222": "2x2x2", "333": "3x3x3", "333oh": "3x3x3", "333bf": "3x3x3", "444": "4x4x4", "555": "5x5x5",
  "666": "6x6x6", "777": "7x7x7", fto: "fto", pyram: "pyraminx", skewb: "skewb", minx: "megaminx"
};
const allMoves = id => [...getRotationMoves(id), ...getFaceMoves(id), ...getWideMoves(id)];
const kpuzzle = id => puzzles[KPUZZLES[id]].kpuzzle();

for (const id of Object.keys(KPUZZLES)) {
  test(`every ${id} move is one the puzzle has, and is undone by its inverse`, async () => {
    const kp = await kpuzzle(id);
    const moves = allMoves(id);
    assert.ok(getRotationMoves(id).length >= 6);
    assert.equal(new Set(moves.map(m => m.move)).size, moves.length);
    for (const { move, label, title } of moves) {
      assert.ok(label && title && !/undefined/.test(title), move);
      assert.ok(isMoveSupported(id, move), move);
      const turn = kp.moveToTransformation(move);
      assert.ok(!turn.isIdentityTransformation(), move);
      assert.ok(turn.applyTransformation(kp.moveToTransformation(invertMove(move))).isIdentityTransformation(), move);
    }
  });
}

test('rotations leave the puzzle solved, and turns do not', async () => {
  for (const id of ["222", "333", "444"]) {
    const kp = await kpuzzle(id);
    const solved = m => kp.defaultPattern().applyMove(m).experimentalIsSolved({
      ignorePuzzleOrientation: true, ignoreCenterOrientation: true
    });
    for (const { move } of getRotationMoves(id)) assert.ok(solved(move), `${id} ${move}`);
    for (const { move } of getFaceMoves(id)) assert.ok(!solved(move), `${id} ${move}`);
  }
});

test('FTO labels follow the community notation', () => {
  assert.deepEqual(getRotationMoves("fto").map(m => m.label), ["Uo", "Uo'", "Ro", "Ro'", "Lo", "Lo'", "Fo", "Fo'", "T", "T'"]);
  assert.deepEqual(getFaceMoves("fto").filter((_, i) => i % 2 === 0).map(m => m.label), ["U", "L", "R", "F", "B", "BL", "BR", "D"]);
  assert.equal(getMoveLabel("fto", "Uv'"), "Uo'");
  assert.equal(getMoveLabel("fto", "bl"), "BLw");
  assert.equal(getMoveLabel("333", "R2"), "R2");
});

test('an FTO wide turn is the turn of two layers', async () => {
  const kp = await kpuzzle("fto");
  for (const { move } of getWideMoves("fto").filter((_, i) => i % 2 === 0)) {
    const face = move.toUpperCase();
    assert.ok(kp.algToTransformation(move).isIdentical(kp.algToTransformation(`${face} 2${face}`)), move);
  }
});

test('puzzles without turns have no keys, and custom events use the puzzle of their scramble', () => {
  for (const id of ["sq1", "clock", "nothing", "", null]) {
    assert.deepEqual([allMoves(id), getKeypadRows(id)], [[], []]);
    assert.equal(isMoveSupported(id, "U"), false);
  }
  PUZZLES["custom-fto"] = { isCustomEvent: true, wcaEvent: "fto" };
  PUZZLES["custom-none"] = { isCustomEvent: true, wcaEvent: "none" };
  try {
    assert.equal(basePuzzleId("custom-fto"), "fto");
    assert.equal(getRotationMoves("custom-fto"), getRotationMoves("fto"));
    assert.equal(getRotationMoves("custom-none").length, 0);
  } finally {
    delete PUZZLES["custom-fto"];
    delete PUZZLES["custom-none"];
  }
});

test('a turn of another puzzle is not supported', async () => {
  for (const [id, moves] of Object.entries({
    "222": ["Uw", "M", "u", "BL"], "333": ["BL", "Uv", "T", "3Rw"], "555": ["BL", "M", "Uv"],
    fto: ["x", "y'", "z2", "Uw", "M", ""], pyram: ["F", "x"], minx: ["x", "u"]
  })) {
    for (const move of moves) assert.equal(isMoveSupported(id, move), false, `${id} ${move}`);
  }
  for (const [id, moves] of Object.entries({
    "222": ["R2", "x2"], "333": ["R2'", "M'", "Rw", "r", "E2"], "777": ["3Rw2", "2R'", "2-3Rw"], fto: ["BL", "BR'", "bl'", "T2", "Uv'"]
  })) {
    const kp = await kpuzzle(id);
    for (const move of moves) {
      assert.ok(isMoveSupported(id, move), `${id} ${move}`);
      assert.doesNotThrow(() => kp.moveToTransformation(move.replace("2-3Rw", "2-3r")), `${id} ${move}`);
    }
  }
});

test('the keypad shows every move once, each inverse in line with its move', () => {
  for (const id of Object.keys(KPUZZLES)) {
    const rows = getKeypadRows(id);
    assert.equal(rows.flatMap(r => r.moves).length, allMoves(id).length);
    for (const row of rows) assert.ok(row.columns <= 8 && row.moves.length % row.columns === 0, `${id} ${row.id}`);
    const cw = rows.find(r => r.id === "cw").moves;
    const ccw = rows.find(r => r.id === "ccw").moves;
    assert.deepEqual(ccw.map(m => m.move), cw.map(m => `${m.move}'`));
  }
});

test('FTO turns can be undone together and read by the simulator', async () => {
  const kp = await kpuzzle("fto");
  const alg = ["R", "BL'", "br", "Uv", "T'", "Fv'", "u'"];
  assert.ok(kp.algToTransformation([...alg, ...invertMoves(alg)].join(" ")).isIdentityTransformation());

  const parse = text => parseScrambleInput(text, { puzzle: "fto" });
  assert.deepEqual(parse(alg.join(" ")).moves, alg);
  assert.deepEqual(parse("(R BL')2").moves, ["R", "BL'", "R", "BL'"]);
  assert.equal(parse("R x").ok, false);
  assert.deepEqual(parse("Uw Uo").moves, ["u", "Uv"], "the names that people write are read too");
  assert.equal(parseScrambleInput("R BL").ok, false, "a cube has no BL face");

  // Three equal face turns, or four of T, do nothing.
  for (const text of ["R R", "R' R'", "R R R", "R2 R", "R2'", "BL BL'", "T T", "T T T", "T2 T2", "bl bl U"]) {
    const clean = cleanAlg(text, { puzzle: "fto" });
    assert.ok(kp.algToTransformation(clean).isIdentical(kp.algToTransformation(text)), `${text} -> ${clean}`);
  }
});

test('a view rotation turns about the same axis, and as far, as the move', async () => {
  for (const [id, order] of [["222", 4], ["fto", 3], ["pyram", 3], ["minx", 5]]) {
    const stickerDat = (await puzzles[KPUZZLES[id]].pg()).get3d({});
    const axesInfo = Object.fromEntries(stickerDat.axis.map(a => [
      a.quantumMove.family, { axis: { x: a.coordinates[0], y: a.coordinates[1], z: a.coordinates[2] }, order: a.order }
    ]));
    for (const { move } of getRotationMoves(id)) {
      const turn = rotationAxis({ stickerDat, axesInfo }, move);
      assert.ok(turn, `${id} ${move}`);
      let q = [0, 0, 0, 1];
      const n = move.startsWith("T") ? 4 : order;
      for (let i = 0; i < n; i++) q = turned(q, turn);
      assert.ok(Math.abs(Math.abs(q[3]) - 1) < 1e-9, `${id} ${move} returns after ${n} turns`);
    }
  }
  // x takes the front to the top.
  const { axis, angle } = rotationAxis({}, "x");
  assert.deepEqual(axis, [1, 0, 0]);
  assert.ok(angle < 0);
  assert.equal(rotationAxis({}, "Uv"), null);
});

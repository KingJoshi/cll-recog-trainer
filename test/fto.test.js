import test from 'node:test';
import assert from 'node:assert/strict';
import { Alg } from 'cubing/alg';
import { puzzles } from 'cubing/puzzles';
import { cleanAlg, countAlgMoves, parseScrambleInput } from '../src/algParser.js';
import { cameraFor, scrambleDisplayText } from '../src/cube/algPresentation.js';
import {
  FTO_FACES,
  FTO_ORIENTATIONS,
  applyFtoAlg,
  cleanFtoAlg,
  countFtoMoves,
  ftoAlgToCubing,
  invertFtoAlg,
  isFtoSolved
} from '../src/cube/ftoEngine.js';
import { renderFtoCaseSvg } from '../src/cube/ftoCaseSvg.js';
import { solveFtoCuboss } from '../src/cube/ftoCubossSolver.js';
import { resolveFtoAlg } from '../src/cube/ftoHolds.js';
import { verifyCustomAlgForCase } from '../src/cube/customAlgVerifier.js';
import {
  addCustomAlgForCase, formatCaseDisplayId, getCustomAlgsForCase, getSolveTargetsForPuzzle, getTrack, PUZZLES
} from '../src/data/algRegistry.js';
import { FTO_TRACKS, buildFtoCaseScramble, checkFtoAlgForCase } from '../src/data/ftoData.js';
import { BENCISCO_LESSONS, CUBOSS_LESSONS } from '../src/data/ftoTutorialData.js';
import { getActiveKeypadGroups } from '../src/features/practice/ftoKeypad.js';
import { renderFtoTutorialHtml, createFtoTutorialState, ensureFtoTutorialPlan } from '../src/features/study/ftoTutorialView.js';
import { getTimerDrillPresets } from '../src/ui/navScrambleOrchestrator.js';

const caseTracks = FTO_TRACKS.filter(track => track.cases.length);
const allCases = caseTracks.flatMap(track => track.cases);

// A text without a named hold is in the hold of the algorithm.
const startHold = a => (/^(?:\(U'?\) )?(?:\{|y)/.test(a.display) ? 'corner' : a.hold);

/** Repeatable random numbers. */
function randomFrom(seed) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}
function randomScramble(random, length = 28) {
  const out = [];
  while (out.length < length) {
    const face = FTO_FACES[Math.floor(random() * 8)];
    if (out.at(-1)?.replace("'", '') !== face) out.push(face + (random() < 0.5 ? "'" : ''));
  }
  return out.join(' ');
}

test('FTO engine agrees with cubing.js', async () => {
  const kpuzzle = await puzzles.fto.kpuzzle();
  const random = randomFrom(7);
  const tokens = [...FTO_FACES.flatMap(f => [f, `${f}'`, `${f}w`, `${f}s'`]), 'T', "T'", 'Uo', "Ro'"];
  const sequences = Array.from({ length: 60 }, () =>
    Array.from({ length: 5 }, () => tokens[Math.floor(random() * tokens.length)]).join(' '));
  // The number of repeats until nothing moves is the same in both models, for every sequence.
  const order = isDone => { let n = 1; while (!isDone(n)) n++; return n; };
  for (const seq of sequences) {
    const t = kpuzzle.algToTransformation(new Alg(ftoAlgToCubing(seq)));
    let theirs = t;
    const expected = order(n => { if (n > 1) theirs = theirs.applyTransformation(t); return theirs.isIdentityTransformation(); });
    let ours = applyFtoAlg(seq);
    const actual = order(n => { if (n > 1) ours = applyFtoAlg(seq, ours); return ours.every((v, i) => v === i); });
    assert.equal(actual, expected, seq);
  }
  assert.equal(FTO_ORIENTATIONS.length, 24);
});

test('every FTO algorithm does what its case says', () => {
  const ids = new Set();
  for (const c of allCases) {
    assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
    ids.add(c.id);
    assert.equal(c.algs.filter(a => a.isDefault).length, 1);
    for (const a of c.algs) {
      assert.ok(checkFtoAlgForCase(c, a.display, { hold: startHold(a) }).ok, `${c.id}: ${a.display}`);
      assert.ok(checkFtoAlgForCase(c, a.alg).ok, `${c.id}: the played turns do the same`);
      assert.equal(a.labels.length, a.alg.split(' ').length, `${c.id}: a label for each turn`);
    }
  }
  assert.ok(ids.size > 300);
});

test('FTO algorithms and setups are moves that cubing.js can play', async () => {
  const kpuzzle = await puzzles.fto.kpuzzle();
  for (const c of allCases) {
    assert.equal(cleanAlg(c.setup, { puzzle: 'fto' }), c.setup, `${c.id}: no turns to join in the setup`);
    for (const a of c.algs) {
      assert.equal(cleanAlg(a.alg, { puzzle: 'fto' }), a.alg, `${a.id}: no turns to join`);
      assert.equal(a.labels.length, a.alg.split(' ').length, `${a.id}: a label for each turn`);
    }
    for (const text of [c.setup, ...c.algs.map(a => a.alg)]) {
      assert.doesNotThrow(() => kpuzzle.algToTransformation(new Alg(text)), `${c.id}: ${text}`);
    }
  }
});

test('training scrambles keep the case solvable with its algorithm', () => {
  const random = randomFrom(3);
  for (const c of allCases) {
    for (let i = 0; i < 3; i++) {
      const setup = buildFtoCaseScramble(c, { random });
      assert.ok(checkFtoAlgForCase({ ...c, setup }, c.algs[0].alg).ok, `${c.id}: ${setup}`);
    }
    assert.equal(buildFtoCaseScramble(c, { allowAUF: false }), c.setup);
  }
});

test('every guide example ends solved', () => {
  const lessons = [...CUBOSS_LESSONS, ...BENCISCO_LESSONS];
  assert.equal(new Set(lessons.map(l => l.id)).size, lessons.length);
  for (const l of lessons) {
    assert.ok(!isFtoSolved(applyFtoAlg(l.setupBefore)), `${l.id} starts unsolved`);
    assert.ok(isFtoSolved(applyFtoAlg(`${l.setupBefore} ${l.moves}`)), l.id);
  }
});

test('the Cuboss walkthrough solves any scramble, one step after the other', () => {
  const random = randomFrom(11);
  for (const style of ['beginner', 'faster']) {
    for (let i = 0; i < 40; i++) {
      const scramble = randomScramble(random);
      const { steps, totalMoves } = solveFtoCuboss(scramble, { style });
      const last = steps.at(-1);
      assert.ok(isFtoSolved(applyFtoAlg(`${last.setupBefore} ${last.moves}`)), scramble);
      assert.equal(totalMoves, steps.reduce((sum, s) => sum + s.moveCount, 0));
      assert.ok(steps[0].setupBefore.startsWith(cleanAlg(scramble, { puzzle: 'fto' })));
      steps.slice(1).forEach((s, n) => {
        assert.ok(s.setupBefore.startsWith(`${steps[n].setupBefore} ${steps[n].moves}`.trim()), `step ${n + 2} continues step ${n + 1}`);
      });
    }
  }
  assert.doesNotThrow(() => solveFtoCuboss(''));
});

test('the walkthrough reports a wrong scramble and keeps the newest one', async () => {
  const state = createFtoTutorialState();
  state.activeTab = 'walkthrough';
  state.scramble = 'R U x2';
  await ensureFtoTutorialPlan(state);
  assert.match(state.error, /x2/);
  assert.match(renderFtoTutorialHtml(state, 'cuboss-guide'), /role="alert"/);

  state.scramble = "R U' BL";
  const old = ensureFtoTutorialPlan(state);
  state.scramble = "L U";
  await Promise.all([old, ensureFtoTutorialPlan(state)]);
  assert.ok(state.plan.steps[0].setupBefore.startsWith('L U'));
  assert.equal(state.error, '');

  for (const id of ['cuboss-guide', 'bencisco-guide']) {
    const html = renderFtoTutorialHtml(createFtoTutorialState(), id);
    assert.ok(!/undefined|NaN/.test(html), id);
    assert.match(html, /data-cube-hold="edge"/);
  }
});

test('FTO notation: holds, wide turns, slices and cancelling in thirds', () => {
  assert.equal(cleanFtoAlg("R R"), "R'");
  assert.equal(cleanAlg("R R", { puzzle: 'fto' }), "R'");
  assert.equal(cleanAlg("R R"), 'R2', 'cubes are unchanged');
  assert.deepEqual(parseScrambleInput("Rw Us' BL Ro T'", { puzzle: 'fto' }).moves, ['r', "2U'", 'BL', 'Rv', "T'"]);
  assert.equal(parseScrambleInput('R x', { puzzle: 'fto' }).ok, false);
  assert.equal(countAlgMoves("Ro R U' T", { puzzle: 'fto' }), 2);
  assert.equal(countFtoMoves("(U) {U,R}".replace(/\{.*\}/, '')), 1);
  assert.equal(scrambleDisplayText('fto', "T' Rv' r 2U"), "T' Ro' Rw Us");
  assert.equal(scrambleDisplayText('333', "Rw 2R"), 'Rw 2R');
  // An edge in front: the front face is the R face of the corner hold.
  assert.equal(resolveFtoAlg("F", { hold: 'edge' }).alg, 'R');
  assert.equal(resolveFtoAlg("{U,L} F").alg, 'L');
  assert.throws(() => resolveFtoAlg('R x'));
  assert.ok(isFtoSolved(applyFtoAlg(`R U' Rw ${invertFtoAlg("R U' Rw")}`)));
  assert.deepEqual(cameraFor('333'), { latitude: 35, longitude: 30 });
  assert.deepEqual(cameraFor('fto'), { latitude: 35, longitude: 0 });
  assert.deepEqual(cameraFor('fto', { hold: 'edge', cameraLongitude: 60 }), { latitude: 24, longitude: 60 });
});

test('custom FTO algorithms are checked, stored as entered and read back with their hold', async () => {
  const swap = getTrack('fto', 'cuboss').caseById.get('fto-cuboss-swap');
  const text = "{U,R} R U' Rs' U R' U' Rs U";
  const good = await verifyCustomAlgForCase('fto', 'cuboss', swap, `(${text})`.replace('({U,R}', '{U,R}').replace(/\)$/, ''));
  assert.equal(good.valid, true, good.reason);
  assert.equal((await verifyCustomAlgForCase('fto', 'cuboss', swap, "R U R'")).valid, false);
  assert.equal((await verifyCustomAlgForCase('fto', 'cuboss', swap, 'R q')).valid, false);
  assert.equal((await verifyCustomAlgForCase('fto', 'cuboss', swap, '')).valid, false);

  const store = new Map();
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  try {
    addCustomAlgForCase('fto', swap.id, { alg: good.normalizedAlg, startAuf: good.startAuf });
    const [custom] = getCustomAlgsForCase('fto', swap.id);
    assert.equal(custom.display, text);
    assert.equal(custom.hold, 'edge');
    assert.ok(checkFtoAlgForCase(swap, custom.display).ok);
  } finally {
    globalThis.localStorage = previous;
  }
});

test('FTO is in Learn and Train, with a target for each set', () => {
  assert.ok(!PUZZLES.fto.solveOnly);
  const targets = getSolveTargetsForPuzzle('fto').map(t => t.id);
  assert.deepEqual(targets, ['timer-drill', ...caseTracks.map(t => t.id), 'full'].sort((a, b) => targets.indexOf(a) - targets.indexOf(b)));
  for (const track of caseTracks) {
    assert.deepEqual([...new Set(track.cases.map(c => c.group))].sort(), [...track.groups].sort(), track.id);
  }
  assert.equal(formatCaseDisplayId('fto-l2c-3-07'), 'L2C 3.7');
  for (const preset of Object.values(getTimerDrillPresets('fto'))) {
    assert.ok(isFtoSolved(applyFtoAlg(preset.moves)), preset.id);
  }
});

test('the answer keys show only groups with an active case', () => {
  const track = getTrack('fto', 'l3t');
  const first = track.cases[0];
  const some = getActiveKeypadGroups(track, new Set([first.id]));
  assert.deepEqual(some.map(g => g.group), [first.group]);
  assert.ok(some[0].cases.some(c => c.id === first.id));
  assert.equal(getActiveKeypadGroups(track, new Set()).length, track.groups.length);
  assert.equal(getActiveKeypadGroups(track, null).flatMap(g => g.cases).length, track.cases.length);
});

test('FTO diagrams draw the front and the back, with something in full colour', () => {
  for (const c of allCases) {
    const svg = renderFtoCaseSvg(c);
    assert.ok(!/NaN|undefined/.test(svg), c.id);
    const stickers = svg.match(/<polygon [^>]*fill="#[^>]*>/g).filter(p => !p.includes('stroke'));
    assert.equal(stickers.filter(p => p.includes('fill="#')).length, 72, `${c.id}: all 72 stickers are visible`);
    assert.ok(stickers.some(p => !p.includes('opacity')), c.id);
  }
});

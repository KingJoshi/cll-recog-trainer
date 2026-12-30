import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makePuzzleBodyOpaque, opaquePuzzleBody } from '../scripts/opaque-puzzle-body.js';
import { currentPuzzleObject, patchTwistyPlayer } from '../src/cube/twistyPlayerPatch.js';

const chunks = new URL('../node_modules/cubing/dist/lib/cubing/chunks/', import.meta.url);
const source = fs.readdirSync(chunks)
  .filter(f => f.endsWith('.js'))
  .map(f => fs.readFileSync(new URL(f, chunks), 'utf8'))
  .filter(code => code.includes('createCubieFoundation('));

test('the installed cubing.js draws the 3x3 body in one place, and the build makes it opaque', () => {
  assert.equal(source.length, 1);
  const body = code => code.match(/blackTranslucentMesh = new \w+\(\{([^}]*)\}\)/)[1];
  assert.match(body(source[0]), /opacity/);
  assert.equal(body(makePuzzleBodyOpaque(source[0])).trim(), 'color: 0');
});

test('the build stops when it cannot make the body opaque', () => {
  assert.throws(() => makePuzzleBodyOpaque('class Cube3D { createCubieFoundation() {} }'), /see-through/);
  const plugin = opaquePuzzleBody();
  const errors = [];
  plugin.generateBundle.call({ error: m => errors.push(m) });
  assert.equal(errors.length, 1);
  assert.equal(plugin.transform('const other = 1', '/node_modules/cubing/x.js'), null);
  assert.ok(plugin.transform(source[0], '/node_modules/cubing/x.js').code);
  plugin.generateBundle.call({ error: m => errors.push(m) });
  assert.equal(errors.length, 1);
});

const scene = (id, strategy, object) => ({
  experimentalTwisty3DPuzzleWrapper: async () => ({
    puzzleLoader: { id }, visualizationStrategy: strategy, twisty3DPuzzle: async () => object
  })
});

test('the 3D object is the one on screen, also just after a change of puzzle', async () => {
  let shown = scene('2x2x2', 'PG3D', 'old');
  const player = {
    experimentalModel: {
      puzzleLoader: { get: async () => ({ id: '3x3x3' }) },
      visualizationStrategy: { get: async () => 'Cube3D' }
    },
    experimentalCurrentVantages: async () => [{ scene: shown }]
  };
  const pending = currentPuzzleObject(player);
  setTimeout(() => { shown = scene('3x3x3', 'Cube3D', 'new'); }, 60);
  assert.equal(await pending, 'new');

  shown = { experimentalTwisty3DPuzzleWrapper: () => new Promise(() => {}) };
  assert.equal(await currentPuzzleObject(player, { giveUpMs: 80 }), null);
  player.experimentalModel.visualizationStrategy.get = async () => '2D';
  assert.equal(await currentPuzzleObject(player), null);
});

test('a player that is not drawn yet is waited for, however long that takes', async () => {
  let draw;
  class Player {
    experimentalModel = {
      puzzleLoader: { get: async () => ({ id: 'fto' }) },
      visualizationStrategy: { get: async () => 'PG3D' }
    };
    experimentalCurrentVantages = async () => [{ scene: scene('fto', 'PG3D', 'fto') }];
    experimentalCurrentThreeJSPuzzleObject() { return new Promise(done => { draw = done; }); }
  }
  patchTwistyPlayer(Player);
  let result = null;
  const pending = new Player().experimentalCurrentThreeJSPuzzleObject().then(p => { result = p; });
  await new Promise(done => setTimeout(done, 20));
  assert.equal(result, null);
  draw('first');
  await pending;
  assert.equal(result, 'fto');
});

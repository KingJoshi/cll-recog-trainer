// Corrections to cubing.js' <twisty-player>, applied once for every 3D display.

const POLL_MS = 40;
const GIVE_UP_MS = 60000;
const wait = ms => new Promise(done => setTimeout(done, ms));

/**
 * The three.js object of the puzzle that a drawn `player` shows now, or null for a 2D view.
 *
 * cubing.js' own version keeps returning the first scene. A display that changes
 * between the 3x3 and another puzzle gets a new scene, so colors and view resets
 * then went to an object that was no longer on screen.
 */
export async function currentPuzzleObject(player, { giveUpMs = GIVE_UP_MS } = {}) {
  const model = player.experimentalModel;
  for (let waited = 0; waited <= giveUpMs; waited += POLL_MS) {
    const [loader, strategy] = await Promise.all([
      model.puzzleLoader.get(),
      model.visualizationStrategy.get()
    ]);
    if (!/3D$/.test(strategy)) return null;
    const [vantage] = await player.experimentalCurrentVantages();
    // A new scene has no puzzle at first, so do not wait on it alone.
    const shown = vantage?.scene && await Promise.race([
      vantage.scene.experimentalTwisty3DPuzzleWrapper(),
      wait(POLL_MS)
    ]);
    if (shown && shown.puzzleLoader.id === loader.id && shown.visualizationStrategy === strategy) {
      return shown.twisty3DPuzzle();
    }
    await wait(POLL_MS);
  }
  return null;
}

export function patchTwistyPlayer(TwistyPlayer) {
  if (!TwistyPlayer) return;
  const firstPuzzleObject = TwistyPlayer.prototype.experimentalCurrentThreeJSPuzzleObject;
  TwistyPlayer.prototype.experimentalCurrentThreeJSPuzzleObject = async function () {
    // A player draws nothing until it scrolls into view. This waits for that.
    await firstPuzzleObject.call(this);
    return currentPuzzleObject(this);
  };
  // This faded the whole puzzle in from 25% opacity for each scramble and puzzle.
  TwistyPlayer.prototype.flash = () => {};
}

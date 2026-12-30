// Shared lazy ScrambleDisplay loader (keeps dynamic import safe in Node unit tests without DOM globals)
import { patchTwistyPlayer } from './twistyPlayerPatch.js';

let ScrambleDisplayClass = null;

export async function loadScrambleDisplay() {
  if (!ScrambleDisplayClass && typeof window !== "undefined") {
    const mod = await import("scramble-display");
    patchTwistyPlayer(customElements.get("twisty-player"));
    ScrambleDisplayClass = mod.ScrambleDisplay;
  }
  return ScrambleDisplayClass;
}

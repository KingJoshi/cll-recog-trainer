// Shared lazy ScrambleDisplay loader (keeps dynamic import safe in Node unit tests without DOM globals)
let ScrambleDisplayClass = null;

export async function loadScrambleDisplay() {
  if (!ScrambleDisplayClass && typeof window !== "undefined") {
    const mod = await import("scramble-display");
    ScrambleDisplayClass = mod.ScrambleDisplay;
  }
  return ScrambleDisplayClass;
}

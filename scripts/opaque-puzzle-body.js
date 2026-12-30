// The body of a puzzle (the black space between its stickers) must be opaque:
// WCA rules do not allow a puzzle you can see through.
//
// cubing.js draws the 3x3 body with one module-private material at 30% opacity,
// and it has no option for that. Changing it on a running display is fragile: it
// depends on finding the right object at the right time, for each display, and it
// failed silently once. So the build replaces the material itself, which covers
// every display from its first frame. All other puzzles have an opaque body.

const SEE_THROUGH_BODY = /(\bvar blackTranslucentMesh = new \w+\(\{\s*color: 0),\s*opacity: 0?\.\d+,\s*transparent: true\s*(\}\);)/;

export function makePuzzleBodyOpaque(code) {
  if (!SEE_THROUGH_BODY.test(code)) {
    throw new Error(
      "cubing.js has changed how it draws the 3x3 body, so it could be see-through. Update scripts/opaque-puzzle-body.js."
    );
  }
  return code.replace(SEE_THROUGH_BODY, "$1 $2");
}

export function opaquePuzzleBody() {
  let done = false;
  return {
    name: "opaque-puzzle-body",
    transform(code, id) {
      if (!id.includes("/cubing/") || !code.includes("createCubieFoundation(")) return null;
      done = true;
      return { code: makePuzzleBodyOpaque(code), map: null };
    },
    generateBundle() {
      if (!done) this.error("The 3x3 body of cubing.js was not found. Update scripts/opaque-puzzle-body.js.");
    }
  };
}

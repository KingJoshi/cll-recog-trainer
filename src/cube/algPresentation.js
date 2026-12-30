// How an algorithm is shown and played for its puzzle.
// Cubes: the text is what is played. FTO: the text follows the hold of the algorithm, the moves for the 3D
// player are in the letters of the WCA hold, and the camera shows that hold.

import { cleanAlg, parseScrambleInput } from '../algParser.js';
import { ftoAlgToDisplay } from './ftoEngine.js';
import { ftoCameraLatitude } from './ftoHolds.js';

/** Algorithm text for people. */
export function algDisplayText(algObj) {
  return algObj?.display || algObj?.alg || '';
}

/** Scramble or setup text for people. */
export function scrambleDisplayText(puzzle, scramble) {
  return puzzle === 'fto' ? ftoAlgToDisplay(scramble) : (scramble || '');
}

/** Moves for the 3D player. */
export function playerMoves(puzzle, text) {
  const parsed = text ? parseScrambleInput(text, { puzzle }) : { ok: false };
  if (parsed.ok) return parsed.moves;
  return text ? cleanAlg(text, { puzzle }).split(/\s+/).filter(Boolean) : [];
}

/** Name of each played move, for step counters. */
export function algMoveLabels(algObj, moves) {
  return Array.isArray(algObj?.labels) && algObj.labels.length === moves.length ? algObj.labels : moves;
}

/** Camera angle at which a puzzle, or one of its algorithms, is best seen. */
export function cameraFor(puzzle, source = null, fallback = { latitude: 35, longitude: 30 }) {
  if (puzzle !== 'fto') {
    return { latitude: fallback.latitude, longitude: Number.isFinite(source?.cameraLongitude) ? source.cameraLongitude : fallback.longitude };
  }
  return {
    latitude: ftoCameraLatitude(source?.hold),
    longitude: Number.isFinite(source?.cameraLongitude) ? source.cameraLongitude : 0
  };
}

/**
 * Point the camera of a 3D player. A cube goes back to the angle that cubing.js picks for it ("auto"),
 * which also undoes dragging. The holds of an FTO have their own angles, so there "auto" must come first.
 */
export function placeCamera(player, puzzle, { latitude, longitude }, distance = 6) {
  if (!player) return;
  const auto = () => { try { player.experimentalModel?.twistySceneModel?.orbitCoordinatesRequest?.set?.("auto"); } catch {} };
  if (puzzle === 'fto') auto();
  try {
    player.cameraLatitude = latitude;
    player.cameraLongitude = longitude;
    player.cameraDistance = distance;
  } catch {}
  if (puzzle !== 'fto') auto();
}

// Turns the 3D puzzle of a display in space. The algorithm and its setup stay the
// same, and every "Reset view" control undoes it: they set this same rotation to zero.

import { Move } from 'cubing/alg';

const TURN_MS = 180;

const CUBE_AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Axis and angle of a rotation token for a three.js puzzle object, or null. */
export function rotationAxis(puzzle, token) {
  const move = new Move(token);
  if (CUBE_AXES[move.family]) {
    return { axis: CUBE_AXES[move.family], angle: -move.amount * Math.PI / 2 };
  }
  // PG3D puzzles know the axis of each of their moves.
  const turn = puzzle?.stickerDat?.unswizzle?.(move);
  const info = turn && puzzle.axesInfo?.[turn.family];
  if (!info) return null;
  const { x, y, z } = info.axis;
  return { axis: [x, y, z], angle: -turn.amount * 2 * Math.PI / info.order };
}

/** Quaternion [x, y, z, w] of a turn about a fixed axis after the rotation `q`. */
export function turned(q, { axis: [ax, ay, az], angle }) {
  const s = Math.sin(angle / 2) / Math.hypot(ax, ay, az);
  const [x, y, z, w] = [ax * s, ay * s, az * s, Math.cos(angle / 2)];
  const [qx, qy, qz, qw] = q;
  return [
    w * qx + x * qw + y * qz - z * qy,
    w * qy - x * qz + y * qw + z * qx,
    w * qz + x * qy - y * qx + z * qw,
    w * qw - x * qx - y * qy - z * qz
  ];
}

// The rotation each puzzle is turning to. Anything else that sets the
// orientation, such as "Reset view", ends the turn.
const turning = new WeakMap();
const read = p => [p.quaternion.x, p.quaternion.y, p.quaternion.z, p.quaternion.w];
const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

function show(p, q) {
  p.quaternion.set(...q);
  p.scheduleRenderCallback?.();
}

/** Rotate what `display` shows. Returns false when this puzzle has no such rotation. */
export async function rotateDisplay(display, token) {
  const p = await display?.player?.experimentalCurrentThreeJSPuzzleObject?.();
  const turn = p && rotationAxis(p, token);
  if (!turn) return false;

  const now = read(p);
  const active = turning.get(p);
  const from = active && same(active.shown, now) ? active.to : now;
  const state = { to: turned(from, turn), shown: now };
  turning.set(p, state);

  const animate = typeof requestAnimationFrame === "function" &&
    !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!animate) {
    show(p, state.to);
    turning.delete(p);
    return true;
  }

  // Normalized interpolation, on the short way round.
  const sign = now.reduce((sum, v, i) => sum + v * state.to[i], 0) < 0 ? -1 : 1;
  const start = performance.now();
  const step = time => {
    if (turning.get(p) !== state) return;
    if (!same(state.shown, read(p))) {
      turning.delete(p);
      return;
    }
    const t = Math.min(1, Math.max(0, (time - start) / TURN_MS));
    const k = t * t * (3 - 2 * t);
    const mixed = now.map((v, i) => v * (1 - k) + sign * state.to[i] * k);
    const length = Math.hypot(...mixed);
    show(p, t < 1 ? mixed.map(v => v / length) : state.to);
    if (t < 1) {
      state.shown = read(p);
      requestAnimationFrame(step);
    } else {
      turning.delete(p);
    }
  };
  requestAnimationFrame(step);
  return true;
}

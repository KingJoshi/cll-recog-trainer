// Solve Replay Viewer - Interactive 3D replay, scrubber timeline, move tape, and reconstruction
import { parseScrambleInput } from './algParser.js';
import { ensureSolveCfop, DEFAULT_PAUSE_THRESHOLD_MS } from './cfopAnalyzer.js';
import { ensureSolveTwoByTwo } from './twoByTwoAnalyzer.js';
import { applyColorsTo3DCube } from './caseVisualizer.js';
import { getSolveTime } from './services/solveStats.js';
import { ICON_PLAY, ICON_PAUSE, ICON_REPLAY } from './ui/transportIcons.js';
import { loadScrambleDisplay } from './cube/scrambleDisplayLoader.js';
const ROTATION_TOKEN_RE = /^[xyz][2']?$/i;

const HALF_SQRT2 = Math.SQRT1_2;
const VIEW_AXIS_QUATS = {
  "x":  [-HALF_SQRT2, 0, 0, HALF_SQRT2],
  "x'": [HALF_SQRT2, 0, 0, HALF_SQRT2],
  "x2": [1, 0, 0, 0],
  "y":  [0, -HALF_SQRT2, 0, HALF_SQRT2],
  "y'": [0, HALF_SQRT2, 0, HALF_SQRT2],
  "y2": [0, 1, 0, 0],
  "z":  [0, 0, -HALF_SQRT2, HALF_SQRT2],
  "z'": [0, 0, HALF_SQRT2, HALF_SQRT2],
  "z2": [0, 0, 1, 0]
};

/**
 * Premultiply a world-axis 90/180-degree rotation token onto [x, y, z, w].
 * Rotates the 3D puzzle object in screen/world space without changing sticker colors.
 */
export function multiplyViewQuaternion(curQuat = [0, 0, 0, 1], rotToken = "") {
  const base = Array.isArray(curQuat) && curQuat.length === 4 ? [...curQuat] : [0, 0, 0, 1];
  const tok = String(rotToken || "").trim().toLowerCase();
  const rq = VIEW_AXIS_QUATS[tok];
  if (!rq) return base;
  const [ax, ay, az, aw] = rq;
  const [bx, by, bz, bw] = base;
  const x = aw * bx + ax * bw + ay * bz - az * by;
  const y = aw * by - ax * bz + ay * bw + az * bx;
  const z = aw * bz + ax * by - ay * bx + az * bw;
  const w = aw * bw - ax * bx - ay * by - az * bz;
  const len = Math.hypot(x, y, z, w) || 1;
  return [x / len, y / len, z / len, w / len];
}

export function normalizeReplayMoves(rawMoves = []) {
  if (!Array.isArray(rawMoves)) return [];
  const out = [];
  for (let origIdx = 0; origIdx < rawMoves.length; origIdx++) {
    const m = rawMoves[origIdx];
    const tok = String(m?.move || "").trim();
    if (!tok || ROTATION_TOKEN_RE.test(tok)) continue;
    const tVal = typeof m?.t === "number" && Number.isFinite(m.t) ? m.t : null;
    let splitVal = typeof m?.split === "number" && Number.isFinite(m.split) ? m.split : 0;
    if (tVal != null) {
      if (out.length === 0) {
        splitVal = typeof m?.split === "number" && Number.isFinite(m.split) ? m.split : tVal;
      } else {
        const prevT = out[out.length - 1].t;
        if (typeof prevT === "number" && Number.isFinite(prevT)) {
          splitVal = Math.max(0, tVal - prevT);
        }
      }
    }
    out.push({
      ...m,
      move: tok,
      t: tVal != null ? tVal : 0,
      split: splitVal,
      origIdx
    });
  }
  return out;
}

export function buildReplayDisplaySequence(scramble = "", moves = [], viewRotations = []) {
  const rotTokens = Array.isArray(viewRotations)
    ? viewRotations.map(t => String(t || "").trim()).filter(Boolean)
    : [];
  const parsedScr = parseScrambleInput(scramble);
  const scrMoves = parsedScr.ok ? parsedScr.moves : [];
  const prefixCount = rotTokens.length + scrMoves.length;
  const faceMoveTokens = [];
  const moveIndexToDisplayIndex = [prefixCount];
  const moveList = Array.isArray(moves) ? moves : [];
  for (const m of moveList) {
    const tok = String(m?.move || "").trim();
    if (tok && !ROTATION_TOKEN_RE.test(tok)) {
      faceMoveTokens.push(tok);
    }
    moveIndexToDisplayIndex.push(prefixCount + faceMoveTokens.length);
  }
  return {
    viewRotTokens: rotTokens,
    scrMoves,
    faceMoveTokens,
    moveIndexToDisplayIndex,
    fullSequence: [...rotTokens, ...scrMoves, ...faceMoveTokens].join(" ")
  };
}

async function getScrambleDisplay() {
  return loadScrambleDisplay();
}

const REPLAY_MODAL_HTML = `
<div id="solveReplayModal" class="solve-modal-overlay replay-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="replayModalTitle" hidden>
  <div class="solve-modal-card replay-modal-card">
    <div class="solve-modal-header">
      <div class="solve-modal-title-wrap">
        <h3 id="replayModalTitle" class="solve-modal-title">Solve Replay</h3>
        <span id="replayModalTime" class="solve-modal-time">0.00s</span>
        <span id="replayModalMeta" class="replay-modal-meta">0 moves &middot; 0.00 TPS</span>
      </div>
      <button type="button" id="replayModalCloseBtn" class="solve-modal-close" aria-label="Close dialog">&times;</button>
    </div>

    <div class="replay-modal-body">
      <div class="replay-stage-wrap">
        <div id="replayCubeContainer" class="replay-cube-container"></div>
        <div class="replay-orient-bar" role="group" aria-label="Replay display orientation">
          <span class="replay-orient-label">View:</span>
          <button type="button" class="replay-orient-btn" data-replay-orient="x" title="Rotate view x (tilt top away)">x</button>
          <button type="button" class="replay-orient-btn" data-replay-orient="x'" title="Rotate view x' (tilt top toward)">x'</button>
          <button type="button" class="replay-orient-btn" data-replay-orient="y" title="Rotate view y (turn clockwise)">y</button>
          <button type="button" class="replay-orient-btn" data-replay-orient="y'" title="Rotate view y' (turn counter-clockwise)">y'</button>
          <button type="button" class="replay-orient-btn" data-replay-orient="z" title="Rotate view z (roll clockwise)">z</button>
          <button type="button" class="replay-orient-btn" data-replay-orient="z'" title="Rotate view z' (roll counter-clockwise)">z'</button>
          <button type="button" id="replayOrientResetBtn" class="replay-orient-btn replay-orient-reset" title="Reset cube orientation">Reset</button>
        </div>
      </div>

      <div class="replay-timeline-card">
        <div class="replay-scrubber-row">
          <input type="range" id="replayScrubber" class="replay-scrubber" min="0" max="0" value="0" step="1" aria-label="Solve timeline scrubber" />
        </div>
        <div class="replay-time-info-row">
          <span id="replayTimeDisplay" class="replay-time-display">0.00s / 0.00s</span>
          <span id="replayMoveCounter" class="replay-move-counter">Move 0 / 0</span>
          <span id="replayLiveTps" class="replay-live-tps">0.00 TPS</span>
        </div>
      </div>

      <div class="replay-controls-bar">
        <div class="replay-btn-group">
          <button type="button" id="replayBtnStart" class="btn btn-ctrl" data-tooltip="Jump to start (Home)" aria-label="Jump to start">
            <span class="ctrl-icon" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 16 16" fill="currentColor"><rect x="2" y="3.2" width="1.6" height="9.6" rx="0.5"/><polygon points="8.6,3.4 4.1,8 8.6,12.6"/><polygon points="13.8,3.4 9.3,8 13.8,12.6"/></svg></span>
          </button>
          <button type="button" id="replayBtnPrev" class="btn btn-ctrl" data-tooltip="Previous move (Left arrow)" aria-label="Previous move">
            <span class="ctrl-icon" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 16 16" fill="currentColor"><polygon points="9.8,3.2 4,8 9.8,12.8"/><rect x="10.8" y="3.2" width="1.8" height="9.6" rx="0.5"/></svg></span>
          </button>
          <button type="button" id="replayBtnPlay" class="btn btn-primary btn-play" data-tooltip="Play / Pause (Space)">
            <span id="replayPlayIcon" class="ctrl-icon" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 16 16" fill="currentColor"><polygon points="4.5,2.8 13.2,8 4.5,13.2"/></svg></span>
            <span id="replayPlayText">Play</span>
          </button>
          <button type="button" id="replayBtnNext" class="btn btn-ctrl" data-tooltip="Next move (Right arrow)" aria-label="Next move">
            <span class="ctrl-icon" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 16 16" fill="currentColor"><rect x="3.4" y="3.2" width="1.8" height="9.6" rx="0.5"/><polygon points="6.4,3.2 12.2,8 6.4,12.8"/></svg></span>
          </button>
          <button type="button" id="replayBtnEnd" class="btn btn-ctrl" data-tooltip="Jump to end (End)" aria-label="Jump to end">
            <span class="ctrl-icon" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 16 16" fill="currentColor"><polygon points="2.2,3.4 6.7,8 2.2,12.6"/><polygon points="7.4,3.4 11.9,8 7.4,12.6"/><rect x="12.4" y="3.2" width="1.6" height="9.6" rx="0.5"/></svg></span>
          </button>
        </div>

        <div class="replay-jump-group" role="group" aria-label="Quick jumps">
          <button type="button" id="replayBtnNextStep" class="btn btn-xs replay-jump-btn" title="Jump to next phase / step (S)">&#x23ED; Step</button>
          <button type="button" id="replayBtnNextPause" class="btn btn-xs replay-jump-btn" title="Jump to next long pause &ge;0.40s (P)">&#x23F8; Pause</button>
        </div>

        <div class="replay-speed-group" role="group" aria-label="Playback speed">
          <span class="replay-speed-label">Speed:</span>
          <button type="button" class="replay-speed-btn" data-speed="0.25">0.25x</button>
          <button type="button" class="replay-speed-btn" data-speed="0.5">0.5x</button>
          <button type="button" class="replay-speed-btn active" data-speed="1">1x</button>
          <button type="button" class="replay-speed-btn" data-speed="1.5">1.5x</button>
          <button type="button" class="replay-speed-btn" data-speed="2">2x</button>
        </div>
      </div>

      <div class="replay-tape-section">
        <div class="replay-tape-header">
          <span class="replay-tape-title">Move Reconstruction</span>
          <button type="button" id="replayCopyBtn" class="btn btn-xs">Copy Reconstruction</button>
        </div>
        <div id="replayMoveTape" class="replay-move-tape" role="list" aria-label="Solve moves timeline"></div>
      </div>
    </div>

    <div class="solve-modal-actions">
      <button type="button" id="replayModalReattemptBtn" class="btn btn-small">Reattempt Scramble</button>
      <button type="button" id="replayModalDismissBtn" class="btn btn-small">Close</button>
    </div>
  </div>
</div>`;

export function ensureReplayModalDom(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || !doc.body || typeof doc.createElement !== "function") return null;
  const existing = doc.getElementById?.("solveReplayModal");
  if (existing) return existing;
  const wrap = doc.createElement("div");
  wrap.innerHTML = REPLAY_MODAL_HTML.trim();
  const node = wrap.firstElementChild;
  if (node) doc.body.appendChild(node);
  return node || null;
}

export class SolveReplayViewer {
  constructor() {
    this.modal = null;
    this.cubeContainer = null;
    this.display = null;
    this.activeSolve = null;
    this.scramble = "";
    this.rawMoves = [];
    this.moves = []; // [{ move, t, split, origIdx }] (face turns only)
    this.viewQuat = [0, 0, 0, 1];
    this.stepBoundaries = [];
    this.pauseIndices = [];
    this.currentMoveIndex = 0;
    this.isPlaying = false;
    this.playbackSpeed = 1.0;
    this.playbackTimer = null;
    this.totalDurationMs = 0;
    this.scrambleMoveCount = 0;
    this.onReattemptCallback = null;
    this.getSimSpeed = null;
    this.onSetSimSpeed = null;
    this.getShowReflection = null;
    this.modalManager = null;
    this._mountGen = 0;
    this._mountPromise = null;
    this._copyTimerId = null;
    this._copyOrigText = null;

    // Bound handlers
    this.handleKeyDown = this.handleKeyDown.bind(this);
  }

  init(elements = {}, onReattempt = null, modalManager = null, speedOpts = {}) {
    const doc = typeof document !== "undefined" ? document : null;
    if (!elements.modal && doc) {
      ensureReplayModalDom(doc);
    }
    this.modal = elements.modal || doc?.getElementById("solveReplayModal") || null;
    this.cubeContainer = elements.cubeContainer || doc?.getElementById("replayCubeContainer") || null;
    this.titleEl = elements.titleEl || doc?.getElementById("replayModalTitle") || null;
    this.timeEl = elements.timeEl || doc?.getElementById("replayModalTime") || null;
    this.metaEl = elements.metaEl || doc?.getElementById("replayModalMeta") || null;
    this.scrubber = elements.scrubber || doc?.getElementById("replayScrubber") || null;
    this.timeDisplay = elements.timeDisplay || doc?.getElementById("replayTimeDisplay") || null;
    this.moveCounter = elements.moveCounter || doc?.getElementById("replayMoveCounter") || null;
    this.liveTps = elements.liveTps || doc?.getElementById("replayLiveTps") || null;
    this.moveTape = elements.moveTape || doc?.getElementById("replayMoveTape") || null;
    this.btnPlay = elements.btnPlay || doc?.getElementById("replayBtnPlay") || null;
    this.btnPrev = elements.btnPrev || doc?.getElementById("replayBtnPrev") || null;
    this.btnNext = elements.btnNext || doc?.getElementById("replayBtnNext") || null;
    this.btnStart = elements.btnStart || doc?.getElementById("replayBtnStart") || null;
    this.btnEnd = elements.btnEnd || doc?.getElementById("replayBtnEnd") || null;
    this.btnNextStep = elements.btnNextStep || doc?.getElementById("replayBtnNextStep") || null;
    this.btnNextPause = elements.btnNextPause || doc?.getElementById("replayBtnNextPause") || null;
    this.btnOrientReset = elements.btnOrientReset || doc?.getElementById("replayOrientResetBtn") || null;
    this.orientButtons = elements.orientButtons || (doc ? Array.from(doc.querySelectorAll(".replay-orient-btn[data-replay-orient]")) : []);
    this.btnCopy = elements.btnCopy || doc?.getElementById("replayCopyBtn") || null;
    this.btnReattempt = elements.btnReattempt || doc?.getElementById("replayModalReattemptBtn") || null;
    this.btnClose = elements.btnClose || doc?.getElementById("replayModalCloseBtn") || null;
    this.btnDismiss = elements.btnDismiss || doc?.getElementById("replayModalDismissBtn") || null;
    this.speedButtons = doc ? Array.from(doc.querySelectorAll(".replay-speed-btn")) : [];
    this.onReattemptCallback = onReattempt;
    this.getSimSpeed = typeof speedOpts.getSimSpeed === "function" ? speedOpts.getSimSpeed : null;
    this.onSetSimSpeed = typeof speedOpts.onSetSimSpeed === "function" ? speedOpts.onSetSimSpeed : null;
    this.getShowReflection = typeof speedOpts.getShowReflection === "function" ? speedOpts.getShowReflection : (() => true);
    this.modalManager = modalManager || elements.modalManager || null;

    if (this.getSimSpeed) {
      this.syncPlaybackSpeed(this.getSimSpeed());
    }
    this._bindControls();
  }

  syncPlaybackSpeed(spd) {
    const next = Number(spd);
    if (!Number.isFinite(next) || next <= 0) return;
    this.playbackSpeed = next;
    this.speedButtons.forEach(b => {
      const match = parseFloat(b.dataset.speed) === this.playbackSpeed;
      b.classList.toggle("active", match);
      b.setAttribute("aria-pressed", String(match));
    });
  }

  isOpen() {
    if (!this.modal) return false;
    if (this.modalManager) return this.modalManager.isOpen(this.modal);
    return !this.modal.hidden;
  }

  _bindControls() {
    if (this.btnPlay) {
      this.btnPlay.addEventListener("click", () => this.togglePlay());
    }
    if (this.btnPrev) {
      this.btnPrev.addEventListener("click", () => {
        this.pause();
        this.jumpToMove(this.currentMoveIndex - 1);
      });
    }
    if (this.btnNext) {
      this.btnNext.addEventListener("click", () => {
        this.pause();
        this.jumpToMove(this.currentMoveIndex + 1);
      });
    }
    if (this.btnStart) {
      this.btnStart.addEventListener("click", () => {
        this.pause();
        this.jumpToMove(0);
      });
    }
    if (this.btnEnd) {
      this.btnEnd.addEventListener("click", () => {
        this.pause();
        this.jumpToMove(this.moves.length);
      });
    }
    if (this.btnNextStep) {
      this.btnNextStep.addEventListener("click", () => {
        this.pause();
        this.jumpToNextStep();
      });
    }
    if (this.btnNextPause) {
      this.btnNextPause.addEventListener("click", () => {
        this.pause();
        this.jumpToNextPause();
      });
    }
    this.orientButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        const rot = btn.dataset.replayOrient;
        if (rot) this.rotateView(rot);
      });
    });
    if (this.btnOrientReset) {
      this.btnOrientReset.addEventListener("click", () => {
        this.resetViewOrientation();
      });
    }

    if (this.scrubber) {
      this.scrubber.addEventListener("input", (e) => {
        this.pause();
        const idx = parseInt(e.target.value, 10);
        if (!isNaN(idx)) {
          this.jumpToMove(idx);
        }
      });
    }

    this.speedButtons.forEach(btn => {
      btn.addEventListener("click", () => {
        const spd = parseFloat(btn.dataset.speed);
        if (!isNaN(spd) && spd > 0) {
          this.syncPlaybackSpeed(spd);
          this.onSetSimSpeed?.(spd);
        }
      });
    });

    if (this.btnCopy) {
      this.btnCopy.addEventListener("click", () => this.copyReconstruction());
    }

    if (this.btnReattempt) {
      this.btnReattempt.addEventListener("click", () => {
        if (this.activeSolve && this.onReattemptCallback) {
          const scr = this.activeSolve.scramble || this.scramble;
          this.close();
          this.onReattemptCallback(scr);
        }
      });
    }

    if (this.btnClose) {
      this.btnClose.addEventListener("click", () => this.close());
    }
    if (this.btnDismiss) {
      this.btnDismiss.addEventListener("click", () => this.close());
    }

    if (this.modal && !this.modalManager) {
      this.modal.addEventListener("click", (e) => {
        if (e.target === this.modal) this.close();
      });
    }
  }

  open(solve, title = "Solve Replay") {
    if (!solve || !this.modal) return;
    const gen = ++this._mountGen;
    this.activeSolve = solve;
    this.scramble = solve.scramble || "";
    this.rawMoves = Array.isArray(solve.moves) ? [...solve.moves] : [];
    this.moves = normalizeReplayMoves(this.rawMoves);
    this.viewQuat = [0, 0, 0, 1];
    this.currentMoveIndex = 0;
    this.isPlaying = false;
    this.syncPlaybackSpeed(this.getSimSpeed ? this.getSimSpeed() : this.playbackSpeed);
    this.totalDurationMs = solve.cubeMs || solve.rawMs || solve.ms || (this.moves.length > 0 ? this.moves[this.moves.length - 1].t : 0);

    // Update Header (effective penalty time for display, physical duration for TPS/scrubber)
    if (this.titleEl) this.titleEl.textContent = title;
    if (this.timeEl) {
      if (solve.penalty === "DNF") {
        this.timeEl.textContent = "DNF";
      } else {
        const effectiveMs = getSolveTime(solve);
        const displayMs = effectiveMs != null && Number.isFinite(effectiveMs) ? effectiveMs : this.totalDurationMs;
        const finalSec = (displayMs / 1000).toFixed(2);
        this.timeEl.textContent = solve.penalty === "+2" ? `${finalSec}s+` : `${finalSec}s`;
      }
    }
    const moveCount = this.moves.length;
    const tps = solve.tps || (moveCount > 0 && this.totalDurationMs > 0 ? (moveCount / (this.totalDurationMs / 1000)).toFixed(2) : "0.00");
    const smartTag = solve.smartCube ? ` · ᛒ ${solve.smartCube}` : "";
    if (this.metaEl) {
      this.metaEl.textContent = `${moveCount} moves (ETM) · ${tps} TPS${smartTag}`;
    }

    // Compute phase boundaries and pause markers for quick-jump & grouped tape
    this._computeNavigationMarkers();

    // Mount 3D cube
    const mountPromise = this._mountCube(solve.puzzle || "333", gen);
    this._mountPromise = mountPromise;

    // Build phase-grouped wrapping move grid
    this._renderMoveTape();

    // Reset scrubber
    if (this.scrubber) {
      this.scrubber.min = "0";
      this.scrubber.max = String(this.moves.length);
      this.scrubber.value = "0";
    }

    // Set play button state
    this._updatePlayButton();

    // Show modal via unified modalManager when available
    if (this.modalManager) {
      this.modalManager.open(this.modal, {
        initialFocus: this.btnPlay || this.btnClose,
        onClose: () => this._teardown()
      });
    } else {
      this.modal.hidden = false;
      if (typeof document !== "undefined") {
        if (document.body?.style) document.body.style.overflow = "hidden";
        document.body?.classList?.toggle?.("modal-open", true);
        if (document.documentElement?.style) document.documentElement.style.overflow = "hidden";
        document.documentElement?.classList?.toggle?.("modal-open", true);
      }
      if (typeof window !== "undefined") {
        window.addEventListener("keydown", this.handleKeyDown);
      }
    }

    // Sync UI counters immediately, then position mounted cube at start once ready
    this.jumpToMove(0);
    mountPromise.then(() => {
      if (this._mountPromise === mountPromise) this._mountPromise = null;
      if (gen === this._mountGen && this.activeSolve) {
        this.jumpToMove(this.currentMoveIndex);
      }
    }).catch(() => {});
  }

  _computeNavigationMarkers() {
    this.pauseIndices = [];
    for (let i = 0; i < this.moves.length; i++) {
      if ((this.moves[i]?.split || 0) >= DEFAULT_PAUSE_THRESHOLD_MS) {
        this.pauseIndices.push(i + 1);
      }
    }

    this.phaseSegments = [];
    this.stepBoundaries = [];

    const analysis = this.activeSolve
      ? (this.activeSolve.puzzle === "222"
          ? ensureSolveTwoByTwo(this.activeSolve)
          : ensureSolveCfop(this.activeSolve))
      : null;

    if (analysis && Array.isArray(analysis.steps) && analysis.steps.length > 0 && this.moves.length > 0) {
      const covered = new Set();
      for (const st of analysis.steps) {
        let firstFace = -1;
        let lastFace = -1;
        for (let fIdx = 0; fIdx < this.moves.length; fIdx++) {
          const origIdx = this.moves[fIdx]?.origIdx ?? fIdx;
          if (origIdx >= st.startMoveIdx && origIdx < st.endMoveIdx) {
            if (firstFace === -1) firstFace = fIdx;
            lastFace = fIdx;
            covered.add(fIdx);
          }
        }
        if (firstFace !== -1) {
          this.phaseSegments.push({ step: st, faceStart: firstFace, faceEnd: lastFace + 1 });
          this.stepBoundaries.push(firstFace + 1);
        }
      }

      // Include any trailing/uncovered face moves so nothing is omitted
      let curStart = -1;
      for (let fIdx = 0; fIdx <= this.moves.length; fIdx++) {
        const isUncovered = fIdx < this.moves.length && !covered.has(fIdx);
        if (isUncovered && curStart === -1) {
          curStart = fIdx;
        } else if (!isUncovered && curStart !== -1) {
          this.phaseSegments.push({
            step: { phase: "other", label: "Moves", caseId: "", ms: null },
            faceStart: curStart,
            faceEnd: fIdx
          });
          this.stepBoundaries.push(curStart + 1);
          curStart = -1;
        }
      }
    }

    this.stepBoundaries.sort((a, b) => a - b);

    if (this.btnNextStep) {
      this.btnNextStep.disabled = this.stepBoundaries.length === 0;
    }
    if (this.btnNextPause) {
      this.btnNextPause.disabled = this.pauseIndices.length === 0;
      this.btnNextPause.textContent = this.pauseIndices.length > 0
        ? `⏸ Pause (${this.pauseIndices.length})`
        : "⏸ Pause";
    }
  }

  _applyViewQuaternion() {
    const [qx, qy, qz, qw] = this.viewQuat || [0, 0, 0, 1];
    this.display?.player?.experimentalCurrentThreeJSPuzzleObject?.().then(p => {
      if (p?.quaternion) {
        p.quaternion.set(qx, qy, qz, qw);
        p.scheduleRenderCallback?.();
      }
    }).catch(() => {});
  }

  rotateView(rot) {
    const tok = String(rot || "").trim();
    if (!tok) return;
    this.pause();
    this.viewQuat = multiplyViewQuaternion(this.viewQuat, tok);
    this._applyViewQuaternion();
  }

  resetViewOrientation() {
    this.pause();
    this.viewQuat = [0, 0, 0, 1];
    this._applyViewQuaternion();
    if (this.display?.player) {
      try {
        this.display.player.cameraLatitude = 35;
        this.display.player.cameraLongitude = 30;
        this.display.player.cameraDistance = 6;
        this.display.player.experimentalModel?.twistySceneModel?.orbitCoordinatesRequest?.set("auto");
      } catch {}
    }
  }

  jumpToNextStep() {
    if (!this.stepBoundaries || this.stepBoundaries.length === 0) return;
    const next = this.stepBoundaries.find(idx => idx > this.currentMoveIndex);
    this.jumpToMove(next != null ? next : this.stepBoundaries[0]);
  }

  jumpToNextPause() {
    if (!this.pauseIndices || this.pauseIndices.length === 0) return;
    const next = this.pauseIndices.find(idx => idx > this.currentMoveIndex);
    this.jumpToMove(next != null ? next : this.pauseIndices[0]);
  }

  _teardown() {
    this._mountGen++;
    this._mountPromise = null;
    this.pause();
    if (this._copyTimerId) {
      clearTimeout(this._copyTimerId);
      this._copyTimerId = null;
    }
    if (this.btnCopy && this._copyOrigText != null) {
      this.btnCopy.textContent = this._copyOrigText;
      this._copyOrigText = null;
    }
    if (!this.modalManager) {
      if (this.modal) this.modal.hidden = true;
      if (typeof document !== "undefined") {
        if (document.body?.style) document.body.style.overflow = "";
        document.body?.classList?.toggle?.("modal-open", false);
        if (document.documentElement?.style) document.documentElement.style.overflow = "";
        document.documentElement?.classList?.toggle?.("modal-open", false);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", this.handleKeyDown);
      }
    }
    if (this.cubeContainer) {
      this.cubeContainer.innerHTML = "";
    }
    this.display = null;
    this.activeSolve = null;
    this._moveIndexToDisplayIndex = null;
  }

  close() {
    if (this.modalManager && this.modal && this.modalManager.isOpen(this.modal)) {
      this.modalManager.close(this.modal);
      return;
    }
    this._teardown();
  }

  async _mountCube(puzzle = "333", gen = this._mountGen) {
    if (!this.cubeContainer) return;
    this.cubeContainer.innerHTML = "";

    try {
      const SD = await getScrambleDisplay();
      if (!SD || gen !== this._mountGen || !this.activeSolve) return;
      const disp = new SD();
      disp.event = puzzle === "333oh" ? "333" : (puzzle || "333");
      disp.visualization = "3D";
      if (disp.player) {
        const showRefl = this.getShowReflection ? this.getShowReflection() : true;
        disp.player.hintFacelets = showRefl ? "floating" : "none";
      }

      // Strip gyro rotation tokens (hardware face turns are already in smart-cube WCA frame).
      const seqInfo = buildReplayDisplaySequence(this.scramble, this.moves);
      this.scrambleMoveCount = seqInfo.scrMoves.length;
      this._moveIndexToDisplayIndex = seqInfo.moveIndexToDisplayIndex;
      disp.scramble = seqInfo.fullSequence;

      if (gen !== this._mountGen || !this.cubeContainer) return;
      this.display = disp;
      this.cubeContainer.appendChild(disp);
      applyColorsTo3DCube(disp);
      this._applyViewQuaternion();
    } catch (e) {
      console.warn("Could not mount Replay ScrambleDisplay:", e);
    }
  }

  _renderMoveTape() {
    if (!this.moveTape) return;
    this.moveTape.innerHTML = "";

    if (this.moves.length === 0) {
      this.moveTape.innerHTML = `<span class="replay-empty-hint">No move-by-move data tracked for this solve.</span>`;
      return;
    }

    const startRow = document.createElement("div");
    startRow.className = "replay-tape-start-row";
    const startChip = document.createElement("button");
    startChip.type = "button";
    startChip.className = "replay-move-chip replay-start-chip active";
    startChip.dataset.index = "0";
    startChip.innerHTML = `<span class="chip-num">0</span><span class="chip-move">Start</span><span class="chip-split">0.00s</span>`;
    startChip.title = "Scramble setup · 0.00s";
    startChip.addEventListener("click", () => {
      this.pause();
      this.jumpToMove(0);
    });
    startRow.appendChild(startChip);
    this.moveTape.appendChild(startRow);

    const buildChip = (m, idx, stepObj = null) => {
      const chip = document.createElement("button");
      chip.type = "button";
      const isPause = (m.split || 0) >= DEFAULT_PAUSE_THRESHOLD_MS;
      const phaseClass = stepObj ? ` phase-${stepObj.phase}` : "";
      chip.className = `replay-move-chip${isPause ? " is-pause-move" : ""}${phaseClass}`;
      chip.dataset.index = String(idx + 1);
      const tSec = ((m.t || 0) / 1000).toFixed(2);
      const splitSec = ((m.split || 0) / 1000).toFixed(2);
      const numEl = document.createElement("span");
      numEl.className = "chip-num";
      numEl.textContent = String(idx + 1);
      const mvEl = document.createElement("span");
      mvEl.className = "chip-move";
      mvEl.textContent = m.move;
      chip.appendChild(numEl);
      chip.appendChild(mvEl);
      if (isPause) {
        const pauseEl = document.createElement("span");
        pauseEl.className = "chip-pause-badge";
        pauseEl.textContent = `⏸ +${splitSec}s`;
        chip.appendChild(pauseEl);
      }
      const phaseNote = stepObj ? ` [${stepObj.label}]` : "";
      const pauseNote = isPause ? " (PAUSE)" : "";
      chip.title = `Move ${idx + 1}${phaseNote}: ${m.move} at ${tSec}s (+${splitSec}s)${pauseNote}`;
      chip.addEventListener("click", () => {
        this.pause();
        this.jumpToMove(idx + 1);
      });
      return chip;
    };

    if (this.phaseSegments && this.phaseSegments.length > 0) {
      for (const seg of this.phaseSegments) {
        const { step, faceStart, faceEnd } = seg;
        const groupEl = document.createElement("div");
        groupEl.className = `replay-phase-group phase-${step.phase}`;
        groupEl.dataset.phaseStart = String(faceStart + 1);
        groupEl.dataset.phaseEnd = String(faceEnd);

        const hdrBtn = document.createElement("button");
        hdrBtn.type = "button";
        hdrBtn.className = "replay-phase-header";
        hdrBtn.title = `Jump to start of ${step.label} (Move ${faceStart + 1})`;
        const titleLeft = document.createElement("span");
        titleLeft.className = "replay-phase-title";
        const lblEl = document.createElement("strong");
        lblEl.textContent = step.label || step.phase;
        titleLeft.appendChild(lblEl);
        if (step.caseId && step.caseId !== "-") {
          const caseEl = document.createElement("span");
          caseEl.className = "replay-phase-case";
          caseEl.textContent = step.caseId;
          titleLeft.appendChild(caseEl);
        }
        const metaRight = document.createElement("span");
        metaRight.className = "replay-phase-meta";
        const segMovesCount = faceEnd - faceStart;
        const timePart = step.ms != null ? ` · ${(step.ms / 1000).toFixed(2)}s` : "";
        metaRight.textContent = `${segMovesCount}m${timePart}`;
        hdrBtn.appendChild(titleLeft);
        hdrBtn.appendChild(metaRight);
        hdrBtn.addEventListener("click", () => {
          this.pause();
          this.jumpToMove(faceStart + 1);
        });
        groupEl.appendChild(hdrBtn);

        const gridEl = document.createElement("div");
        gridEl.className = "replay-phase-moves";
        for (let idx = faceStart; idx < faceEnd; idx++) {
          gridEl.appendChild(buildChip(this.moves[idx], idx, step));
        }
        groupEl.appendChild(gridEl);
        this.moveTape.appendChild(groupEl);
      }
    } else {
      const gridEl = document.createElement("div");
      gridEl.className = "replay-phase-moves";
      this.moves.forEach((m, idx) => {
        gridEl.appendChild(buildChip(m, idx, null));
      });
      this.moveTape.appendChild(gridEl);
    }
  }

  async jumpToMove(targetIndex) {
    targetIndex = Math.max(0, Math.min(this.moves.length, targetIndex));
    this.currentMoveIndex = targetIndex;

    // Update scrubber value
    if (this.scrubber) {
      this.scrubber.value = String(targetIndex);
    }

    if (this._mountPromise) {
      const pendingMount = this._mountPromise;
      const mountGen = this._mountGen;
      try {
        await pendingMount;
      } catch {}
      if (mountGen !== this._mountGen || !this.activeSolve) return;
      targetIndex = this.currentMoveIndex;
    }

    // Update 3D cube player position
    if (this.display && this.display.player) {
      try {
        this.display.player.pause();
        const totalIndex = Array.isArray(this._moveIndexToDisplayIndex)
          ? (this._moveIndexToDisplayIndex[targetIndex] ?? this.scrambleMoveCount)
          : (this.scrambleMoveCount + targetIndex);
        const targetScrambleIdx = totalIndex - 1;

        if (targetScrambleIdx < 0) {
          this.display.player.controller?.jumpToStart?.({ flash: false }) || this.display.player.jumpToStart?.();
        } else {
          const indexer = await this.display.player.experimentalModel.indexer.get();
          if (indexer && this.activeSolve) {
            const endTimestamp = indexer.indexToMoveStartTimestamp(targetScrambleIdx) + indexer.moveDuration(targetScrambleIdx);
            this.display.player.experimentalModel.timestampRequest.set(endTimestamp);
          }
        }
        if (this.viewQuat && (this.viewQuat[0] !== 0 || this.viewQuat[1] !== 0 || this.viewQuat[2] !== 0 || this.viewQuat[3] !== 1)) {
          this._applyViewQuaternion();
        }
      } catch (err) {
        console.warn("Could not scrub replay player:", err);
      }
    }

    // Update info displays
    const currentMs = targetIndex === 0 ? 0 : (this.moves[targetIndex - 1]?.t || 0);
    const curSec = (currentMs / 1000).toFixed(2);
    const totalSec = (this.totalDurationMs / 1000).toFixed(2);

    if (this.timeDisplay) {
      this.timeDisplay.textContent = `${curSec}s / ${totalSec}s`;
    }
    if (this.moveCounter) {
      this.moveCounter.textContent = `Move ${targetIndex} / ${this.moves.length}`;
    }
    if (this.liveTps) {
      const tps = targetIndex > 0 && currentMs > 0 ? (targetIndex / (currentMs / 1000)).toFixed(2) : "0.00";
      this.liveTps.textContent = `${tps} TPS`;
    }

    // Highlight active chip and active phase group in move tape
    if (this.moveTape) {
      const chips = this.moveTape.querySelectorAll(".replay-move-chip");
      chips.forEach((c) => {
        const isActive = c.dataset.index === String(targetIndex);
        c.classList.toggle("active", isActive);
        if (isActive && typeof c.scrollIntoView === "function") {
          c.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
      const groups = this.moveTape.querySelectorAll?.(".replay-phase-group");
      if (groups) {
        groups.forEach((g) => {
          const pStart = Number(g.dataset?.phaseStart);
          const pEnd = Number(g.dataset?.phaseEnd);
          const inGroup = Number.isFinite(pStart) && Number.isFinite(pEnd)
            && targetIndex >= pStart && targetIndex <= pEnd;
          g.classList.toggle("is-active-phase", inGroup);
        });
      }
    }

    // If at end, pause
    if (targetIndex >= this.moves.length && this.isPlaying) {
      this.pause();
    }
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  play() {
    if (this.moves.length === 0) return;
    if (this._mountPromise) {
      const pendingMount = this._mountPromise;
      const mountGen = this._mountGen;
      pendingMount.then(() => {
        if (mountGen === this._mountGen && this.activeSolve) {
          this._startPlayback();
        }
      }).catch(() => {});
      return;
    }
    this._startPlayback();
  }

  _startPlayback() {
    if (this.moves.length === 0) return;
    if (this.currentMoveIndex >= this.moves.length) {
      this.jumpToMove(0);
    }

    this.isPlaying = true;
    this._updatePlayButton();
    this._scheduleNextStep();
  }

  _scheduleNextStep() {
    if (!this.isPlaying) return;
    if (this.currentMoveIndex >= this.moves.length) {
      this.pause();
      return;
    }

    const nextMove = this.moves[this.currentMoveIndex];
    const rawSplit = nextMove?.split || 250;
    // Scale real split time by playback speed, clamped to a reasonable min/max
    const delay = Math.max(20, Math.min(2500, Math.round(rawSplit / this.playbackSpeed)));

    clearTimeout(this.playbackTimer);
    this.playbackTimer = setTimeout(() => {
      if (!this.isPlaying) return;
      this.jumpToMove(this.currentMoveIndex + 1);
      if (this.currentMoveIndex < this.moves.length) {
        this._scheduleNextStep();
      } else {
        this.pause();
      }
    }, delay);
  }

  pause() {
    this.isPlaying = false;
    clearTimeout(this.playbackTimer);
    this._updatePlayButton();
  }

  _updatePlayButton() {
    if (typeof document === "undefined") return;
    const playIcon = document.getElementById("replayPlayIcon");
    const playText = document.getElementById("replayPlayText");
    const atEnd = this.moves.length > 0 && this.currentMoveIndex >= this.moves.length && !this.isPlaying;
    if (playIcon) playIcon.innerHTML = this.isPlaying ? ICON_PAUSE : (atEnd ? ICON_REPLAY : ICON_PLAY);
    if (playText) playText.textContent = this.isPlaying ? "Pause" : (atEnd ? "Replay" : "Play");
  }

  handleKeyDown(e) {
    if (!this.modal || this.modal.hidden) return;
    const tag = String(e.target?.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.code === "Space") {
      e.preventDefault();
      this.togglePlay();
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();
      this.pause();
      this.jumpToMove(this.currentMoveIndex - 1);
    } else if (e.code === "ArrowRight") {
      e.preventDefault();
      this.pause();
      this.jumpToMove(this.currentMoveIndex + 1);
    } else if (e.code === "Home") {
      e.preventDefault();
      this.pause();
      this.jumpToMove(0);
    } else if (e.code === "End") {
      e.preventDefault();
      this.pause();
      this.jumpToMove(this.moves.length);
    } else if (e.key === "s" || e.key === "S") {
      e.preventDefault();
      this.pause();
      this.jumpToNextStep();
    } else if (e.key === "p" || e.key === "P") {
      e.preventDefault();
      this.pause();
      this.jumpToNextPause();
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    }
  }

  copyReconstruction() {
    if (!this.activeSolve) return;
    const effectiveMs = getSolveTime(this.activeSolve);
    const displayTime = this.activeSolve.penalty === "DNF"
      ? "DNF"
      : `${(((effectiveMs != null && Number.isFinite(effectiveMs) ? effectiveMs : this.totalDurationMs)) / 1000).toFixed(2)}s${this.activeSolve.penalty === "+2" ? "+" : ""}`;
    const moveCount = this.moves.length;
    const tps = moveCount > 0 && this.totalDurationMs > 0 ? (moveCount / (this.totalDurationMs / 1000)).toFixed(2) : "0.00";

    let text = `Solve Time: ${displayTime}\n`;
    text += `Moves (ETM): ${moveCount} | TPS: ${tps}\n`;
    if (this.scramble) {
      text += `Scramble: ${this.scramble}\n`;
    }
    text += `\nReconstruction:\n`;
    this.moves.forEach((m, idx) => {
      const tSec = (m.t / 1000).toFixed(2);
      const splitSec = (m.split / 1000).toFixed(2);
      text += `${idx + 1}. ${m.move.padEnd(4)}  ${tSec}s (+${splitSec}s)\n`;
    });

    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => {
        if (this.btnCopy) {
          if (this._copyTimerId) {
            clearTimeout(this._copyTimerId);
          }
          if (this._copyOrigText == null) {
            this._copyOrigText = this.btnCopy.textContent;
          }
          this.btnCopy.textContent = "✓ Copied!";
          this._copyTimerId = setTimeout(() => {
            if (this.btnCopy && this._copyOrigText != null) {
              this.btnCopy.textContent = this._copyOrigText;
            }
            this._copyOrigText = null;
            this._copyTimerId = null;
          }, 1800);
        }
      }).catch(() => {});
    }
  }
}

// Global singleton instance
export const solveReplayViewer = new SolveReplayViewer();

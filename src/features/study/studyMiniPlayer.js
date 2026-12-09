// Study Detail / Hybrid 3D Mini-Player Controller

import { loadScrambleDisplay } from '../../cube/scrambleDisplayLoader.js';
import { renderCaseSvg, applyColorsTo3DCube } from '../../caseVisualizer.js';
import { parseScrambleInput, cleanAlg } from '../../algParser.js';
import { SIM_SPEED_OPTIONS } from '../../state/appStore.js';
import {
  ICON_PLAY,
  ICON_PAUSE,
  ICON_REPLAY
} from '../../ui/transportIcons.js';

export function createStudyMiniPlayer({
  getContainer,
  getCurrentPuzzle,
  getCurrentTrackId,
  getCurrentView,
  getSelectedCaseId,
  getPreviewAlgId,
  getRenderToken,
  getPreferredAlgObj,
  getSimSpeed,
  onSetSimSpeed,
  getShowReflection,
  onSyncPlaybackSpeed
} = {}) {
  let activeDisplay3d = null;
  let setupCount = 0;
  let algMoves = [];
  let combinedMoves = [];
  let moveCount = 0;
  let indexer = null;
  let pendingSeek = false;
  let loadGen = 0;
  let listenersEl = null;
  let mountedPuzzle = null;

  function getActiveDisplay3d() {
    return activeDisplay3d;
  }

  function setActiveDisplay3d(el) {
    activeDisplay3d = el || null;
  }

  function teardown() {
    loadGen++;
    pendingSeek = false;
    indexer = null;
    listenersEl = null;
    mountedPuzzle = null;
    setupCount = 0;
    algMoves = [];
    combinedMoves = [];
    moveCount = 0;
    if (activeDisplay3d) {
      try {
        activeDisplay3d.player?.pause?.();
        activeDisplay3d.remove?.();
      } catch {}
      activeDisplay3d = null;
    }
  }

  function syncSpeed(spd) {
    const container = getContainer?.();
    if (activeDisplay3d?.player) {
      try {
        activeDisplay3d.player.tempoScale = spd;
      } catch {}
    }
    const speedBtn = container?.querySelector?.('#studyMiniSpeedBtn');
    if (speedBtn) {
      speedBtn.textContent = `${spd}x`;
      speedBtn.setAttribute('aria-label', `Playback pace ${spd}x`);
    }
  }

  function updatePlayingUi(playing) {
    const playBtn = getContainer?.()?.querySelector?.('#studyMiniPlayBtn');
    if (!playBtn) return;
    const algTotal = algMoves.length;
    playBtn.disabled = algTotal === 0;
    playBtn.classList.toggle('is-playing', Boolean(playing));
    if (playing) {
      playBtn.innerHTML = ICON_PAUSE;
      if (playBtn.dataset) playBtn.dataset.playState = 'pause';
      playBtn.setAttribute('aria-label', 'Pause algorithm');
    } else if (algTotal > 0 && moveCount >= combinedMoves.length) {
      playBtn.innerHTML = ICON_REPLAY;
      if (playBtn.dataset) playBtn.dataset.playState = 'replay';
      playBtn.setAttribute('aria-label', 'Replay algorithm');
    } else {
      playBtn.innerHTML = ICON_PLAY;
      if (playBtn.dataset) playBtn.dataset.playState = 'play';
      playBtn.setAttribute('aria-label', 'Play algorithm');
    }
  }

  function updateProgress(nextMoveCount) {
    const container = getContainer?.();
    const total = combinedMoves.length;
    const algTotal = algMoves.length;
    const clamped = Math.max(setupCount, Math.min(total, Number(nextMoveCount) || 0));
    moveCount = clamped;

    const statusEl = container?.querySelector?.('#studyMiniStepStatus');
    const startBtn = container?.querySelector?.('#studyMiniStartBtn');
    const prevBtn = container?.querySelector?.('#studyMiniPrevBtn');
    const nextBtn = container?.querySelector?.('#studyMiniNextBtn');
    const endBtn = container?.querySelector?.('#studyMiniEndBtn');

    if (startBtn) startBtn.disabled = clamped <= setupCount || algTotal === 0;
    if (prevBtn) prevBtn.disabled = clamped <= setupCount || algTotal === 0;
    if (nextBtn) nextBtn.disabled = clamped >= total || algTotal === 0;
    if (endBtn) endBtn.disabled = clamped >= total || algTotal === 0;

    if (statusEl) {
      if (algTotal === 0) {
        statusEl.textContent = 'No algorithm moves';
      } else if (clamped >= total) {
        statusEl.textContent = `Solved! · ${algTotal} / ${algTotal} moves`;
      } else if (clamped <= setupCount) {
        statusEl.textContent = `Ready · ${algTotal} move${algTotal === 1 ? '' : 's'}`;
      } else {
        const algStep = clamped - setupCount;
        const mv = algMoves[algStep - 1] || '';
        statusEl.textContent = `Move ${algStep} / ${algTotal}${mv ? `: ${mv}` : ''}`;
      }
    }

    const playBtn = container?.querySelector?.('#studyMiniPlayBtn');
    if (playBtn && !playBtn.classList.contains('is-playing')) {
      updatePlayingUi(false);
    }
  }

  function seekWithIndexer(el, idx, targetCount) {
    const clamped = Math.max(setupCount, Math.min(combinedMoves.length, targetCount));
    if (clamped <= 0) {
      el.player.controller?.jumpToStart?.({ flash: false });
      updateProgress(0);
      return;
    }
    if (clamped >= combinedMoves.length) {
      el.player.controller?.jumpToEnd?.({ flash: false });
      updateProgress(combinedMoves.length);
      return;
    }
    const targetIdx = clamped - 1;
    const endTs = idx.indexToMoveStartTimestamp(targetIdx) + idx.moveDuration(targetIdx);
    el.player.experimentalModel.timestampRequest.set(endTs);
    updateProgress(clamped);
  }

  async function jumpToMoveCount(targetCount) {
    const el = activeDisplay3d;
    if (!el?.player) return;
    const clamped = Math.max(setupCount, Math.min(combinedMoves.length, targetCount));
    const lGen = loadGen;
    pendingSeek = true;
    try {
      el.player.pause();
      if (!indexer) {
        indexer = await el.player.experimentalModel.indexer.get();
      }
      if (lGen !== loadGen || activeDisplay3d !== el) return;
      seekWithIndexer(el, indexer, clamped);
    } catch {} finally {
      if (lGen === loadGen) pendingSeek = false;
    }
  }

  function attachListeners(el) {
    if (!el?.player?.experimentalModel || listenersEl === el) return;
    listenersEl = el;
    try {
      el.player.experimentalModel.indexer.addFreshListener((idx) => {
        if (activeDisplay3d === el) indexer = idx;
      });
      el.player.experimentalModel.detailedTimelineInfo.addFreshListener((info) => {
        if (activeDisplay3d !== el || pendingSeek || !indexer || combinedMoves.length === 0) return;
        try {
          if (info.atStart || info.timestamp <= 0) {
            if (setupCount > 0) {
              void jumpToMoveCount(setupCount);
            } else {
              updateProgress(0);
            }
            return;
          }
          if (info.atEnd) {
            updateProgress(combinedMoves.length);
            return;
          }
          const mIdx = indexer.timestampToIndex(info.timestamp);
          const nextCount = mIdx + 1;
          if (nextCount < setupCount) {
            void jumpToMoveCount(setupCount);
            return;
          }
          updateProgress(nextCount);
        } catch {}
      });
      el.player.experimentalModel.coarseTimelineInfo.addFreshListener((info) => {
        if (activeDisplay3d !== el) return;
        updatePlayingUi(Boolean(info.playing));
      });
    } catch {}
  }

  function bindControls() {
    const container = getContainer?.();
    const startBtn = container?.querySelector?.('#studyMiniStartBtn');
    const prevBtn = container?.querySelector?.('#studyMiniPrevBtn');
    const playBtn = container?.querySelector?.('#studyMiniPlayBtn');
    const nextBtn = container?.querySelector?.('#studyMiniNextBtn');
    const endBtn = container?.querySelector?.('#studyMiniEndBtn');
    const speedBtn = container?.querySelector?.('#studyMiniSpeedBtn');

    if (startBtn) startBtn.onclick = () => void jumpToMoveCount(setupCount);
    if (prevBtn) {
      prevBtn.onclick = () => {
        const el = activeDisplay3d;
        if (!el?.player?.controller || moveCount <= setupCount) return;
        if (moveCount <= setupCount + 1) {
          void jumpToMoveCount(setupCount);
          return;
        }
        try {
          el.player.pause();
          el.player.controller.animationController.play({ direction: -1, untilBoundary: "move" });
        } catch {}
      };
    }
    if (playBtn) {
      playBtn.onclick = () => {
        const el = activeDisplay3d;
        if (!el?.player?.controller || algMoves.length === 0) return;
        if (moveCount >= combinedMoves.length || moveCount < setupCount) {
          void jumpToMoveCount(setupCount).then(() => {
            setTimeout(() => { try { activeDisplay3d?.player?.play?.(); } catch {} }, 40);
          });
          return;
        }
        try { el.player.controller.togglePlay(); } catch {}
      };
    }
    if (nextBtn) {
      nextBtn.onclick = () => {
        const el = activeDisplay3d;
        if (!el?.player?.controller || moveCount >= combinedMoves.length) return;
        try {
          el.player.pause();
          el.player.controller.animationController.play({ direction: 1, untilBoundary: "move" });
        } catch {}
      };
    }
    if (endBtn) endBtn.onclick = () => void jumpToMoveCount(combinedMoves.length);
    if (speedBtn) {
      speedBtn.onclick = () => {
        const current = Number(getSimSpeed ? getSimSpeed() : 1) || 1;
        const idx = SIM_SPEED_OPTIONS.indexOf(current);
        const next = SIM_SPEED_OPTIONS[(idx + 1) % SIM_SPEED_OPTIONS.length];
        onSyncPlaybackSpeed?.(next);
        onSetSimSpeed?.(next);
      };
    }
  }

  function applyReflection() {
    const el = activeDisplay3d;
    if (!el) return;
    const showRefl = getShowReflection ? getShowReflection() : true;
    const modeVal = showRefl ? "floating" : "none";
    try {
      el.hintFacelets = modeVal;
      if (el.player) {
        el.player.hintFacelets = modeVal;
        el.player.experimentalCurrentThreeJSPuzzleObject?.().then(p => {
          if (p && typeof p.updateMaterialArrays === "function") {
            p.updateMaterialArrays();
            p.scheduleRenderCallback?.();
          }
          applyColorsTo3DCube(el);
        }).catch(() => {});
      }
    } catch (err) {
      console.warn("Could not update study 3D reflection facelets:", err);
    }
  }

  async function populateDetailVisuals(track, c, token = getRenderToken?.()) {
    const container = getContainer?.();
    const puzzle = getCurrentPuzzle?.();
    const trackId = getCurrentTrackId?.();
    const { algs, preferredAlg } = getPreferredAlgObj(track, c);
    const previewId = getPreviewAlgId?.();
    const activeAlg = algs.find(a => a.id === previewId) || preferredAlg || algs[0];
    const startAuf = activeAlg?.startAuf || "";
    const baseSetup = activeAlg?.mirroredSetup || c.setup || c.scramble || "";
    const setupWithAuf = `${baseSetup}${startAuf ? ' ' + startAuf : ''}`.trim();

    // 1. 2D Recognition Diagram (reflects exact starting AUF for the previewed alg)
    const diagramEl = container?.querySelector?.('#studyDetailDiagram');
    if (diagramEl) {
      try {
        const diagramSetup = `${c.setup || c.scramble || ''}${startAuf ? ' ' + startAuf : ''}`.trim();
        const previewCase = startAuf
          ? { ...c, id: `${c.id}__auf_${startAuf.replace(/'/g, 'p').replace(/[^a-zA-Z0-9]/g, '_')}`, setup: diagramSetup }
          : c;
        const svg = await renderCaseSvg(puzzle, trackId, previewCase);
        const curView = getCurrentView?.();
        if (
          token === getRenderToken?.() &&
          getCurrentPuzzle?.() === puzzle &&
          getCurrentTrackId?.() === trackId &&
          (curView === 'detail' || curView === 'hybrid') &&
          getSelectedCaseId?.() === c.id
        ) {
          diagramEl.innerHTML = svg;
        }
      } catch (err) {
        console.error("Failed to render detail diagram:", err);
      }
    }

    if (token !== getRenderToken?.()) return;

    // 2. 3D ScrambleDisplay Flashcard with Inline Mini Playback
    const wrapEl = container?.querySelector?.('#studyDetail3dWrap');
    if (wrapEl) {
      const normEvent = puzzle === "333oh" ? "333" : puzzle;
      const needsZ2 = ["lbl", "cll", "ortega", "eg1", "eg2", "f2l", "oll", "pll", "coll", "cmll", "wv", "parity"].includes(trackId);
      const rawSetup = (needsZ2 && setupWithAuf && !/^z2\b/i.test(setupWithAuf) ? `z2 ${setupWithAuf}` : setupWithAuf).trim();
      const parsedSetup = rawSetup ? parseScrambleInput(rawSetup) : { ok: false };
      const nextSetupMoves = parsedSetup.ok ? parsedSetup.moves : (cleanAlg(rawSetup) ? cleanAlg(rawSetup).split(/\s+/).filter(Boolean) : []);
      const cleanSolution = cleanAlg(activeAlg?.alg || "");
      const parsedAlg = cleanSolution ? parseScrambleInput(cleanSolution) : { ok: false };
      const nextAlgMoves = parsedAlg.ok ? parsedAlg.moves : (cleanSolution ? cleanSolution.split(/\s+/).filter(Boolean) : []);
      const nextCombinedMoves = [...nextSetupMoves, ...nextAlgMoves];

      const lGen = ++loadGen;
      setupCount = nextSetupMoves.length;
      algMoves = nextAlgMoves;
      combinedMoves = nextCombinedMoves;
      moveCount = nextSetupMoves.length;
      updateProgress(nextSetupMoves.length);
      updatePlayingUi(false);

      const camLng = Number.isFinite(c?.cameraLongitude) ? c.cameraLongitude : 30;
      const canReuse = Boolean(
        activeDisplay3d &&
        wrapEl.contains(activeDisplay3d) &&
        mountedPuzzle === normEvent
      );

      try {
        let el = activeDisplay3d;
        const spd = Number(getSimSpeed ? getSimSpeed() : 1) || 1;
        if (!canReuse) {
          wrapEl.innerHTML = '';
          const SD = await loadScrambleDisplay();
          if (!SD || token !== getRenderToken?.() || lGen !== loadGen) return;
          el = new SD();
          el.event = normEvent;
          el.visualization = "3D";
          const showRefl = getShowReflection ? getShowReflection() : true;
          el.hintFacelets = showRefl ? "floating" : "none";
          el.cameraLatitude = 35;
          el.cameraLongitude = camLng;
          el.scramble = nextCombinedMoves.join(' ');
          if (el.player) {
            el.player.tempoScale = spd;
            el.player.cameraLatitude = 35;
            el.player.cameraLongitude = camLng;
          }
          wrapEl.appendChild(el);
          activeDisplay3d = el;
          mountedPuzzle = normEvent;
          indexer = null;
        } else {
          el.player?.pause?.();
          indexer = null;
          el.scramble = nextCombinedMoves.join(' ');
          if (el.player) {
            el.player.tempoScale = spd;
            el.player.cameraLatitude = 35;
            el.player.cameraLongitude = camLng;
          }
        }

        applyReflection();
        applyColorsTo3DCube(el);
        onSyncPlaybackSpeed?.(spd);
        attachListeners(el);
        bindControls();

        const resetBtn = container?.querySelector?.('#studyReset3dBtn');
        if (resetBtn) {
          resetBtn.onclick = async () => {
            if (!activeDisplay3d || !activeDisplay3d.player) return;
            try {
              const p = await activeDisplay3d.player.experimentalCurrentThreeJSPuzzleObject?.();
              if (p) {
                p.quaternion.set(0, 0, 0, 1);
                p.rotation.set(0, 0, 0);
                p.scheduleRenderCallback?.();
              }
            } catch {}
            try {
              activeDisplay3d.player.cameraLatitude = 35;
              activeDisplay3d.player.cameraLongitude = camLng;
              activeDisplay3d.player.cameraDistance = 6;
            } catch {}
            try {
              if (activeDisplay3d.player.experimentalModel?.twistySceneModel?.orbitCoordinatesRequest) {
                activeDisplay3d.player.experimentalModel.twistySceneModel.orbitCoordinatesRequest.set("auto");
              }
            } catch {}
          };
        }

        if (el?.player?.experimentalModel?.indexer) {
          pendingSeek = true;
          try {
            const idx = await el.player.experimentalModel.indexer.get();
            if (token !== getRenderToken?.() || lGen !== loadGen) return;
            indexer = idx;
            seekWithIndexer(el, idx, nextSetupMoves.length);
          } catch {} finally {
            if (lGen === loadGen) pendingSeek = false;
          }
        }
      } catch (err) {
        console.error("Failed to mount 3D ScrambleDisplay:", err);
        wrapEl.innerHTML = `<span class="study-visual-loading">3D view unavailable</span>`;
      }
    }
  }

  return {
    getActiveDisplay3d,
    setActiveDisplay3d,
    getSetupCount: () => setupCount,
    setSetupCount: (v) => { setupCount = Number(v) || 0; },
    getAlgMoves: () => algMoves,
    setAlgMoves: (v) => { algMoves = Array.isArray(v) ? v : []; },
    getCombinedMoves: () => combinedMoves,
    setCombinedMoves: (v) => { combinedMoves = Array.isArray(v) ? v : []; },
    updateProgress,
    teardown,
    syncSpeed,
    applyReflection,
    populateDetailVisuals
  };
}

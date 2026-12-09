// Live 3D Player Controllers inside 1st Layer (Explorer Single Player & 6-Card Grid LRU Mounter)

import { renderFirstLayer3dSvg } from '../../cube/firstLayer3dSvg.js';
import { applyColorsTo3DCube } from '../../caseVisualizer.js';
import { SIM_SPEED_OPTIONS } from '../../state/appStore.js';
import {
  ICON_PLAY,
  ICON_PAUSE,
  ICON_REPLAY
} from '../../ui/transportIcons.js';
import {
  getFlbScrambleDisplay,
  getCasePrimaryMoves,
  getExplorerPool,
  parseSetupAndAlg,
  resetDisplayCamera,
  seekPlayerWithIndexer
} from './firstLayerSvgDiagrams.js';
import {
  teardownFirstFace3d,
  syncFirstFaceSpeed
} from './firstFaceStudyView.js';

const MAX_MOUNTED_GRID_3D = 6;

const flbMini = {
  container: null,
  displayEl: null,
  indexer: null,
  setupCount: 0,
  algMoves: [],
  combinedMoves: [],
  moveCount: 0,
  pendingSeek: false,
  loadGen: 0,
  listenersEl: null,
  getSimSpeed: () => 1,
  onSetSimSpeed: null,
  getShowReflection: () => true
};

const flbGrid3d = {
  container: null,
  observer: null,
  cards: new Map(), // id -> entry
  lru: [],
  activePlayingId: null,
  gen: 0,
  getSimSpeed: () => 1,
  getShowReflection: () => true
};

export function getGridCardAlgMode(caseId) {
  return flbGrid3d.cards.get(caseId)?.algMode || null;
}

export function teardownGrid3d() {
  flbGrid3d.gen++;
  flbGrid3d.activePlayingId = null;
  if (flbGrid3d.observer) {
    try { flbGrid3d.observer.disconnect(); } catch {}
    flbGrid3d.observer = null;
  }
  for (const entry of flbGrid3d.cards.values()) {
    entry.loadGen++;
    entry.pendingSeek = false;
    entry.wrapEl?.removeAttribute?.('data-card-mounted');
    if (entry.displayEl) {
      try {
        entry.displayEl.player?.pause?.();
        entry.displayEl.remove?.();
      } catch {}
      entry.displayEl = null;
    }
  }
  flbGrid3d.cards.clear();
  flbGrid3d.lru = [];
  flbGrid3d.container = null;
}

export function teardownFirstLayerExplorer3d() {
  teardownFirstFace3d();
  teardownGrid3d();
  flbMini.loadGen++;
  flbMini.pendingSeek = false;
  flbMini.indexer = null;
  flbMini.listenersEl = null;
  flbMini.setupCount = 0;
  flbMini.algMoves = [];
  flbMini.combinedMoves = [];
  flbMini.moveCount = 0;
  if (flbMini.displayEl) {
    try {
      flbMini.displayEl.player?.pause?.();
      flbMini.displayEl.remove?.();
    } catch {}
    flbMini.displayEl = null;
  }
  flbMini.container = null;
}

export function syncFirstLayerExplorerSpeed(spd) {
  const next = Number(spd);
  if (!Number.isFinite(next) || next <= 0) return;
  if (flbMini.displayEl?.player) {
    try {
      flbMini.displayEl.player.tempoScale = next;
    } catch {}
  }
  const speedBtn = flbMini.container?.querySelector?.('#flbMiniSpeedBtn');
  if (speedBtn) {
    speedBtn.textContent = `${next}x`;
    speedBtn.setAttribute('aria-label', `Playback pace ${next}x`);
  }
  for (const entry of flbGrid3d.cards.values()) {
    if (entry.displayEl?.player) {
      try {
        entry.displayEl.player.tempoScale = next;
      } catch {}
    }
  }
  syncFirstFaceSpeed(next);
}

function updateFlbMiniPlayingUi(playing) {
  const playBtn = flbMini.container?.querySelector?.('#flbMiniPlayBtn');
  if (!playBtn) return;
  const algTotal = flbMini.algMoves.length;
  playBtn.disabled = algTotal === 0;
  playBtn.classList.toggle('is-playing', Boolean(playing));
  if (playing) {
    playBtn.innerHTML = ICON_PAUSE;
    if (playBtn.dataset) playBtn.dataset.playState = 'pause';
    playBtn.setAttribute('aria-label', 'Pause solution');
  } else if (algTotal > 0 && flbMini.moveCount >= flbMini.combinedMoves.length) {
    playBtn.innerHTML = ICON_REPLAY;
    if (playBtn.dataset) playBtn.dataset.playState = 'replay';
    playBtn.setAttribute('aria-label', 'Replay solution');
  } else {
    playBtn.innerHTML = ICON_PLAY;
    if (playBtn.dataset) playBtn.dataset.playState = 'play';
    playBtn.setAttribute('aria-label', 'Play solution');
  }
}

function updateFlbMiniProgress(moveCount) {
  const setupCount = flbMini.setupCount;
  const total = flbMini.combinedMoves.length;
  const algTotal = flbMini.algMoves.length;
  const clamped = Math.max(setupCount, Math.min(total, Number(moveCount) || 0));
  flbMini.moveCount = clamped;

  const statusEl = flbMini.container?.querySelector?.('#flbMiniStepStatus');
  const startBtn = flbMini.container?.querySelector?.('#flbMiniStartBtn');
  const prevBtn = flbMini.container?.querySelector?.('#flbMiniPrevBtn');
  const nextBtn = flbMini.container?.querySelector?.('#flbMiniNextBtn');
  const endBtn = flbMini.container?.querySelector?.('#flbMiniEndBtn');

  if (startBtn) startBtn.disabled = clamped <= setupCount || algTotal === 0;
  if (prevBtn) prevBtn.disabled = clamped <= setupCount || algTotal === 0;
  if (nextBtn) nextBtn.disabled = clamped >= total || algTotal === 0;
  if (endBtn) endBtn.disabled = clamped >= total || algTotal === 0;

  if (statusEl) {
    if (algTotal === 0) {
      statusEl.textContent = 'No moves';
    } else if (clamped >= total) {
      statusEl.textContent = `Solved! · ${algTotal} / ${algTotal} moves`;
    } else if (clamped <= setupCount) {
      statusEl.textContent = `Ready · ${algTotal} move${algTotal === 1 ? '' : 's'}`;
    } else {
      const algStep = clamped - setupCount;
      const mv = flbMini.algMoves[algStep - 1] || '';
      statusEl.textContent = `Move ${algStep} / ${algTotal}${mv ? `: ${mv}` : ''}`;
    }
  }

  const playBtn = flbMini.container?.querySelector?.('#flbMiniPlayBtn');
  if (playBtn && !playBtn.classList.contains('is-playing')) {
    updateFlbMiniPlayingUi(false);
  }
}

function seekFlbWithIndexer(el, idx, targetCount) {
  const next = seekPlayerWithIndexer(el, idx, flbMini.setupCount, flbMini.combinedMoves.length, targetCount);
  updateFlbMiniProgress(next);
}

async function jumpFlbMiniToMoveCount(targetCount) {
  const el = flbMini.displayEl;
  if (!el?.player) return;
  const lGen = flbMini.loadGen;
  flbMini.pendingSeek = true;
  try {
    el.player.pause();
    if (!flbMini.indexer) {
      flbMini.indexer = await el.player.experimentalModel.indexer.get();
    }
    if (lGen !== flbMini.loadGen || flbMini.displayEl !== el) return;
    seekFlbWithIndexer(el, flbMini.indexer, targetCount);
  } catch {} finally {
    if (lGen === flbMini.loadGen) flbMini.pendingSeek = false;
  }
}

function attachFlbMiniListeners(el) {
  if (!el?.player?.experimentalModel || flbMini.listenersEl === el) return;
  flbMini.listenersEl = el;
  try {
    el.player.experimentalModel.indexer.addFreshListener((idx) => {
      if (flbMini.displayEl === el) flbMini.indexer = idx;
    });
    el.player.experimentalModel.detailedTimelineInfo.addFreshListener((info) => {
      if (flbMini.displayEl !== el || flbMini.pendingSeek || !flbMini.indexer || flbMini.combinedMoves.length === 0) return;
      try {
        if (info.atStart || info.timestamp <= 0) {
          if (flbMini.setupCount > 0) void jumpFlbMiniToMoveCount(flbMini.setupCount);
          else updateFlbMiniProgress(0);
          return;
        }
        if (info.atEnd) {
          updateFlbMiniProgress(flbMini.combinedMoves.length);
          return;
        }
        const mIdx = flbMini.indexer.timestampToIndex(info.timestamp);
        const nextCount = mIdx + 1;
        if (nextCount < flbMini.setupCount) {
          void jumpFlbMiniToMoveCount(flbMini.setupCount);
          return;
        }
        updateFlbMiniProgress(nextCount);
      } catch {}
    });
    el.player.experimentalModel.coarseTimelineInfo.addFreshListener((info) => {
      if (flbMini.displayEl !== el) return;
      updateFlbMiniPlayingUi(Boolean(info.playing));
    });
  } catch {}
}

function bindFlbMiniControls(container) {
  const startBtn = container?.querySelector?.('#flbMiniStartBtn');
  const prevBtn = container?.querySelector?.('#flbMiniPrevBtn');
  const playBtn = container?.querySelector?.('#flbMiniPlayBtn');
  const nextBtn = container?.querySelector?.('#flbMiniNextBtn');
  const endBtn = container?.querySelector?.('#flbMiniEndBtn');
  const speedBtn = container?.querySelector?.('#flbMiniSpeedBtn');
  const resetBtn = container?.querySelector?.('#flbReset3dBtn');

  if (startBtn) startBtn.onclick = () => void jumpFlbMiniToMoveCount(flbMini.setupCount);
  if (prevBtn) {
    prevBtn.onclick = () => {
      const el = flbMini.displayEl;
      if (!el?.player?.controller || flbMini.moveCount <= flbMini.setupCount) return;
      if (flbMini.moveCount <= flbMini.setupCount + 1) {
        void jumpFlbMiniToMoveCount(flbMini.setupCount);
        return;
      }
      try {
        el.player.pause();
        el.player.controller.animationController.play({ direction: -1, untilBoundary: 'move' });
      } catch {}
    };
  }
  if (playBtn) {
    playBtn.onclick = () => {
      const el = flbMini.displayEl;
      if (!el?.player?.controller || flbMini.algMoves.length === 0) return;
      if (flbMini.moveCount >= flbMini.combinedMoves.length || flbMini.moveCount < flbMini.setupCount) {
        void jumpFlbMiniToMoveCount(flbMini.setupCount).then(() => {
          setTimeout(() => { try { flbMini.displayEl?.player?.play?.(); } catch {} }, 40);
        });
        return;
      }
      try { el.player.controller.togglePlay(); } catch {}
    };
  }
  if (nextBtn) {
    nextBtn.onclick = () => {
      const el = flbMini.displayEl;
      if (!el?.player?.controller || flbMini.moveCount >= flbMini.combinedMoves.length) return;
      try {
        el.player.pause();
        el.player.controller.animationController.play({ direction: 1, untilBoundary: 'move' });
      } catch {}
    };
  }
  if (endBtn) endBtn.onclick = () => void jumpFlbMiniToMoveCount(flbMini.combinedMoves.length);
  if (speedBtn) {
    speedBtn.onclick = () => {
      const current = Number(flbMini.getSimSpeed ? flbMini.getSimSpeed() : 1) || 1;
      const idx = SIM_SPEED_OPTIONS.indexOf(current);
      const next = SIM_SPEED_OPTIONS[(idx + 1) % SIM_SPEED_OPTIONS.length];
      syncFirstLayerExplorerSpeed(next);
      flbMini.onSetSimSpeed?.(next);
    };
  }
  if (resetBtn) {
    resetBtn.onclick = () => void resetDisplayCamera(flbMini.displayEl);
  }
}

function touchGridLru(id) {
  const idx = flbGrid3d.lru.indexOf(id);
  if (idx >= 0) flbGrid3d.lru.splice(idx, 1);
  flbGrid3d.lru.push(id);
  while (flbGrid3d.lru.length > MAX_MOUNTED_GRID_3D) {
    let victimIdx = flbGrid3d.lru.findIndex(candId => {
      const c = flbGrid3d.cards.get(candId);
      return c && !c.intersecting && !c.playing && candId !== flbGrid3d.activePlayingId;
    });
    if (victimIdx < 0) {
      victimIdx = flbGrid3d.lru.findIndex(candId => {
        const c = flbGrid3d.cards.get(candId);
        return candId !== id && candId !== flbGrid3d.activePlayingId && (!c || !c.playing);
      });
    }
    if (victimIdx < 0) break;
    const [victimId] = flbGrid3d.lru.splice(victimIdx, 1);
    const victim = flbGrid3d.cards.get(victimId);
    if (victim?.displayEl) {
      victim.loadGen++;
      victim.pendingSeek = false;
      try {
        victim.displayEl.player?.pause?.();
        victim.displayEl.remove?.();
      } catch {}
      victim.displayEl = null;
      victim.indexer = null;
      victim.mountPromise = null;
      if (victim.wrapEl?.isConnected) {
        victim.wrapEl.removeAttribute('data-card-mounted');
        victim.wrapEl.innerHTML = renderFirstLayer3dSvg(victim.caseObj);
      }
    }
  }
}

function updateGridCardUi(entry, playing) {
  entry.playing = Boolean(playing);
  const cardEl = entry.cardEl;
  if (!cardEl) return;
  const playBtn = cardEl.querySelector('.flb-card-play-btn');
  const startBtn = cardEl.querySelector('.flb-card-start-btn');
  const nextBtn = cardEl.querySelector('.flb-card-next-btn');
  const total = entry.combinedMoves.length;
  const algTotal = entry.algMoves.length;

  if (startBtn) startBtn.disabled = entry.moveCount <= entry.setupCount || algTotal === 0;
  if (nextBtn) nextBtn.disabled = entry.moveCount >= total || algTotal === 0;

  if (playBtn) {
    playBtn.disabled = algTotal === 0;
    playBtn.classList.toggle('is-playing', entry.playing);
    if (entry.playing) {
      playBtn.innerHTML = ICON_PAUSE;
      if (playBtn.dataset) playBtn.dataset.playState = 'pause';
      playBtn.setAttribute('aria-label', 'Pause solution');
    } else if (algTotal > 0 && entry.moveCount >= total) {
      playBtn.innerHTML = ICON_REPLAY;
      if (playBtn.dataset) playBtn.dataset.playState = 'replay';
      playBtn.setAttribute('aria-label', 'Replay solution');
    } else {
      playBtn.innerHTML = ICON_PLAY;
      if (playBtn.dataset) playBtn.dataset.playState = 'play';
      playBtn.setAttribute('aria-label', 'Play solution');
    }
  }
}

function pauseOtherGridCards(exceptId) {
  for (const [id, entry] of flbGrid3d.cards.entries()) {
    if (id !== exceptId && entry.playing && entry.displayEl?.player) {
      try { entry.displayEl.player.pause(); } catch {}
    }
  }
  flbGrid3d.activePlayingId = exceptId;
}

async function seekGridEntry(entry, targetCount) {
  const el = entry.displayEl;
  if (!el?.player) return;
  const lGen = entry.loadGen;
  entry.pendingSeek = true;
  try {
    el.player.pause();
    if (!entry.indexer) {
      entry.indexer = await el.player.experimentalModel.indexer.get();
    }
    if (lGen !== entry.loadGen || entry.gridGen !== flbGrid3d.gen || entry.displayEl !== el) return;
    entry.moveCount = seekPlayerWithIndexer(el, entry.indexer, entry.setupCount, entry.combinedMoves.length, targetCount);
    updateGridCardUi(entry, false);
  } catch {} finally {
    if (lGen === entry.loadGen) entry.pendingSeek = false;
  }
}

async function ensureGridCardMounted(entry) {
  if (!entry || entry.gridGen !== flbGrid3d.gen || !entry.wrapEl?.isConnected) return null;
  if (entry.displayEl && entry.wrapEl.contains(entry.displayEl)) {
    touchGridLru(entry.id);
    return entry.displayEl;
  }
  if (entry.mountPromise) return entry.mountPromise;

  const lGen = ++entry.loadGen;
  const gGen = entry.gridGen;
  entry.mountPromise = (async () => {
    try {
      const SD = await getFlbScrambleDisplay();
      if (!SD || lGen !== entry.loadGen || gGen !== flbGrid3d.gen || !entry.wrapEl?.isConnected) return null;
      const spd = Number(flbGrid3d.getSimSpeed ? flbGrid3d.getSimSpeed() : 1) || 1;
      const showRefl = flbGrid3d.getShowReflection ? flbGrid3d.getShowReflection() : true;

      const scrambleStr = entry.combinedMoves.join(' ');
      const el = new SD();
      el.event = '222';
      el.visualization = '3D';
      el.scramble = scrambleStr;
      if (el.player) {
        el.player.hintFacelets = showRefl ? 'floating' : 'none';
        el.player.tempoScale = spd;
      }

      entry.wrapEl.innerHTML = '';
      entry.wrapEl.appendChild(el);
      if (el.player) {
        el.player.hintFacelets = showRefl ? 'floating' : 'none';
        el.player.tempoScale = spd;
      }
      entry.wrapEl.dataset.cardMounted = 'true';
      entry.displayEl = el;
      entry.appliedScrambleStr = scrambleStr;
      entry.indexer = null;
      touchGridLru(entry.id);
      void applyColorsTo3DCube(el);

      if (el.player?.experimentalModel) {
        el.player.experimentalModel.indexer.addFreshListener((idx) => {
          if (entry.displayEl === el) entry.indexer = idx;
        });
        el.player.experimentalModel.detailedTimelineInfo.addFreshListener((info) => {
          if (entry.displayEl !== el || entry.pendingSeek || !entry.indexer || entry.gridGen !== flbGrid3d.gen) return;
          try {
            if (info.atStart || info.timestamp <= 0) {
              if (entry.setupCount > 0) void seekGridEntry(entry, entry.setupCount);
              else {
                entry.moveCount = 0;
                updateGridCardUi(entry, entry.playing);
              }
              return;
            }
            if (info.atEnd) {
              entry.moveCount = entry.combinedMoves.length;
              updateGridCardUi(entry, entry.playing);
              return;
            }
            const mIdx = entry.indexer.timestampToIndex(info.timestamp);
            const nextCount = mIdx + 1;
            if (nextCount < entry.setupCount) {
              void seekGridEntry(entry, entry.setupCount);
              return;
            }
            entry.moveCount = nextCount;
            updateGridCardUi(entry, entry.playing);
          } catch {}
        });
        el.player.experimentalModel.coarseTimelineInfo.addFreshListener((info) => {
          if (entry.displayEl !== el || entry.gridGen !== flbGrid3d.gen) return;
          if (!info.playing && flbGrid3d.activePlayingId === entry.id) {
            flbGrid3d.activePlayingId = null;
          }
          updateGridCardUi(entry, Boolean(info.playing));
        });

        entry.pendingSeek = true;
        try {
          const idx = await el.player.experimentalModel.indexer.get();
          if (lGen === entry.loadGen && gGen === flbGrid3d.gen && entry.displayEl === el) {
            entry.indexer = idx;
            entry.moveCount = seekPlayerWithIndexer(el, idx, entry.setupCount, entry.combinedMoves.length, entry.setupCount);
            updateGridCardUi(entry, false);
          }
        } catch {} finally {
          if (lGen === entry.loadGen) entry.pendingSeek = false;
        }
      }
      return el;
    } catch {
      return null;
    } finally {
      entry.mountPromise = null;
    }
  })();

  return entry.mountPromise;
}

async function switchGridCardAlgMode(entry, nextMode) {
  if (!entry || entry.gridGen !== flbGrid3d.gen) return;
  const mode = nextMode === 'trigger' && entry.caseObj.fullTriggerAlg ? 'trigger' : 'primary';
  if (entry.algMode === mode) return;

  const nextAlg = mode === 'trigger' ? entry.caseObj.fullTriggerAlg : getCasePrimaryMoves(entry.caseObj);
  const { setupMoves, algMoves, combinedMoves } = parseSetupAndAlg(entry.caseObj.setup, nextAlg);

  entry.algMode = mode;
  entry.setupCount = setupMoves.length;
  entry.algMoves = algMoves;
  entry.combinedMoves = combinedMoves;
  entry.moveCount = setupMoves.length;
  if (entry.wrapEl?.dataset) {
    entry.wrapEl.dataset.cardAlg = nextAlg;
    entry.wrapEl.dataset.cardAlgMode = mode;
  }

  if (entry.cardEl) {
    entry.cardEl.querySelectorAll('.flb-card-alg-opt').forEach(optBtn => {
      const isAct = optBtn.dataset.algMode === mode;
      optBtn.classList.toggle('is-active', isAct);
      optBtn.setAttribute('aria-pressed', String(isAct));
    });
  }
  updateGridCardUi(entry, false);

  if (entry.displayEl?.player) {
    try { entry.displayEl.player.pause(); } catch {}
  }

  const el = await ensureGridCardMounted(entry);
  if (!el || entry.gridGen !== flbGrid3d.gen || entry.algMode !== mode) return;

  const targetScramble = entry.combinedMoves.join(' ');
  if (entry.appliedScrambleStr !== targetScramble) {
    const lGen = ++entry.loadGen;
    entry.indexer = null;
    entry.pendingSeek = true;
    try {
      el.player?.pause?.();
      el.scramble = targetScramble;
      entry.appliedScrambleStr = targetScramble;
      void applyColorsTo3DCube(el);
      if (el.player) {
        const spd = Number(flbGrid3d.getSimSpeed ? flbGrid3d.getSimSpeed() : 1) || 1;
        el.player.tempoScale = spd;
        if (el.player.experimentalModel?.indexer) {
          const idx = await el.player.experimentalModel.indexer.get();
          if (lGen === entry.loadGen && entry.gridGen === flbGrid3d.gen && entry.displayEl === el && entry.algMode === mode) {
            entry.indexer = idx;
            entry.moveCount = seekPlayerWithIndexer(el, idx, entry.setupCount, entry.combinedMoves.length, entry.setupCount);
            updateGridCardUi(entry, false);
          }
        }
      }
    } catch {} finally {
      if (lGen === entry.loadGen) entry.pendingSeek = false;
    }
  }
}

export function mountFirstLayerGrid3d(container, filteredCases, { getSimSpeed = () => 1, getShowReflection = () => true } = {}) {
  if (!container || typeof window === 'undefined') return;
  const wraps = container.querySelectorAll('.flb-card-3d-live');
  if (!wraps.length) return;

  teardownGrid3d();
  const gGen = flbGrid3d.gen;
  flbGrid3d.container = container;
  flbGrid3d.getSimSpeed = getSimSpeed;
  flbGrid3d.getShowReflection = getShowReflection;

  const caseById = new Map((filteredCases || []).map(c => [c.id, c]));

  wraps.forEach(wrapEl => {
    const id = wrapEl.getAttribute('data-card-id') || wrapEl.dataset?.cardId;
    const caseObj = caseById.get(id);
    if (!id || !caseObj) return;
    const { setupMoves, algMoves, combinedMoves } = parseSetupAndAlg(
      wrapEl.dataset.cardSetup,
      wrapEl.dataset.cardAlg
    );
    const entry = {
      id,
      caseObj,
      wrapEl,
      cardEl: wrapEl.closest('.flb-case-card'),
      displayEl: null,
      appliedScrambleStr: '',
      algMode: 'primary',
      mountPromise: null,
      indexer: null,
      setupCount: setupMoves.length,
      algMoves,
      combinedMoves,
      moveCount: setupMoves.length,
      pendingSeek: false,
      loadGen: 0,
      gridGen: gGen,
      intersecting: false,
      playing: false
    };
    flbGrid3d.cards.set(id, entry);
  });

  if (typeof IntersectionObserver !== 'undefined') {
    const obs = new IntersectionObserver((entries) => {
      if (gGen !== flbGrid3d.gen) return;
      for (const io of entries) {
        const id = io.target?.getAttribute?.('data-card-id') || io.target?.dataset?.cardId;
        const entry = id ? flbGrid3d.cards.get(id) : null;
        if (!entry) continue;
        entry.intersecting = Boolean(io.isIntersecting);
        if (io.isIntersecting) {
          void ensureGridCardMounted(entry);
        }
      }
    }, { rootMargin: '220px 0px' });
    flbGrid3d.observer = obs;
    wraps.forEach(w => obs.observe(w));
  } else {
    let mounted = 0;
    for (const entry of flbGrid3d.cards.values()) {
      if (mounted >= MAX_MOUNTED_GRID_3D) break;
      entry.intersecting = true;
      mounted++;
      void ensureGridCardMounted(entry);
    }
  }

  container.querySelectorAll('.flb-card-alg-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = flbGrid3d.cards.get(btn.dataset.cardId);
      if (!entry) return;
      void switchGridCardAlgMode(entry, btn.dataset.algMode);
    });
  });

  container.querySelectorAll('.flb-card-reset-3d-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = flbGrid3d.cards.get(btn.dataset.cardId);
      if (!entry) return;
      void ensureGridCardMounted(entry).then(el => resetDisplayCamera(el));
    });
  });

  container.querySelectorAll('.flb-card-start-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = flbGrid3d.cards.get(btn.dataset.cardId);
      if (!entry) return;
      void ensureGridCardMounted(entry).then(() => seekGridEntry(entry, entry.setupCount));
    });
  });

  container.querySelectorAll('.flb-card-play-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = flbGrid3d.cards.get(btn.dataset.cardId);
      if (!entry || entry.algMoves.length === 0) return;
      pauseOtherGridCards(entry.id);
      void ensureGridCardMounted(entry).then(el => {
        if (!el?.player?.controller) return;
        if (entry.moveCount >= entry.combinedMoves.length || entry.moveCount < entry.setupCount) {
          void seekGridEntry(entry, entry.setupCount).then(() => {
            setTimeout(() => { try { entry.displayEl?.player?.play?.(); } catch {} }, 40);
          });
          return;
        }
        try { el.player.controller.togglePlay(); } catch {}
      });
    });
  });

  container.querySelectorAll('.flb-card-next-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = flbGrid3d.cards.get(btn.dataset.cardId);
      if (!entry || entry.algMoves.length === 0) return;
      pauseOtherGridCards(entry.id);
      void ensureGridCardMounted(entry).then(el => {
        if (!el?.player?.controller || entry.moveCount >= entry.combinedMoves.length) return;
        try {
          el.player.pause();
          el.player.controller.animationController.play({ direction: 1, untilBoundary: 'move' });
        } catch {}
      });
    });
  });
}

export async function mountFirstLayerExplorer3d(container, state, {
  getSimSpeed = () => 1,
  onSetSimSpeed = null,
  getShowReflection = () => true
} = {}) {
  if (!container || typeof window === 'undefined') return;
  const wrapEl = container.querySelector('#flbDetail3dWrap');
  if (!wrapEl) return;

  flbMini.container = container;
  flbMini.getSimSpeed = getSimSpeed;
  flbMini.onSetSimSpeed = onSetSimSpeed;
  flbMini.getShowReflection = getShowReflection;

  const pool = getExplorerPool(state);
  const activeCase = pool.find(c => c.id === state.activeCaseId) || pool[0];
  if (!activeCase) return;

  const activeAlg = state.explorerAlgMode === 'trigger' && activeCase.fullTriggerAlg
    ? activeCase.fullTriggerAlg
    : getCasePrimaryMoves(activeCase);
  const { setupMoves, algMoves, combinedMoves } = parseSetupAndAlg(activeCase.setup, activeAlg);

  const lGen = ++flbMini.loadGen;
  flbMini.setupCount = setupMoves.length;
  flbMini.algMoves = algMoves;
  flbMini.combinedMoves = combinedMoves;
  flbMini.moveCount = setupMoves.length;
  updateFlbMiniProgress(setupMoves.length);
  updateFlbMiniPlayingUi(false);

  const canReuse = Boolean(flbMini.displayEl && wrapEl.contains(flbMini.displayEl));
  const spd = Number(getSimSpeed ? getSimSpeed() : 1) || 1;
  const showRefl = getShowReflection ? getShowReflection() : true;

  try {
    let el = flbMini.displayEl;
    if (!canReuse) {
      wrapEl.innerHTML = '';
      const SD = await getFlbScrambleDisplay();
      if (!SD || lGen !== flbMini.loadGen || !wrapEl.isConnected) return;
      el = new SD();
      el.event = '222';
      el.visualization = '3D';
      el.scramble = combinedMoves.join(' ');
      if (el.player) {
        el.player.hintFacelets = showRefl ? 'floating' : 'none';
        el.player.tempoScale = spd;
      }
      wrapEl.appendChild(el);
      if (el.player) {
        el.player.hintFacelets = showRefl ? 'floating' : 'none';
        el.player.tempoScale = spd;
      }
      flbMini.displayEl = el;
      flbMini.indexer = null;
      flbMini.listenersEl = null;
    } else {
      el.player?.pause?.();
      flbMini.indexer = null;
      el.scramble = combinedMoves.join(' ');
      if (el.player) {
        el.player.hintFacelets = showRefl ? 'floating' : 'none';
        el.player.tempoScale = spd;
      }
    }

    applyColorsTo3DCube(el);
    syncFirstLayerExplorerSpeed(spd);
    attachFlbMiniListeners(el);
    bindFlbMiniControls(container);

    if (el?.player?.experimentalModel?.indexer) {
      flbMini.pendingSeek = true;
      try {
        const idx = await el.player.experimentalModel.indexer.get();
        if (lGen !== flbMini.loadGen || flbMini.displayEl !== el) return;
        flbMini.indexer = idx;
        seekFlbWithIndexer(el, idx, setupMoves.length);
      } catch {} finally {
        if (lGen === flbMini.loadGen) flbMini.pendingSeek = false;
      }
    }
  } catch (err) {
    console.warn('1st Layer Explorer 3D mount unavailable:', err);
    wrapEl.innerHTML = `<span class="study-visual-loading">3D view unavailable</span>`;
  }
}

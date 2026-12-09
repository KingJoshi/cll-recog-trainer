// Study Mode 2-Sided Recognition HTML Renderer + 6-Card LRU 3D Controller

import { formatCaseDisplayId, getDistinctCaseName } from '../../data/algRegistry.js';
import { PLL_TWO_SIDED_GUIDE, OLL_TWO_SIDED_GUIDE } from '../../data/twoSidedRecogData.js';
import { loadScrambleDisplay } from '../../cube/scrambleDisplayLoader.js';
import { renderCaseSvg, applyColorsTo3DCube } from '../../caseVisualizer.js';
import { escapeHtml } from '../../services/htmlUtils.js';
import { parseScrambleInput, cleanAlg } from '../../algParser.js';
import {
  ICON_PLAY,
  ICON_PAUSE,
  ICON_REPLAY,
  ICON_RESET_ANGLE,
  ICON_POPUP_SIM,
  ICON_DIAGRAM
} from '../../ui/transportIcons.js';

export const TWO_LOOK_PLL_STUDY_IDS = new Set([
  "T", "Y", "Ua", "Ub", "H", "Z"
]);

const MAX_TWOSIDED_3D = 6;

export function renderTwoSidedViewHtml({
  currentPuzzle,
  currentTrackId,
  track,
  getPllMode,
  getOllMode,
  renderGroupFilterBar,
  getGroupedSections,
  getTrackBaseCases
} = {}) {
  const is222 = currentPuzzle === "222";
  const isPll = (currentPuzzle === "333" || currentPuzzle === "333oh") && currentTrackId === "pll";
  const isOll = (currentPuzzle === "333" || currentPuzzle === "333oh") && currentTrackId === "oll";
  const whiteBottom = true;

  const getCardSetup = (c) => {
    const rawSetup = c?.setup || c?.scramble || "";
    if (!rawSetup) return "";
    return (whiteBottom && !/^z2\b/i.test(rawSetup) ? `z2 ${rawSetup}` : rawSetup).trim();
  };

  const renderCardFooterAndCube = (caseId, _badgeLabel, setupStr) => `
    <div class="twosided-card-3d-wrap" data-twosided-case-id="${escapeHtml(caseId)}" data-twosided-setup="${escapeHtml(setupStr)}">
      <span class="study-visual-loading">Loading 3D...</span>
    </div>
  `;

  const renderCardActions = (caseId, label) => `
    <div class="twosided-card-actions">
      <button type="button" class="btn btn-xs btn-icon-only btn-twosided-reset-3d" data-twosided-case-id="${escapeHtml(caseId)}" data-tooltip="Reset 3D angle (Front + Right)" aria-label="Reset 3D angle for ${escapeHtml(label || caseId)}">${ICON_RESET_ANGLE}</button>
      <button type="button" class="btn btn-xs btn-study-view" data-case-id="${escapeHtml(caseId)}" data-tooltip="Open Grid + 3D to inspect algorithms &amp; 3D flashcard" aria-label="View algorithms for ${escapeHtml(caseId)}">${ICON_DIAGRAM}<span>Algs</span></button>
      <button type="button" class="btn btn-xs btn-study-sim" data-case-id="${escapeHtml(caseId)}" data-tooltip="Simulate in an interactive 3D popup" aria-label="Simulate ${escapeHtml(caseId)} in 3D popup">${ICON_POPUP_SIM}<span>Sim</span></button>
    </div>
  `;

  if (isPll) {
    const pllMode = getPllMode?.() === "2look" ? "2look" : "full";
    const categories = PLL_TWO_SIDED_GUIDE
      .map(cat => ({
        ...cat,
        rules: pllMode === "2look"
          ? cat.rules.filter(r => TWO_LOOK_PLL_STUDY_IDS.has(r.caseId))
          : cat.rules
      }))
      .filter(cat => cat.rules.length > 0);

    const renderPllRuleCard = (r) => {
      const caseId = r.caseId || "";
      const c = caseId ? track?.caseById?.get(caseId) : null;
      const setupStr = getCardSetup(c);
      return `
        <div class="twosided-rule-card">
          <div class="twosided-rule-header">
            <span class="twosided-case-badge">${escapeHtml(caseId)}</span>
            <h5 class="twosided-case-name">${escapeHtml(r.name || caseId)}</h5>
          </div>
          ${caseId ? renderCardFooterAndCube(caseId, caseId, setupStr) : ''}
          <p class="twosided-cue-text">${escapeHtml(r.cue || "")}</p>
          <div class="twosided-sight-boxes">
            <div class="sight-box">
              <span class="sight-label">Front Sight:</span>
              <span class="sight-val">${escapeHtml(r.frontSight || "")}</span>
            </div>
            <div class="sight-box">
              <span class="sight-label">Right Sight:</span>
              <span class="sight-val">${escapeHtml(r.rightSight || "")}</span>
            </div>
          </div>
          ${caseId ? renderCardActions(caseId, caseId) : ''}
        </div>
      `;
    };

    return `
      <div class="study-twosided-wrap">
        <div class="study-twosided-hero">
          <h3 class="study-twosided-title">👀 2-Sided PLL Recognition Guide (${pllMode === "2look" ? "2-Look · 6 Cases" : "Full · 21 Cases"})</h3>
          <p class="study-twosided-desc">
            Top speedcubers recognize ${pllMode === "2look" ? "2-Look PLL cases" : "all 21 PLL cases"} instantly by examining only <strong>two adjacent faces</strong> (Front &amp; Right) without rotating the cube (AUF or U/U' inspection).
          </p>
          <div class="study-twosided-keys">
            <span class="twosided-key-pill"><span class="pill-dot headlights-dot"></span> Headlights (Matching corners)</span>
            <span class="twosided-key-pill"><span class="pill-dot bar-dot"></span> 1x2 or 1x3 Bars</span>
            <span class="twosided-key-pill"><span class="pill-dot opposites-dot"></span> Bookends (Opposite colors)</span>
            <span class="twosided-key-pill"><span class="pill-dot checker-dot"></span> Checkers (Alternating colors)</span>
          </div>
        </div>

        <div class="study-twosided-categories">
          ${categories.map(cat => `
            <div class="twosided-cat-card">
              <div class="twosided-cat-head">
                <h4 class="twosided-cat-title">${escapeHtml(cat.category)}</h4>
                ${cat.summary ? `<span class="twosided-cat-summary">${escapeHtml(cat.summary)}</span>` : ''}
              </div>
              <div class="twosided-rules-grid">
                ${cat.rules.map(renderPllRuleCard).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // 3x3 / 3x3 OH OLL (both Full 57 and 2-Look 10) + 2x2 tracks (no descriptions)
  const sections = getGroupedSections(track);
  const baseCases = getTrackBaseCases(track);
  const ollRuleByCaseId = new Map();
  if (isOll) {
    for (const cat of OLL_TWO_SIDED_GUIDE) {
      for (const rule of cat.rules || []) {
        if (rule.caseId) ollRuleByCaseId.set(rule.caseId, rule);
      }
    }
  }

  const ollMode = getOllMode?.() === "2look" ? "2look" : "full";
  const heroTitle = isOll
    ? `👀 2-Sided OLL Recognition Guide (${ollMode === "2look" ? "2-Look · 10 Cases" : "Full · 57 Cases"})`
    : `👀 2-Sided ${track.shortName || track.name} Recognition (${baseCases.length} Cases)`;
  const heroDesc = isOll
    ? `Recognize ${ollMode === "2look" ? "all 10 2-Look OLL cases (3 EO + 7 OCLL)" : `all ${baseCases.length} OLL cases`} from a fixed <strong>Front + Right + Top</strong> 3D view without rotating.`
    : `Inspect <strong>${escapeHtml(track.shortName || track.name)}</strong> cases from a fixed <strong>Front + Right + Top</strong> 3D angle without rotating.`;

  const renderCase3dCard = (c) => {
    const displayId = formatCaseDisplayId(c.id);
    const distinctName = is222 ? "" : getDistinctCaseName(c);
    const oppBadge = c.opposite
      ? ` <span class="study-card-opp" data-tooltip="Opposite / inverse case: ${escapeHtml(c.opposite)}">(Opp ${escapeHtml(c.opposite)})</span>`
      : "";
    const ollRule = isOll ? ollRuleByCaseId.get(c.id) : null;
    const setupStr = getCardSetup(c);

    return `
      <div class="twosided-rule-card">
        <div class="twosided-rule-header">
          <span class="twosided-case-badge">${escapeHtml(displayId)}</span>
          ${oppBadge}
          ${distinctName ? `<h5 class="twosided-case-name">${escapeHtml(distinctName)}</h5>` : ''}
        </div>
        ${renderCardFooterAndCube(c.id, displayId, setupStr)}
        ${!is222 && ollRule ? `
          <p class="twosided-cue-text">${escapeHtml(ollRule.cue || "")}</p>
          <div class="twosided-sight-boxes">
            <div class="sight-box">
              <span class="sight-label">Recognition:</span>
              <span class="sight-val">${escapeHtml(ollRule.recognition || "")}</span>
            </div>
          </div>
        ` : ''}
        ${renderCardActions(c.id, displayId)}
      </div>
    `;
  };

  return `
    <div class="study-twosided-wrap">
      <div class="study-twosided-hero">
        <h3 class="study-twosided-title">${heroTitle}</h3>
        <p class="study-twosided-desc">${heroDesc}</p>
      </div>

      ${renderGroupFilterBar(track)}

      <div class="study-twosided-categories">
        ${sections.length === 0
          ? `<p class="empty-state" style="padding: 20px;">No cases match the active filter.</p>`
          : sections.map(sec => `
              <div class="twosided-cat-card">
                ${sections.length > 1 || isOll || is222 ? `
                  <div class="twosided-cat-head">
                    <h4 class="twosided-cat-title">${escapeHtml(sec.group)} <span class="study-group-section-count">(${sec.cases.length})</span></h4>
                  </div>
                ` : ''}
                <div class="twosided-rules-grid is-compact">
                  ${sec.cases.map(renderCase3dCard).join('')}
                </div>
              </div>
            `).join('')}
      </div>
    </div>
  `;
}

export function createStudyTwoSidedController({
  getContainer,
  getCurrentPuzzle,
  getCurrentTrackId,
  getRenderToken,
  getSimSpeed,
  getCaseById
} = {}) {
  const state = {
    observer: null,
    cards: new Map(),
    lru: [],
    gen: 0
  };

  function teardown() {
    state.gen++;
    if (state.observer) {
      try { state.observer.disconnect(); } catch {}
      state.observer = null;
    }
    for (const entry of state.cards.values()) {
      if (entry?.displayEl) {
        try {
          entry.displayEl.player?.pause?.();
          entry.displayEl.remove?.();
        } catch {}
        entry.displayEl = null;
      }
      if (entry) entry.mountPromise = null;
    }
    state.cards.clear();
    state.lru = [];
  }

  function syncSpeed(spd) {
    for (const entry of state.cards.values()) {
      if (entry?.displayEl?.player) {
        try {
          entry.displayEl.player.tempoScale = spd;
        } catch {}
      }
    }
  }

  async function populate(track, token = getRenderToken?.()) {
    const container = getContainer?.();
    if (!container || typeof window === 'undefined') return;
    const wraps = container.querySelectorAll('.twosided-card-3d-wrap');
    if (!wraps.length) return;

    const puzzle = getCurrentPuzzle?.();
    const trackId = getCurrentTrackId?.();
    const gen = state.gen;

    const touchLru = (caseId) => {
      const idx = state.lru.indexOf(caseId);
      if (idx >= 0) state.lru.splice(idx, 1);
      state.lru.push(caseId);
      while (state.lru.length > MAX_TWOSIDED_3D) {
        let victimIdx = state.lru.findIndex(cand => {
          const item = state.cards.get(cand);
          return item && !item.intersecting && !item.playing;
        });
        if (victimIdx < 0) {
          victimIdx = state.lru.findIndex(cand => {
            const item = state.cards.get(cand);
            return cand !== caseId && (!item || !item.playing);
          });
        }
        if (victimIdx < 0) break;
        const [victimId] = state.lru.splice(victimIdx, 1);
        const victim = state.cards.get(victimId);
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
            victim.wrapEl.innerHTML = victim.fallbackSvg || '<span class="study-visual-loading">3D Ready</span>';
          }
        }
      }
    };

    const updateCardPlayUi = (entry, playing) => {
      entry.playing = Boolean(playing);
      const cardEl = entry.cardEl;
      if (!cardEl || entry.algMoves.length === 0) return;

      const startBtn = cardEl.querySelector('.btn-f2l-start-3d');
      const playBtn = cardEl.querySelector('.btn-f2l-play-3d');
      const nextBtn = cardEl.querySelector('.btn-f2l-next-3d');
      const statusEl = cardEl.querySelector('.study-f2l-3d-status');

      const total = entry.combinedMoves.length;
      const algTotal = entry.algMoves.length;
      const doneSteps = Math.max(0, entry.moveCount - entry.setupCount);

      if (startBtn) startBtn.disabled = entry.moveCount <= entry.setupCount;
      if (nextBtn) nextBtn.disabled = entry.moveCount >= total;
      if (statusEl) statusEl.textContent = `${doneSteps}/${algTotal}`;

      if (playBtn) {
        playBtn.classList.toggle('is-playing', entry.playing);
        if (entry.playing) {
          playBtn.innerHTML = ICON_PAUSE;
          playBtn.setAttribute('aria-label', 'Pause solution');
        } else if (entry.moveCount >= total) {
          playBtn.innerHTML = ICON_REPLAY;
          playBtn.setAttribute('aria-label', 'Replay solution');
        } else {
          playBtn.innerHTML = ICON_PLAY;
          playBtn.setAttribute('aria-label', 'Play solution');
        }
      }
    };

    const pauseOthers = (exceptCaseId) => {
      for (const [cid, entry] of state.cards.entries()) {
        if (cid !== exceptCaseId && entry.playing && entry.displayEl?.player) {
          try { entry.displayEl.player.pause(); } catch {}
        }
      }
    };

    const seekEntry = async (entry, targetCount) => {
      const el = entry?.displayEl;
      if (!el?.player) return;
      const lGen = entry.loadGen;
      entry.pendingSeek = true;
      try {
        el.player.pause();
        if (!entry.indexer) {
          entry.indexer = await el.player.experimentalModel.indexer.get();
        }
        if (lGen !== entry.loadGen || gen !== state.gen || token !== getRenderToken?.() || entry.displayEl !== el) return;
        const totalCount = entry.combinedMoves.length;
        const clamped = Math.max(entry.setupCount, Math.min(totalCount, targetCount));
        if (clamped <= 0) {
          el.player.controller?.jumpToStart?.({ flash: false });
          entry.moveCount = 0;
        } else if (clamped >= totalCount) {
          el.player.controller?.jumpToEnd?.({ flash: false });
          entry.moveCount = totalCount;
        } else {
          const targetIdx = clamped - 1;
          const endTs = entry.indexer.indexToMoveStartTimestamp(targetIdx) + entry.indexer.moveDuration(targetIdx);
          el.player.experimentalModel.timestampRequest.set(endTs);
          entry.moveCount = clamped;
        }
        updateCardPlayUi(entry, false);
      } catch {} finally {
        if (lGen === entry.loadGen) entry.pendingSeek = false;
      }
    };

    const resetCardAngle = async (entry) => {
      const el = entry?.displayEl;
      if (!el?.player) return;
      try {
        const p = await el.player.experimentalCurrentThreeJSPuzzleObject?.();
        if (p) {
          p.quaternion.set(0, 0, 0, 1);
          p.rotation.set(0, 0, 0);
          p.scheduleRenderCallback?.();
        }
      } catch {}
      try {
        el.player.cameraLatitude = 32;
        el.player.cameraLongitude = Number.isFinite(entry.cameraLongitude) ? entry.cameraLongitude : 30;
        el.player.experimentalModel?.twistySceneModel?.orbitCoordinatesRequest?.set?.('auto');
      } catch {}
    };

    const ensureMounted = async (entry) => {
      if (!entry || gen !== state.gen || token !== getRenderToken?.() || !entry.wrapEl?.isConnected) return null;
      if (entry.displayEl && entry.wrapEl.contains(entry.displayEl)) {
        touchLru(entry.caseId);
        return entry.displayEl;
      }
      if (entry.mountPromise) return entry.mountPromise;

      const lGen = ++entry.loadGen;

      entry.mountPromise = (async () => {
        try {
          const SD = await loadScrambleDisplay();
          if (!SD || lGen !== entry.loadGen || gen !== state.gen || token !== getRenderToken?.() || !entry.wrapEl?.isConnected) return null;
          const camLng = Number.isFinite(entry.cameraLongitude) ? entry.cameraLongitude : 30;
          const spd = Number(getSimSpeed ? getSimSpeed() : 1) || 1;
          const el = new SD();
          el.event = puzzle === '333oh' ? '333' : puzzle;
          el.visualization = '3D';
          el.scramble = entry.algMoves.length > 0 ? entry.combinedMoves.join(' ') : entry.setup;
          el.hintFacelets = 'none';
          el.cameraLatitude = 32;
          el.cameraLongitude = camLng;
          entry.wrapEl.innerHTML = '';
          entry.wrapEl.appendChild(el);
          if (el.player) {
            el.player.hintFacelets = 'none';
            el.player.tempoScale = spd;
            el.player.cameraLatitude = 32;
            el.player.cameraLongitude = camLng;
          }
          entry.displayEl = el;
          touchLru(entry.caseId);
          void applyColorsTo3DCube(el);

          if (entry.algMoves.length > 0 && el.player?.experimentalModel) {
            el.player.experimentalModel.indexer.addFreshListener(idx => {
              if (entry.displayEl === el) entry.indexer = idx;
            });
            el.player.experimentalModel.detailedTimelineInfo.addFreshListener(info => {
              if (entry.displayEl !== el || entry.pendingSeek || !entry.indexer || entry.combinedMoves.length === 0) return;
              try {
                if (info.atStart || info.timestamp <= 0) {
                  if (entry.setupCount > 0) void seekEntry(entry, entry.setupCount);
                  else {
                    entry.moveCount = 0;
                    updateCardPlayUi(entry, entry.playing);
                  }
                  return;
                }
                if (info.atEnd) {
                  entry.moveCount = entry.combinedMoves.length;
                  updateCardPlayUi(entry, false);
                  return;
                }
                const mIdx = entry.indexer.timestampToIndex(info.timestamp);
                const nextCount = mIdx + 1;
                if (nextCount < entry.setupCount) {
                  void seekEntry(entry, entry.setupCount);
                  return;
                }
                entry.moveCount = nextCount;
                updateCardPlayUi(entry, entry.playing);
              } catch {}
            });
            el.player.experimentalModel.coarseTimelineInfo.addFreshListener(info => {
              if (entry.displayEl !== el) return;
              const playing = Boolean(info.playing);
              if (playing) pauseOthers(entry.caseId);
              updateCardPlayUi(entry, playing);
            });
            await seekEntry(entry, entry.setupCount);
          }

          return el;
        } catch {
          return null;
        } finally {
          entry.mountPromise = null;
        }
      })();

      return entry.mountPromise;
    };

    const splitMoves = (str) => {
      const cleaned = cleanAlg(str || '');
      if (!cleaned) return [];
      const parsed = parseScrambleInput(cleaned);
      return parsed.ok ? parsed.moves : cleaned.split(/\s+/).filter(Boolean);
    };

    wraps.forEach((wrapEl) => {
      const caseId = wrapEl.getAttribute('data-twosided-case-id') || wrapEl.dataset?.twosidedCaseId;
      const setup = wrapEl.getAttribute('data-twosided-setup') || wrapEl.dataset?.twosidedSetup || '';
      const alg = wrapEl.getAttribute('data-f2l-alg') || wrapEl.dataset?.f2lAlg || '';
      const camLngAttr = wrapEl.getAttribute('data-camera-longitude') ?? wrapEl.dataset?.cameraLongitude;
      const parsedCamLng = camLngAttr !== null && camLngAttr !== undefined && camLngAttr !== '' ? Number(camLngAttr) : 30;
      const cameraLongitude = Number.isFinite(parsedCamLng) ? parsedCamLng : 30;
      const caseObj = getCaseById?.(track, caseId);
      if (!caseId) return;
      const setupMoves = splitMoves(setup);
      const algMoves = splitMoves(alg);
      state.cards.set(caseId, {
        caseId,
        caseObj,
        setup,
        setupMoves,
        algMoves,
        combinedMoves: [...setupMoves, ...algMoves],
        setupCount: setupMoves.length,
        moveCount: setupMoves.length,
        playing: false,
        pendingSeek: false,
        loadGen: 0,
        indexer: null,
        cameraLongitude,
        cardEl: wrapEl.closest?.('.study-card') || null,
        wrapEl,
        displayEl: null,
        mountPromise: null,
        fallbackSvg: '',
        intersecting: false
      });
    });

    container.querySelectorAll('.btn-twosided-reset-3d').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-twosided-case-id') || btn.dataset?.twosidedCaseId;
        const entry = cid ? state.cards.get(cid) : null;
        if (!entry) return;
        if (!entry.displayEl) await ensureMounted(entry);
        await resetCardAngle(entry);
      });
    });

    container.querySelectorAll('.btn-f2l-play-3d').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-twosided-case-id') || btn.dataset?.twosidedCaseId;
        const entry = cid ? state.cards.get(cid) : null;
        if (!entry || entry.algMoves.length === 0) return;
        const el = await ensureMounted(entry);
        if (!el?.player) return;
        if (entry.playing) {
          el.player.pause();
          return;
        }
        pauseOthers(entry.caseId);
        if (entry.moveCount >= entry.combinedMoves.length || entry.moveCount < entry.setupCount) {
          await seekEntry(entry, entry.setupCount);
          setTimeout(() => { try { entry.displayEl?.player?.play?.(); } catch {} }, 35);
          return;
        }
        try { el.player.play(); } catch {}
      });
    });

    container.querySelectorAll('.btn-f2l-start-3d').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-twosided-case-id') || btn.dataset?.twosidedCaseId;
        const entry = cid ? state.cards.get(cid) : null;
        if (!entry) return;
        await ensureMounted(entry);
        await seekEntry(entry, entry.setupCount);
      });
    });

    container.querySelectorAll('.btn-f2l-next-3d').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const cid = btn.getAttribute('data-twosided-case-id') || btn.dataset?.twosidedCaseId;
        const entry = cid ? state.cards.get(cid) : null;
        if (!entry || entry.algMoves.length === 0) return;
        await ensureMounted(entry);
        await seekEntry(entry, Math.min(entry.combinedMoves.length, entry.moveCount + 1));
      });
    });

    if (typeof IntersectionObserver !== 'undefined') {
      const obs = new IntersectionObserver((entries) => {
        if (gen !== state.gen || token !== getRenderToken?.()) return;
        for (const io of entries) {
          const cid = io.target?.getAttribute?.('data-twosided-case-id') || io.target?.dataset?.twosidedCaseId;
          const entry = cid ? state.cards.get(cid) : null;
          if (!entry) continue;
          entry.intersecting = Boolean(io.isIntersecting);
          if (io.isIntersecting) {
            void ensureMounted(entry);
          }
        }
      }, { rootMargin: '140px 0px', threshold: 0.01 });
      state.observer = obs;
      wraps.forEach(w => obs.observe(w));
    } else {
      let mounted = 0;
      for (const entry of state.cards.values()) {
        if (mounted >= MAX_TWOSIDED_3D) break;
        entry.intersecting = true;
        mounted++;
        void ensureMounted(entry);
      }
    }

    // Pre-populate SVG fallbacks in background for off-screen / evicted cards
    for (const entry of state.cards.values()) {
      if (gen !== state.gen || token !== getRenderToken?.()) return;
      if (!entry.caseObj) continue;
      try {
        const svg = await renderCaseSvg(puzzle, trackId, entry.caseObj);
        if (gen !== state.gen || token !== getRenderToken?.()) return;
        entry.fallbackSvg = svg;
        if (!entry.displayEl && !entry.mountPromise && entry.wrapEl?.isConnected) {
          entry.wrapEl.innerHTML = svg;
        }
      } catch {}
    }
  }

  return {
    state,
    teardown,
    syncSpeed,
    populate
  };
}

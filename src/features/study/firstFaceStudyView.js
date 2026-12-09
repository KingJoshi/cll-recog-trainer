// 1st Face (Ortega / EG) Dedicated Study View + 6-Card 3D Pattern Preview Controller

import { applyColorsTo3DCube } from '../../caseVisualizer.js';
import { escapeHtml } from '../../services/htmlUtils.js';
import { cleanAlg, parseScrambleInput } from '../../algParser.js';
import {
  ICON_SKIP_START,
  ICON_PLAY,
  ICON_PAUSE,
  ICON_REPLAY,
  ICON_STEP_FORWARD,
  ICON_RESET_ANGLE,
  ICON_POPUP_SIM
} from '../../ui/transportIcons.js';
import {
  getFlbScrambleDisplay,
  renderBottomOutcomeSvg,
  resetDisplayCamera,
  seekPlayerWithIndexer
} from './firstLayerSvgDiagrams.js';

export const FIRST_FACE_EXAMPLES = [
  {
    id: 'ff-1',
    label: '1-Move Finish → Solved Layer',
    face: 'white',
    moveCount: 1,
    inspection: 'none',
    bottomPerm: 'Layer Solved',
    caseId: 'CLL / LBL',
    moves: 'R',
    scramble: cleanAlg("z2 R'"),
    note: 'Look for 2 adjacent white corners already solved on D + the right pair ready on the R face — 1 quarter turn builds a full CLL layer!'
  },
  {
    id: 'ff-2',
    label: '1-Move Adj Bar → Ortega / EG-1',
    face: 'white',
    moveCount: 1,
    inspection: 'none',
    bottomPerm: 'Adj Bar',
    caseId: 'EG-1 / PBL',
    moves: 'R',
    scramble: cleanAlg("z2 L2 U' F2 U2 L2 U' L2 R'"),
    note: 'DBL + DFL/DBR align so 1 quarter turn R drops the last piece into an Adjacent-Bar 1st face (Bar in Back on DBL+DBR, ready for Ortega PBL or EG-1).'
  },
  {
    id: 'ff-3',
    label: '2-Move Back Bar → Ortega / EG-1',
    face: 'white',
    moveCount: 2,
    inspection: 'none',
    bottomPerm: 'Adj Bar',
    caseId: 'EG-1 / PBL',
    moves: "U R'",
    scramble: cleanAlg("z2 L2 U' F2 U2 L2 U' L2 R U'"),
    note: '2-move Ortega face! Align with U and drop the back-right corner in with R\' — hold the resulting Back Bar on DBL+DBR.'
  },
  {
    id: 'ff-4',
    label: '2-Move Diag Swap → Ortega / EG-2',
    face: 'white',
    moveCount: 2,
    inspection: 'none',
    bottomPerm: 'Opp (No Bar)',
    caseId: 'EG-2 / PBL',
    moves: "U' R",
    scramble: cleanAlg("z2 R2 F2 R U"),
    note: 'Opposite side colors on the bottom face (no matching bars) = Diagonal Swap bottom state → triggers super-fast R2 F2 R2 PBL or EG-2!'
  },
  {
    id: 'ff-5',
    label: '3-Move Direct Insert → Solved Layer',
    face: 'white',
    moveCount: 3,
    inspection: 'none',
    bottomPerm: 'Layer Solved',
    caseId: 'CLL / LBL',
    moves: "R U R'",
    scramble: cleanAlg("z2 R U' R'"),
    note: 'Standard 3-move R U R\' corner insert when 3 bottom corners are already in place.'
  },
  {
    id: 'ff-6',
    label: '4-Move Hedge Face → Back Bar',
    face: 'white',
    moveCount: 4,
    inspection: 'none',
    bottomPerm: 'Adj Bar',
    caseId: 'EG-1 / PBL',
    moves: "F R' F' R",
    scramble: cleanAlg("z2 L2 U' F2 U2 L2 U' L2 R' F R F'"),
    note: 'When a bottom-layer sticker needs reorienting while building a face, Hedge (F R\' F\' R) flips it cleanly into a Back Bar on DBL+DBR.'
  }
];

export function renderFirstFaceStudyHtml() {
  return `
    <div class="flb-wrap">
      <div class="guide-card-stack">
        <section class="guide-card guide-card-full flb-hero-card">
          <h3 class="guide-card-title">&#x1F9E9; 1st Face vs. 1st Layer &mdash; Why They Are Separate</h3>
          <p class="flb-hero-lead">
            A <strong>1st Face</strong> only matches the 4 stickers on the bottom face&mdash;the side colors do not need to line up yet. That makes it quicker to build than a full <strong>1st Layer</strong> (where both bottom and side colors match), and prepares you for <strong>Ortega</strong> and <strong>EG</strong> methods.
          </p>

          <div class="ff-outcomes-grid">
            <div class="ff-outcome-card">
              ${renderBottomOutcomeSvg('solved')}
              <div class="ff-outcome-body">
                <strong>Solved Layer (All 4 Side Pairs Match)</strong>
                <span class="badge badge-solved">Skip PBL / Use CLL</span>
                <p>Opposite colors sit across sides &amp; every adjacent pair matches. Go straight to <strong>LBL</strong> or <strong>1-Look CLL</strong>!</p>
              </div>
            </div>
            <div class="ff-outcome-card">
              ${renderBottomOutcomeSvg('bar')}
              <div class="ff-outcome-body">
                <strong>Adjacent Swap (1 Matching Side Pair = &quot;Bar&quot;)</strong>
                <span class="badge badge-case">Ortega PBL / EG-1</span>
                <p>One pair of matching side colors forms a <strong>Bar</strong> (hold it in Back <code>DBL+DBR</code>). Leads into <strong>Adj PBL</strong> or <strong>EG-1</strong>.</p>
              </div>
            </div>
            <div class="ff-outcome-card">
              ${renderBottomOutcomeSvg('diag')}
              <div class="ff-outcome-body">
                <strong>Diagonal Swap (No Matching Side Pairs)</strong>
                <span class="badge badge-warning">Ortega PBL / EG-2</span>
                <p>Zero side bars on bottom (every pair has opposite/mismatched colors). Triggers fast <code>R2 F2 R2</code> PBL or <strong>EG-2 / Anti-CLL</strong>.</p>
              </div>
            </div>
          </div>
        </section>

        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">&#x1F3AC; 6 Essential 1st Face Patterns</h3>
          <p class="hint" style="margin-bottom: 10px;">Play or step each pattern directly on its 3D cube, or click <strong>Sim</strong> for an expanded interactive view.</p>
          <div class="ff-examples-grid">
            ${FIRST_FACE_EXAMPLES.map((ex, idx) => `
              <div class="ff-example-card" data-ff-card-id="${escapeHtml(ex.id)}">
                <div class="ff-example-head">
                  <span class="ff-example-title">${escapeHtml(ex.label)}</span>
                  <div class="ff-example-badges">
                    <span class="badge layer-sol-moves-badge">${ex.moveCount}m</span>
                    <span class="badge ${ex.bottomPerm === 'Layer Solved' ? 'badge-solved' : 'badge-warning'}">${escapeHtml(ex.bottomPerm)}</span>
                  </div>
                </div>
                <div class="ff-example-3d-wrap" data-ff-card-id="${escapeHtml(ex.id)}" data-ff-idx="${idx}" data-ff-scramble="${escapeHtml(ex.scramble)}" data-ff-moves="${escapeHtml(ex.moves)}" aria-label="${escapeHtml(ex.label)} 3D preview"></div>
                <div class="ff-example-moves-row">
                  <span class="ff-alg-code">${escapeHtml(ex.moves)}</span>
                  <div class="ff-example-controls">
                    <button type="button" class="btn btn-xs ff-card-reset-3d-btn" data-ff-card-id="${escapeHtml(ex.id)}" title="Reset 3D viewing angle" aria-label="Reset 3D viewing angle for ${escapeHtml(ex.label)}">${ICON_RESET_ANGLE}</button>
                    <button type="button" class="btn btn-xs ff-card-start-btn" data-ff-card-id="${escapeHtml(ex.id)}" title="Reset to scramble start" aria-label="Reset to start for ${escapeHtml(ex.label)}" disabled>${ICON_SKIP_START}</button>
                    <button type="button" class="btn btn-xs btn-primary ff-card-play-btn" data-ff-card-id="${escapeHtml(ex.id)}" title="Play or pause solution" aria-label="Play solution for ${escapeHtml(ex.label)}">${ICON_PLAY}</button>
                    <button type="button" class="btn btn-xs ff-card-next-btn" data-ff-card-id="${escapeHtml(ex.id)}" title="Step forward 1 move" aria-label="Step forward for ${escapeHtml(ex.label)}">${ICON_STEP_FORWARD}</button>
                    <button type="button" class="btn btn-xs ff-sim-btn" data-ff-idx="${idx}" data-tooltip="Simulate this pattern in an interactive 3D popup" aria-label="Simulate ${escapeHtml(ex.label)} in 3D popup">${ICON_POPUP_SIM}<span>Sim</span></button>
                  </div>
                </div>
                <p class="ff-example-note">${escapeHtml(ex.note)}</p>
              </div>
            `).join('')}
          </div>
        </section>

        <div class="guide-grid">
          <section class="guide-card">
            <h3 class="guide-card-title">&#x1F50D; Spotting 0&ndash;3 Move Faces in Inspection</h3>
            <ul class="guide-list">
              <li><strong>Scan for 2 or 3 matching color stickers first:</strong> With 6-color neutrality, nearly every scramble starts with a 2-piece bar on one face.</li>
              <li><strong>Never build a bad bar blindly:</strong> Watch whether placing the 4th corner keeps the existing bar (<code>Adj Bar → EG-1</code>) or creates a full solved layer (<code>CLL</code>).</li>
              <li><strong>Track your bottom state BEFORE OLL:</strong> Spot whether D is <code>Solved</code>, <code>Bar</code>, or <code>Diag</code> during the last move of 1st face so there is zero pause before PBL or EG!</li>
            </ul>
          </section>
          <section class="guide-card">
            <h3 class="guide-card-title">&#x1F308; Color Neutrality Benchmarks (Ortega &amp; EG)</h3>
            <ul class="guide-list">
              <li><strong>99.8% of scrambles</strong> have a 1st Face in <strong>&le; 4 moves</strong> (average <strong>3.1 moves</strong>) across 6 colors.</li>
              <li>Enable <strong>All 6 (CN)</strong> in Settings / Solve Widget, then drill <strong>Practice → 1st Face</strong> under 15s WCA inspection!</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  `;
}

const MAX_FF_3D = 6;

const ffCards3d = {
  cards: new Map(),
  lru: [],
  observer: null,
  gen: 0,
  getSimSpeed: () => 1,
  getShowReflection: () => true
};

export function teardownFirstFace3d() {
  ffCards3d.gen++;
  if (ffCards3d.observer) {
    try { ffCards3d.observer.disconnect(); } catch {}
    ffCards3d.observer = null;
  }
  for (const entry of ffCards3d.cards.values()) {
    entry.loadGen++;
    entry.pendingSeek = false;
    entry.mountPromise = null;
    if (entry.displayEl) {
      try {
        entry.displayEl.player?.pause?.();
        entry.displayEl.remove?.();
      } catch {}
      entry.displayEl = null;
    }
    entry.indexer = null;
  }
  ffCards3d.cards.clear();
  ffCards3d.lru = [];
}

export function syncFirstFaceSpeed(spd) {
  for (const entry of ffCards3d.cards.values()) {
    if (entry.displayEl?.player) {
      try {
        entry.displayEl.player.tempoScale = spd;
      } catch {}
    }
  }
}

function touchFfLru(id) {
  const idx = ffCards3d.lru.indexOf(id);
  if (idx >= 0) ffCards3d.lru.splice(idx, 1);
  ffCards3d.lru.push(id);
  while (ffCards3d.lru.length > MAX_FF_3D) {
    let victimIdx = ffCards3d.lru.findIndex(candId => {
      const c = ffCards3d.cards.get(candId);
      return c && !c.intersecting && !c.playing;
    });
    if (victimIdx < 0) {
      victimIdx = ffCards3d.lru.findIndex(candId => {
        const c = ffCards3d.cards.get(candId);
        return candId !== id && (!c || !c.playing);
      });
    }
    if (victimIdx < 0) break;
    const [victimId] = ffCards3d.lru.splice(victimIdx, 1);
    const victim = ffCards3d.cards.get(victimId);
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
        victim.wrapEl.removeAttribute('data-ff-mounted');
        victim.wrapEl.innerHTML = '<span class="study-visual-loading">3D Cube</span>';
      }
    }
  }
}

async function ensureFirstFaceCardMounted(entry) {
  if (!entry || entry.gen !== ffCards3d.gen || !entry.wrapEl?.isConnected) return null;
  if (entry.displayEl) {
    touchFfLru(entry.id);
    return entry.displayEl;
  }
  if (entry.mountPromise) return entry.mountPromise;

  const lGen = ++entry.loadGen;
  const gGen = entry.gen;
  entry.mountPromise = (async () => {
    try {
      const SD = await getFlbScrambleDisplay();
      if (!SD || lGen !== entry.loadGen || gGen !== ffCards3d.gen || !entry.wrapEl?.isConnected) return null;

      const spd = Number(ffCards3d.getSimSpeed ? ffCards3d.getSimSpeed() : 1) || 1;
      const showRefl = ffCards3d.getShowReflection ? ffCards3d.getShowReflection() : true;

      const el = new SD();
      el.event = '222';
      el.visualization = '3D';
      el.scramble = entry.combinedMoves.join(' ');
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
      entry.wrapEl.dataset.ffMounted = 'true';
      entry.displayEl = el;
      touchFfLru(entry.id);
      void applyColorsTo3DCube(el);

      if (el.player?.experimentalModel) {
        el.player.experimentalModel.indexer.addFreshListener((idx) => {
          if (entry.displayEl === el) entry.indexer = idx;
        });
        el.player.experimentalModel.detailedTimelineInfo.addFreshListener((info) => {
          if (entry.displayEl !== el || entry.pendingSeek || !entry.indexer || entry.gen !== ffCards3d.gen) return;
          try {
            if (info.atStart || info.timestamp <= 0) {
              if (entry.setupCount > 0) void seekFirstFaceEntry(entry, entry.setupCount);
              else {
                entry.moveCount = 0;
                updateFirstFaceCardUi(entry, entry.playing);
              }
              return;
            }
            if (info.atEnd) {
              entry.moveCount = entry.combinedMoves.length;
              updateFirstFaceCardUi(entry, entry.playing);
              return;
            }
            const mIdx = entry.indexer.timestampToIndex(info.timestamp);
            const nextCount = mIdx + 1;
            if (nextCount < entry.setupCount) {
              void seekFirstFaceEntry(entry, entry.setupCount);
              return;
            }
            entry.moveCount = nextCount;
            updateFirstFaceCardUi(entry, entry.playing);
          } catch {}
        });
        el.player.experimentalModel.coarseTimelineInfo.addFreshListener((info) => {
          if (entry.displayEl !== el || entry.gen !== ffCards3d.gen) return;
          updateFirstFaceCardUi(entry, Boolean(info.playing));
        });

        void el.player.experimentalModel.indexer.get().then((idx) => {
          if (entry.displayEl === el && entry.gen === ffCards3d.gen) {
            entry.indexer = idx;
            entry.moveCount = seekPlayerWithIndexer(el, idx, entry.setupCount, entry.combinedMoves.length, entry.setupCount);
            updateFirstFaceCardUi(entry, false);
          }
        }).catch(() => {});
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

function updateFirstFaceCardUi(entry, playing) {
  entry.playing = Boolean(playing);
  const cardEl = entry.cardEl;
  if (!cardEl) return;
  const startBtn = cardEl.querySelector('.ff-card-start-btn');
  const playBtn = cardEl.querySelector('.ff-card-play-btn');
  const nextBtn = cardEl.querySelector('.ff-card-next-btn');
  const total = entry.combinedMoves.length;
  const algTotal = entry.algMoves.length;

  if (startBtn) startBtn.disabled = entry.moveCount <= entry.setupCount || algTotal === 0;
  if (nextBtn) nextBtn.disabled = entry.moveCount >= total || algTotal === 0;
  if (playBtn) {
    playBtn.disabled = algTotal === 0;
    playBtn.classList.toggle('is-playing', entry.playing);
    if (entry.playing) {
      playBtn.innerHTML = ICON_PAUSE;
      playBtn.setAttribute('aria-label', 'Pause solution');
    } else if (algTotal > 0 && entry.moveCount >= total) {
      playBtn.innerHTML = ICON_REPLAY;
      playBtn.setAttribute('aria-label', 'Replay solution');
    } else {
      playBtn.innerHTML = ICON_PLAY;
      playBtn.setAttribute('aria-label', 'Play solution');
    }
  }
}

async function seekFirstFaceEntry(entry, targetCount) {
  const el = entry.displayEl;
  if (!el?.player) return;
  const lGen = entry.loadGen;
  entry.pendingSeek = true;
  try {
    el.player.pause();
    if (!entry.indexer) {
      entry.indexer = await el.player.experimentalModel.indexer.get();
    }
    if (lGen !== entry.loadGen || entry.gen !== ffCards3d.gen || entry.displayEl !== el) return;
    entry.moveCount = seekPlayerWithIndexer(el, entry.indexer, entry.setupCount, entry.combinedMoves.length, targetCount);
    updateFirstFaceCardUi(entry, false);
  } catch {} finally {
    if (lGen === entry.loadGen) entry.pendingSeek = false;
  }
}

export async function mountFirstFaceCards3d(container, { getSimSpeed = () => 1, getShowReflection = () => true } = {}) {
  if (!container || typeof window === 'undefined') return;
  const wraps = container.querySelectorAll('.ff-example-3d-wrap');
  if (!wraps.length) return;

  teardownFirstFace3d();
  const curGen = ffCards3d.gen;
  ffCards3d.getSimSpeed = getSimSpeed;
  ffCards3d.getShowReflection = getShowReflection;

  for (const wrapEl of wraps) {
    if (!wrapEl.isConnected || curGen !== ffCards3d.gen) continue;
    const id = wrapEl.dataset.ffCardId;
    const rawScramble = wrapEl.dataset.ffScramble || '';
    const rawMoves = wrapEl.dataset.ffMoves || '';
    if (!id) continue;

    const parsedSetup = parseScrambleInput(rawScramble);
    const setupMoves = parsedSetup.ok ? parsedSetup.moves : cleanAlg(rawScramble).split(/\s+/).filter(Boolean);
    const parsedAlg = parseScrambleInput(rawMoves);
    const algMoves = parsedAlg.ok ? parsedAlg.moves : cleanAlg(rawMoves).split(/\s+/).filter(Boolean);
    const combinedMoves = [...setupMoves, ...algMoves];

    const entry = {
      id,
      wrapEl,
      cardEl: wrapEl.closest('.ff-example-card'),
      displayEl: null,
      indexer: null,
      setupCount: setupMoves.length,
      algMoves,
      combinedMoves,
      moveCount: setupMoves.length,
      pendingSeek: false,
      playing: false,
      intersecting: false,
      mountPromise: null,
      loadGen: 0,
      gen: curGen
    };
    ffCards3d.cards.set(id, entry);
  }

  if (typeof IntersectionObserver !== 'undefined') {
    const obs = new IntersectionObserver((entries) => {
      if (curGen !== ffCards3d.gen) return;
      for (const io of entries) {
        const id = io.target?.getAttribute?.('data-ff-card-id') || io.target?.dataset?.ffCardId;
        const entry = id ? ffCards3d.cards.get(id) : null;
        if (!entry) continue;
        entry.intersecting = Boolean(io.isIntersecting);
        if (io.isIntersecting) {
          void ensureFirstFaceCardMounted(entry);
        }
      }
    }, { rootMargin: '140px 0px', threshold: 0.01 });
    ffCards3d.observer = obs;
    wraps.forEach(w => obs.observe(w));
  } else {
    let mounted = 0;
    for (const entry of ffCards3d.cards.values()) {
      if (mounted >= MAX_FF_3D) break;
      entry.intersecting = true;
      mounted++;
      void ensureFirstFaceCardMounted(entry);
    }
  }
}

export function bindFirstFaceStudyEvents(container, { onQuickSimSolutions, getSimSpeed, getShowReflection } = {}) {
  void mountFirstFaceCards3d(container, { getSimSpeed, getShowReflection });

  container.querySelectorAll('.ff-card-reset-3d-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = ffCards3d.cards.get(btn.dataset.ffCardId);
      if (!entry) return;
      void ensureFirstFaceCardMounted(entry).then(el => {
        if (el) void resetDisplayCamera(el);
      });
    });
  });

  container.querySelectorAll('.ff-card-start-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = ffCards3d.cards.get(btn.dataset.ffCardId);
      if (!entry) return;
      void ensureFirstFaceCardMounted(entry).then(el => {
        if (el) void seekFirstFaceEntry(entry, entry.setupCount);
      });
    });
  });

  container.querySelectorAll('.ff-card-play-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = ffCards3d.cards.get(btn.dataset.ffCardId);
      if (!entry || entry.algMoves.length === 0) return;
      void ensureFirstFaceCardMounted(entry).then(el => {
        if (!el?.player?.controller) return;
        for (const [id, other] of ffCards3d.cards.entries()) {
          if (id !== entry.id && other.playing && other.displayEl?.player) {
            try { other.displayEl.player.pause(); } catch {}
          }
        }
        if (entry.moveCount >= entry.combinedMoves.length || entry.moveCount < entry.setupCount) {
          void seekFirstFaceEntry(entry, entry.setupCount).then(() => {
            setTimeout(() => { try { entry.displayEl?.player?.play?.(); } catch {} }, 40);
          });
          return;
        }
        try { entry.displayEl.player.controller.togglePlay(); } catch {}
      });
    });
  });

  container.querySelectorAll('.ff-card-next-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const entry = ffCards3d.cards.get(btn.dataset.ffCardId);
      if (!entry || entry.moveCount >= entry.combinedMoves.length) return;
      void ensureFirstFaceCardMounted(entry).then(el => {
        if (!el?.player?.controller) return;
        try {
          el.player.pause();
          el.player.controller.animationController.play({ direction: 1, untilBoundary: 'move' });
        } catch {}
      });
    });
  });

  container.querySelectorAll('.ff-sim-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.ffIdx) || 0;
      onQuickSimSolutions?.({
        puzzle: '222',
        scramble: FIRST_FACE_EXAMPLES[idx]?.scramble || '',
        solutions: FIRST_FACE_EXAMPLES.map(ex => ({
          label: ex.label,
          shortLabel: `${ex.moveCount}m ${ex.bottomPerm === 'Layer Solved' ? 'Solved' : ex.bottomPerm}`,
          face: ex.face,
          moves: ex.moves,
          moveCount: ex.moveCount,
          inspection: ex.inspection,
          bottomPerm: ex.bottomPerm,
          caseId: ex.caseId,
          scramble: ex.scramble,
          note: ex.note
        })),
        activeIndex: idx,
        title: '2x2 1st Face Examples (Ortega / EG)'
      });
    });
  });
}

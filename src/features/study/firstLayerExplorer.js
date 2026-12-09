// Dedicated interactive visualizers, explorers, guides & quizzes for 2x2 1st Face and 1st Layer (Bottom-Piece Case Groups)

import { FIRST_LAYER_BAR_STATS, FIRST_LAYER_TWO_LOOK } from '../../data/firstLayerBarData.js';
import {
  FIRST_LAYER_DIAG_CASES,
  FIRST_LAYER_THREE_BOTTOM_CASES,
  FIRST_LAYER_BAR_PURE_CASES
} from '../../data/firstLayerBottomData.js';
import { renderFirstLayer3dSvg } from '../../cube/firstLayer3dSvg.js';
import { escapeHtml } from '../../services/htmlUtils.js';
import { maxOf } from '../../services/solveStats.js';
import {
  ICON_SKIP_START,
  ICON_STEP_BACK,
  ICON_PLAY,
  ICON_STEP_FORWARD,
  ICON_SKIP_END,
  ICON_RESET_ANGLE,
  ICON_POPUP_SIM,
  ICON_DIAGRAM,
  renderIconLegendHtml
} from '../../ui/transportIcons.js';
import {
  TOTAL_LAYER_CASES,
  QUIZ_GROUP_ORDER,
  EXPLORER_GROUP_TABS,
  QUIZ_GROUP_TABS,
  normalizeGroupId,
  getCasesForGroup,
  getGroupBanner,
  getExplorerPool,
  hasWrongSlotWhiteDown,
  getCaseCodeBadge,
  getCasePrimaryMoves,
  usesSledgeHedgeShorthand,
  getCaseMoveCount,
  getCaseCornerOverlay,
  RIM_BAR_CASES,
  whiteDirLabel,
  renderTopBottomMapSvg,
  renderRFaceSideSvg
} from './firstLayerSvgDiagrams.js';
import {
  FIRST_FACE_EXAMPLES,
  renderFirstFaceStudyHtml,
  bindFirstFaceStudyEvents
} from './firstFaceStudyView.js';
import {
  getGridCardAlgMode,
  teardownGrid3d,
  teardownFirstLayerExplorer3d,
  syncFirstLayerExplorerSpeed,
  mountFirstLayerGrid3d,
  mountFirstLayerExplorer3d
} from './firstLayer3dController.js';

export {
  FIRST_FACE_EXAMPLES,
  renderTopBottomMapSvg,
  renderRFaceSideSvg,
  renderFirstFaceStudyHtml,
  bindFirstFaceStudyEvents,
  teardownFirstLayerExplorer3d,
  syncFirstLayerExplorerSpeed,
  mountFirstLayerExplorer3d
};

// ============================================================================
// 2. 1st Layer (Cases Grid, 3D + 2D Explorer, Recognition & 2-Look Guide)
// ============================================================================
export function createFirstLayerExplorerState() {
  return {
    subTab: 'quiz', // 'quiz' | 'explorer' | 'guide'
    explorerGroup: 'two-bar', // 'two-bar' | 'two-diag' | 'three-bottom'
    activeShape: 'right-edge',
    activeCaseId: 'flb-01',
    explorerAlgMode: 'primary', // 'primary' | 'trigger'
    quizPerspective: 'shape', // 'shape' | 'roadmap' | 'technique'
    quizGroups: new Set(), // empty Set = All (114) across 2 & 3 bottom-piece groups
    quizChapter: 'all', // sub-chapter / roadmap level / technique filter
    quizBucket: 'all',
    quizMoves: 'all'
  };
}

const EXPLORER_SHAPES_BY_GROUP = {
  'two-bar': [
    {
      bucketLabel: 'Both on Top (27)',
      shapes: [
        { id: 'right-edge', label: 'Right Edge (UBR)', count: 9 },
        { id: 'diagonal', label: 'Diagonal (UBL)', count: 9 },
        { id: 'front-edge', label: 'Front Edge (UFL)', count: 9 }
      ]
    },
    {
      bucketLabel: '1 Top + 1 Bottom (30)',
      shapes: [
        { id: 'bp-twisted', label: 'BP Twisted (6)', count: 6 },
        { id: 'fp-twisted', label: 'FP Twisted (6)', count: 6 },
        { id: 'fp-in-back', label: 'FP in Back (9)', count: 9 },
        { id: 'bp-in-front', label: 'BP in Front (9)', count: 9 }
      ]
    },
    {
      bucketLabel: 'Both on Bottom (13)',
      shapes: [
        { id: 'in-place-twist', label: 'In-Place Twist (4)', count: 4 },
        { id: 'bottom-swap', label: 'Bottom Swap (9)', count: 9 }
      ]
    }
  ],
  'two-diag': [
    {
      bucketLabel: 'Both on Top (15)',
      shapes: [
        { id: 'adj-top', label: 'Adjacent Top (9)', count: 9 },
        { id: 'diag-top', label: 'Diagonal Top (6)', count: 6 }
      ]
    },
    {
      bucketLabel: '1 Top + 1 Bottom (15)',
      shapes: [
        { id: 'one-twisted', label: '1 Top + 1 Twisted (6)', count: 6 },
        { id: 'one-wrong', label: '1 Top + 1 Wrong Slot (9)', count: 9 }
      ]
    },
    {
      bucketLabel: 'Both on Bottom (9)',
      shapes: [
        { id: 'in-place-twist', label: 'In-Place Twist (3)', count: 3 },
        { id: 'bottom-swap', label: 'Bottom Swap (6)', count: 6 }
      ]
    }
  ],
  'three-bottom': [
    {
      bucketLabel: '3 Solved Bottom · Only DFR Unsolved (5)',
      shapes: [
        { id: 'bp-solved', label: 'Top Corner UFR (3)', count: 3 },
        { id: 'in-place-twist', label: 'Twisted in Place (2)', count: 2 }
      ]
    }
  ]
};

const ALL_LAYER_114_CASES = [
  ...FIRST_LAYER_BAR_PURE_CASES,
  ...FIRST_LAYER_DIAG_CASES,
  ...FIRST_LAYER_THREE_BOTTOM_CASES
];

const QUIZ_CHAPTERS_BY_GROUP = {
  'two-bar': [
    { id: 'two-bar:right-edge', grp: 'two-bar', subShape: 'right-edge', label: 'Bar · Right Edge (UBR)', shortLabel: 'Right Edge (9)' },
    { id: 'two-bar:front-edge', grp: 'two-bar', subShape: 'front-edge', label: 'Bar · Front Edge (UFL)', shortLabel: 'Front Edge (9)' },
    { id: 'two-bar:diagonal', grp: 'two-bar', subShape: 'diagonal', label: 'Bar · Diagonal Top (UBL)', shortLabel: 'Diagonal Top (9)' },
    { id: 'two-bar:bp-twisted', grp: 'two-bar', subShape: 'bp-twisted', label: 'Bar · BP Twisted', shortLabel: 'BP Twisted (6)' },
    { id: 'two-bar:fp-twisted', grp: 'two-bar', subShape: 'fp-twisted', label: 'Bar · FP Twisted', shortLabel: 'FP Twisted (6)' },
    { id: 'two-bar:fp-in-back', grp: 'two-bar', subShape: 'fp-in-back', label: 'Bar · FP in Back', shortLabel: 'FP in Back (9)' },
    { id: 'two-bar:bp-in-front', grp: 'two-bar', subShape: 'bp-in-front', label: 'Bar · BP in Front', shortLabel: 'BP in Front (9)' },
    { id: 'two-bar:in-place-twist', grp: 'two-bar', subShape: 'in-place-twist', label: 'Bar · In-Place Twist', shortLabel: 'Bar Twist (4)' },
    { id: 'two-bar:bottom-swap', grp: 'two-bar', subShape: 'bottom-swap', label: 'Bar · Bottom Swap', shortLabel: 'Bar Swap (9)' }
  ],
  'two-diag': [
    { id: 'two-diag:adj-top', grp: 'two-diag', subShape: 'adj-top', label: 'Diag · Adjacent Top', shortLabel: 'Diag Adj Top (9)' },
    { id: 'two-diag:diag-top', grp: 'two-diag', subShape: 'diag-top', label: 'Diag · Diagonal Top', shortLabel: 'Diag Opposite (6)' },
    { id: 'two-diag:one-twisted', grp: 'two-diag', subShape: 'one-twisted', label: 'Diag · 1 Top + 1 Twisted', shortLabel: 'Diag Twisted (6)' },
    { id: 'two-diag:one-wrong', grp: 'two-diag', subShape: 'one-wrong', label: 'Diag · 1 Top + 1 Wrong Slot', shortLabel: 'Diag Wrong Slot (9)' },
    { id: 'two-diag:in-place-twist', grp: 'two-diag', subShape: 'in-place-twist', label: 'Diag · In-Place Twist', shortLabel: 'Diag Twist (3)' },
    { id: 'two-diag:bottom-swap', grp: 'two-diag', subShape: 'bottom-swap', label: 'Diag · Bottom Swap', shortLabel: 'Diag Swap (6)' }
  ],
  'three-bottom': [
    { id: 'three-bottom:bp-solved', grp: 'three-bottom', subShape: 'bp-solved', label: '3-Bottom · Top Corner UFR', shortLabel: '3B Top (3)' },
    { id: 'three-bottom:in-place-twist', grp: 'three-bottom', subShape: 'in-place-twist', label: '3-Bottom · Twisted in Place', shortLabel: '3B Twist (2)' }
  ]
};

const ROADMAP_LEVELS = [
  {
    id: 'level-1',
    title: 'Level 1 · Beginner Essentials (1–3 Moves · 24 Cases)',
    shortLabel: 'L1: Beginner (24)',
    desc: 'Start here: all 5 single-corner finishes (3 in Bottom), the 3 one-move Rim Bars, and the 16 instant 3-move Bar joins.'
  },
  {
    id: 'level-2',
    title: 'Level 2 · Intermediate · Core 5-Move Bar (42 Cases)',
    shortLabel: 'L2: Intermediate (42)',
    desc: 'Build a Bar in 1–2 inspection moves (~87% of scrambles with Color Neutrality), then finish cleanly in 5 alternating <R, U> turns.'
  },
  {
    id: 'level-3',
    title: 'Level 3 · Advanced · Diagonal Layer (39 Cases)',
    shortLabel: 'L3: Diagonal (39)',
    desc: 'When your best color forms a diagonal pair instead of an adjacent Bar, solve both remaining corners rotationlessly in 3–6 <R, U, F> moves.'
  },
  {
    id: 'level-4',
    title: 'Level 4 · Master · 7-Move Bar & Trigger Shortcuts (9 Cases)',
    shortLabel: 'L4: Master (9)',
    desc: 'The longest <R, U> Bar cases plus fast Sledge/Hedge and RUF shortcuts for true 1-look layer execution.'
  }
];

function getCaseRoadmapLevel(c) {
  const grp = c.group || 'two-bar';
  const mv = getCaseMoveCount(c);
  if (grp === 'three-bottom' || (grp === 'two-bar' && (c.isRimBar || mv <= 3))) return 'level-1';
  if (grp === 'two-bar' && mv === 5) return 'level-2';
  if (grp === 'two-diag') return 'level-3';
  return 'level-4';
}

const TECHNIQUE_GROUPS = [
  {
    id: 'rim-bar',
    title: 'One-Move Rim Bars (3 Cases)',
    shortLabel: '1m Rim Bar (3)',
    desc: 'Both White stickers sit lined up on the Right rim — a single R / R\' / R2 turn drops the Bar into place.'
  },
  {
    id: 'pair-drop',
    title: '3-Move Pair & Drop (16 Cases)',
    shortLabel: '3m Pair & Drop (16)',
    desc: 'One quick R turn aligns the corners into a Rim Bar, followed by U and the closing R turn.'
  },
  {
    id: 'last-corner',
    title: 'Last-Corner Finishes · 3 in Bottom (5 Cases)',
    shortLabel: 'Last Corner (5)',
    desc: 'Only DFR remains unsolved. Use Righty / Inverse Righty or the clean <R, U> finish before CLL.'
  },
  {
    id: 'top-pairings',
    title: 'Setup → Join (Both Corners on Top)',
    shortLabel: 'Setup → Join Top',
    desc: 'Align one corner on U so both top corners pair into a Bar or 3-move insert without disturbing bottom pieces.'
  },
  {
    id: 'extract-twisted',
    title: 'Extract & Pair (Twisted in Place)',
    shortLabel: 'Extract Twist',
    desc: 'Pop a misoriented bottom corner into U while keeping the solved anchor intact, pairing it with the top corner on the way down.'
  },
  {
    id: 'extract-wrong',
    title: 'Extract & Pair (Wrong Bottom Slot)',
    shortLabel: 'Extract Wrong Slot',
    desc: 'Kick out the corner sitting in the wrong bottom slot using <R, U, F> without breaking already-solved bottom corners.'
  },
  {
    id: 'bottom-swaps',
    title: 'Bottom Swaps & Double Twists',
    shortLabel: 'Bottom Swaps',
    desc: 'Both unsolved corners sit in the bottom layer — compare R2 U R2 swaps against Sledge/Hedge ergonomic alternatives.'
  }
];

function getCaseTechniqueId(c) {
  const grp = c.group || 'two-bar';
  const mv = getCaseMoveCount(c);
  if (grp === 'three-bottom') return 'last-corner';
  if (grp === 'two-bar' && c.isRimBar) return 'rim-bar';
  if (grp === 'two-bar' && mv <= 3) return 'pair-drop';
  if (c.bucket === 'both-top') return 'top-pairings';
  if (c.subShape === 'bp-twisted' || c.subShape === 'fp-twisted' || c.subShape === 'one-twisted') return 'extract-twisted';
  if (c.subShape === 'fp-in-back' || c.subShape === 'bp-in-front' || c.subShape === 'one-wrong') return 'extract-wrong';
  return 'bottom-swaps';
}


function getMovePillClass(mv) {
  if (mv <= 2) return 'm1';
  if (mv <= 4) return 'm3';
  if (mv <= 6) return 'm5';
  return 'm7';
}

function getMoveBadgeClass(mv) {
  if (mv <= 3) return 'badge-solved';
  if (mv >= 7) return 'badge-warning';
  return 'badge-case';
}

function getVariantButtonLabel(c) {
  if (c.group === 'two-diag') {
    return `<span class="flb-tag-a">FL:${escapeHtml(c.flSlot)}(${escapeHtml(c.flWhite)})</span><span class="flb-tag-b">BR:${escapeHtml(c.brSlot)}(${escapeHtml(c.brWhite)})</span>`;
  }
  return `<span class="flb-tag-a">A:${escapeHtml(c.fpWhite)}</span><span class="flb-tag-b">B:${escapeHtml(c.bpWhite)}</span>`;
}

function getExplorerTitleHtml(c) {
  if (c.group === 'two-diag') {
    return `Diagonal Anchor <code>DBL+DFR</code> &middot; <code>DFL</code> at <code>${escapeHtml(c.flSlot)}</code> (<strong>${escapeHtml(c.flWhite)}</strong>) &middot; <code>DBR</code> at <code>${escapeHtml(c.brSlot)}</code> (<strong>${escapeHtml(c.brWhite)}</strong>)`;
  }
  return `FP (A) at <code>${escapeHtml(c.fpSlot)}</code> (White: <strong>${escapeHtml(whiteDirLabel(c.fpWhite))}</strong>) &middot; BP (B) at <code>${escapeHtml(c.bpSlot)}</code> (White: <strong>${escapeHtml(whiteDirLabel(c.bpWhite))}</strong>)`;
}

export function renderFirstLayerStudyHtml(state, currentSpeed = 1) {
  const activeTab = state.subTab || 'quiz';
  return `
    <div class="flb-wrap">
      <div class="flb-subtabs" role="tablist" aria-label="1st Layer Study Tools">
        <button type="button" class="flb-subtab-btn ${activeTab === 'quiz' ? 'active' : ''}" data-flb-tab="quiz" role="tab" aria-selected="${activeTab === 'quiz'}" data-tooltip="Browse interactive 3D case cards grouped by bottom pieces">&#x1F4CB; Cases Grid (${TOTAL_LAYER_CASES})</button>
        <button type="button" class="flb-subtab-btn ${activeTab === 'explorer' ? 'active' : ''}" data-flb-tab="explorer" role="tab" aria-selected="${activeTab === 'explorer'}" data-tooltip="Inspect 3D model alongside Top/Bottom and R-Face 2D recognition diagrams">&#x1F9ED; Case Explorer (3D + 2D)</button>
        <button type="button" class="flb-subtab-btn ${activeTab === 'guide' ? 'active' : ''}" data-flb-tab="guide" role="tab" aria-selected="${activeTab === 'guide'}" data-tooltip="Rim Bar recognition cues, group breakdown chart, and 2-Look fallback triggers">&#x1F4D6; Recognition &amp; 2-Look Guide</button>
      </div>

      <div class="flb-tab-panel">
        ${activeTab === 'quiz' ? renderQuizTab(state) : ''}
        ${activeTab === 'explorer' ? renderExplorerTab(state, currentSpeed) : ''}
        ${activeTab === 'guide' ? renderGuideTab() : ''}
      </div>
    </div>
  `;
}

function renderExplorerTab(state, currentSpeed = 1) {
  const explorerGroup = normalizeGroupId(state.explorerGroup || 'two-bar');
  state.explorerGroup = explorerGroup;
  const groupCases = getCasesForGroup(explorerGroup);
  const pool = getExplorerPool(state);
  const activeCase = pool.find(c => c.id === state.activeCaseId) || pool[0];
  state.activeCaseId = activeCase.id;
  state.activeShape = activeCase.subShape;
  const activeIdx = pool.indexOf(activeCase);
  const shapeGroups = EXPLORER_SHAPES_BY_GROUP[explorerGroup] || EXPLORER_SHAPES_BY_GROUP['two-bar'];
  const hasTrig = Boolean(activeCase.fullTriggerAlg);
  const activeMode = hasTrig && state.explorerAlgMode === 'trigger' ? 'trigger' : 'primary';
  state.explorerAlgMode = activeMode;
  const primaryAlg = getCasePrimaryMoves(activeCase);
  const mvCount = getCaseMoveCount(activeCase);
  const speedNum = Number(currentSpeed) || 1;

  return `
    <div class="flb-explorer-layout">
      <!-- Left / Top Picker Panel -->
      <div class="flb-picker-panel">
        <div class="flb-explorer-group-bar" role="group" aria-label="Bottom-piece group">
          ${EXPLORER_GROUP_TABS.map(t => `
            <button type="button" class="flb-exp-group-btn ${explorerGroup === t.id ? 'active' : ''}" data-flb-exp-group="${t.id}" aria-pressed="${explorerGroup === t.id}">
              ${escapeHtml(t.label)}
            </button>
          `).join('')}
        </div>

        <div class="flb-picker-intro">
          ${escapeHtml(getGroupBanner(explorerGroup))}
        </div>

        <div class="flb-shape-groups">
          ${shapeGroups.map(grp => `
            <div class="flb-shape-group">
              <div class="flb-shape-group-label">${escapeHtml(grp.bucketLabel)}</div>
              <div class="flb-shape-pills">
                ${grp.shapes.map(sh => `
                  <button type="button" class="flb-shape-pill ${state.activeShape === sh.id ? 'active' : ''}" data-flb-shape="${sh.id}">
                    ${escapeHtml(sh.label)}
                  </button>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>

        <div class="flb-variant-picker">
          <div class="flb-variant-head">
            <span>Select Case in <strong>${escapeHtml(activeCase.subLabel)}</strong> (${pool.length} of ${groupCases.length}):</span>
          </div>
          <div class="flb-variant-grid">
            ${pool.map(c => {
              const mv = getCaseMoveCount(c);
              return `
                <button type="button" class="flb-variant-btn ${c.id === activeCase.id ? 'active' : ''} ${c.isRimBar ? 'is-rim' : ''}" data-flb-case="${c.id}">
                  <span class="flb-var-stickers">${getVariantButtonLabel(c)}</span>
                  <span class="flb-var-moves ${getMovePillClass(mv)}">${mv}m</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </div>

      <!-- Right Live 3D + 2D Diagrams + Solution Panel -->
      <div class="flb-detail-panel">
        <div class="flb-detail-head">
          <div>
            <div class="flb-detail-kicker">${escapeHtml(activeCase.bucketLabel)} &bull; Case ${escapeHtml(getCaseCodeBadge(activeCase))} (${activeCase.index} of ${groupCases.length})</div>
            <h3 class="flb-detail-title">${getExplorerTitleHtml(activeCase)}</h3>
          </div>
          <div class="flb-detail-nav">
            <button type="button" class="btn btn-xs" id="flbPrevVariantBtn" ${activeIdx <= 0 ? 'disabled' : ''}>&larr; Prev</button>
            <span class="flb-nav-pos">${activeIdx + 1} / ${pool.length}</span>
            <button type="button" class="btn btn-xs" id="flbNextVariantBtn" ${activeIdx >= pool.length - 1 ? 'disabled' : ''}>Next &rarr;</button>
          </div>
        </div>

        <div class="flb-explorer-visuals-grid">
          <div class="flb-explorer-3d-card">
            <div class="flb-explorer-3d-head">
              <span class="flb-3d-card-label">Live 3D Model</span>
              <button type="button" class="btn btn-xs" id="flbReset3dBtn" data-tooltip="Reset 3D camera orientation" aria-label="Reset 3D camera orientation">${ICON_RESET_ANGLE}<span>Reset 3D</span></button>
            </div>
            <div class="flb-explorer-3d-wrap" id="flbDetail3dWrap">
              <span class="study-visual-loading">Loading 3D...</span>
            </div>
            ${hasTrig ? `
              <div class="flb-alg-mode-switcher" role="group" aria-label="Choose algorithm to preview">
                <button type="button" class="flb-alg-mode-btn ${activeMode === 'primary' ? 'active' : ''}" data-flb-alg-mode="primary">${activeCase.ruMoves != null ? '&lt;R, U&gt;' : '&lt;R, U, F&gt;'} (${mvCount}m)</button>
                <button type="button" class="flb-alg-mode-btn ${activeMode === 'trigger' ? 'active' : ''}" data-flb-alg-mode="trigger">${usesSledgeHedgeShorthand(activeCase.triggerDisplay) ? 'Trigger' : 'Alt'} (${escapeHtml(activeCase.triggerDisplay)})</button>
              </div>
            ` : ''}
            <div class="study-mini-sim-bar" role="group" aria-label="Inline 3D 1st layer playback">
              <button type="button" class="btn btn-xs btn-icon-only study-mini-btn" id="flbMiniStartBtn" data-tooltip="Jump to case start" aria-label="Jump to case start">${ICON_SKIP_START}</button>
              <button type="button" class="btn btn-xs btn-icon-only study-mini-btn" id="flbMiniPrevBtn" data-tooltip="Step back 1 move" aria-label="Step back 1 move">${ICON_STEP_BACK}</button>
              <button type="button" class="btn btn-xs btn-icon-only btn-primary study-mini-play-btn" id="flbMiniPlayBtn" data-play-state="play" data-tooltip="Play / Pause solution" aria-label="Play solution">${ICON_PLAY}</button>
              <button type="button" class="btn btn-xs btn-icon-only study-mini-btn" id="flbMiniNextBtn" data-tooltip="Step forward 1 move" aria-label="Step forward 1 move">${ICON_STEP_FORWARD}</button>
              <button type="button" class="btn btn-xs btn-icon-only study-mini-btn" id="flbMiniEndBtn" data-tooltip="Jump to solved end" aria-label="Jump to solved end">${ICON_SKIP_END}</button>
              <button type="button" class="btn btn-xs study-mini-speed-btn" id="flbMiniSpeedBtn" data-tooltip="Cycle 3D playback pace (site-wide)" aria-label="Playback pace ${speedNum}x">${speedNum}x</button>
            </div>
            <div class="study-mini-step-status" id="flbMiniStepStatus" aria-live="polite">Ready</div>
          </div>

          <div class="flb-dual-svg-stack">
            <div class="flb-svg-card">
              ${renderTopBottomMapSvg(activeCase)}
            </div>
            <div class="flb-svg-card">
              ${renderRFaceSideSvg(activeCase)}
            </div>
          </div>
        </div>

        <div class="flb-sol-card">
          <div class="flb-sol-main">
            <div class="flb-sol-row ${activeMode === 'primary' ? 'is-selected' : ''}">
              <span class="flb-sol-label">${activeCase.ruMoves != null ? 'Optimal <R, U>:' : 'Optimal <R, U, F>:'}</span>
              <span class="flb-sol-alg">${escapeHtml(primaryAlg)}</span>
              <span class="badge ${getMoveBadgeClass(mvCount)}">${mvCount} move${mvCount === 1 ? '' : 's'}${activeCase.ruStartAuf || activeCase.startAuf ? ` (+${escapeHtml(activeCase.ruStartAuf || activeCase.startAuf)} AUF)` : ''}</span>
              ${hasTrig ? `<button type="button" class="btn btn-xs ${activeMode === 'primary' ? 'btn-primary' : ''}" data-flb-alg-mode="primary" aria-pressed="${activeMode === 'primary'}">${activeMode === 'primary' ? 'Previewing' : 'Sim &lt;R, U&gt;'}</button>` : ''}
              ${activeCase.isRimBar ? `<span class="badge badge-solved">&#x2B50; ${escapeHtml(activeCase.rimBarType.toUpperCase())} RIM BAR</span>` : ''}
            </div>
            ${activeCase.triggerDisplay ? `
              <div class="flb-sol-row flb-sol-trig ${activeMode === 'trigger' ? 'is-selected' : ''}">
                <span class="flb-sol-label">${usesSledgeHedgeShorthand(activeCase.triggerDisplay) ? 'Trigger Alt:' : 'Ergonomic Alt:'}</span>
                <span class="flb-trig-mnemonic">${escapeHtml(activeCase.triggerDisplay)}</span>
                <span class="flb-trig-expanded">(${escapeHtml(activeCase.fullTriggerAlg)})</span>
                <button type="button" class="btn btn-xs ${activeMode === 'trigger' ? 'btn-primary' : ''}" data-flb-alg-mode="trigger" aria-pressed="${activeMode === 'trigger'}">${activeMode === 'trigger' ? 'Previewing Alt' : 'Sim Alt'}</button>
                ${usesSledgeHedgeShorthand(activeCase.triggerDisplay) ? `<span class="flb-trig-legend">S = R' F R F' &middot; H = F R' F' R</span>` : ''}
              </div>
            ` : ''}
            <p class="flb-sol-cue">${escapeHtml(activeCase.cue)}</p>
          </div>
          <div class="flb-sol-actions">
            <button type="button" class="btn btn-primary btn-small" id="flbSimActiveBtn" data-case-id="${activeCase.id}" data-tooltip="Open interactive 3D popup simulator for all ${pool.length} matching cases">
              ${ICON_POPUP_SIM}<span>Popup Sim (${pool.length})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderGuideTab() {
  const { total, averageRuMoves, moveCounts } = FIRST_LAYER_BAR_STATS;
  const maxBar = maxOf(Object.values(moveCounts));
  const distRows = [
    { moves: '1 move (Rim Bars)', count: moveCounts['1'], cls: 'm1', desc: "Front → R', Top → R2, Back → R" },
    { moves: '3 moves (Joins)', count: moveCounts['3'], cls: 'm3', desc: '1 R turn aligns into a Rim Bar after U-AUF' },
    { moves: '5 moves (Setup + Join)', count: moveCounts['5'], cls: 'm5', desc: 'Setup corner or break swap, then 3-move Join' },
    { moves: '7 moves (Mem / Triggers)', count: moveCounts['7'], cls: 'm7', desc: 'Often faster with Sledge/Hedge or Park-Left 2-Look' }
  ];

  return `
    <div class="guide-card-stack">
      <section class="guide-card guide-card-full">
        <h3 class="guide-card-title">&#x2B50; Core Visual Cue: The 3 One-Move Rim Bars</h3>
        <p>Hold the solved 2-corner bar on the Left (<code>DFL + DBL</code>). Looking straight at the <strong>R face</strong> (Front on left, Back on right), whenever <code>FP (A)</code> and <code>BP (B)</code> share the same outer rim edge in matching order, <strong>a single R move solves both!</strong></p>
        <div class="flb-rimbar-grid">
          ${RIM_BAR_CASES.map(c => `
            <div class="flb-rimbar-card">
              <div class="flb-rimbar-head">
                <strong>${escapeHtml((c.rimBarType || 'rim').toUpperCase())} RIM BAR → <code>${escapeHtml(c.ruAlg)}</code></strong>
                <button type="button" class="btn btn-xs flb-guide-sim-btn" data-guide-case="${c.id}" data-tooltip="Preview in 3D popup" aria-label="Simulate ${escapeHtml(c.rimBarType || 'rim')} rim bar in 3D popup">${ICON_POPUP_SIM}<span>Sim</span></button>
              </div>
              ${renderRFaceSideSvg(c)}
              <div class="flb-rimbar-sub">A@${c.fpSlot}/${c.fpWhite} + B@${c.bpSlot}/${c.bpWhite} &rarr; <code>${escapeHtml(c.fullRuAlg)}</code></div>
            </div>
          `).join('')}
        </div>
      </section>

      <div class="guide-grid">
        <section class="guide-card">
          <h3 class="guide-card-title">&#x1F4CA; 1st Layer Case Breakdown (${TOTAL_LAYER_CASES} Two- &amp; Three-Piece Cases) &amp; Bar &lt;R, U&gt; Distribution</h3>
          <div class="flb-guide-group-pills">
            <span class="flb-guide-group-pill">2 Bottom Bar: ${FIRST_LAYER_BAR_PURE_CASES.length}</span>
            <span class="flb-guide-group-pill">2 Bottom Diagonal: ${FIRST_LAYER_DIAG_CASES.length}</span>
            <span class="flb-guide-group-pill">3 in Bottom: ${FIRST_LAYER_THREE_BOTTOM_CASES.length}</span>
            <span class="flb-guide-group-pill is-cll">4 Solved &rarr; CLL</span>
          </div>
          <p class="hint" style="margin-bottom: 8px;">Starting with only 1 solved corner is easily avoided with Color Neutrality (~87%+ of scrambles start with an adjacent Bar) or reduced to a Bar in 1–2 intuitive moves.</p>
          <p class="hint" style="margin-bottom: 10px;">For Bar-on-Left finishes (Avg ${averageRuMoves} moves across 75 Bar + 3-in-Bottom setups), every optimal &lt;R, U&gt; alternates R &amp; U turns:</p>
          <div class="flb-chart">
            ${distRows.map(r => {
              const pct = Math.round((r.count / maxBar) * 100);
              return `
                <div class="flb-chart-row">
                  <div class="flb-chart-label">
                    <strong>${escapeHtml(r.moves)}</strong>
                    <span>${r.count} / ${total}</span>
                  </div>
                  <div class="flb-chart-track">
                    <div class="flb-chart-fill ${r.cls}" style="width: ${pct}%"></div>
                  </div>
                  <div class="flb-chart-desc">${escapeHtml(r.desc)}</div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <section class="guide-card">
          <h3 class="guide-card-title">&#x1F500; Level 1 Fallback: 2-Look Reduction (Option A &amp; B)</h3>
          <p><strong>${escapeHtml(FIRST_LAYER_TWO_LOOK.optionB.title)}</strong></p>
          <ul class="guide-list">
            ${FIRST_LAYER_TWO_LOOK.optionB.rules.map(r => `<li><strong>${escapeHtml(r.state)}:</strong> ${escapeHtml(r.rule)}</li>`).join('')}
          </ul>
          <p style="margin-top: 10px;"><strong>High-Yield Trigger Pairs to Recognize Together:</strong></p>
          <ul class="guide-list">
            <li><strong>Lone Twist at DFR (BP solved):</strong> White Front → <code>R U' R' U R U' R'</code> (Inverse Righty ×2, or <code>S S</code>) · White Right → <code>R U R' U' R U R'</code> (Double Righty, or <code>H H</code>).</li>
            <li><strong>Bottom Swap Sides Matter:</strong> Both whites down (Case #67 swap): only side colors distinguish swapped vs solved!</li>
            <li><strong>Sledge / Hedge Pairs:</strong> Try <code>S R2 H</code> vs <code>H R2 S</code> and contrast pairs <code>R U H</code> vs <code>R U S</code>.</li>
          </ul>
        </section>
      </div>

      <section class="guide-card guide-card-full">
        <h3 class="guide-card-title">&#x1F3AF; ${escapeHtml(FIRST_LAYER_TWO_LOOK.optionA.title)}</h3>
        <p>${escapeHtml(FIRST_LAYER_TWO_LOOK.optionA.desc)}</p>
        <div class="flb-2look-cols">
          <div>
            <h4 class="flb-2look-subhead">Step 1: Solve BP into DBR (8 Mini-Cases)</h4>
            <div class="flb-2look-list">
              ${FIRST_LAYER_TWO_LOOK.optionA.bpCases.map((b, i) => `
                <div class="flb-2look-row">
                  <span class="flb-2look-desc">${escapeHtml(b.label)}</span>
                  <span class="flb-2look-alg">${escapeHtml(b.alg)}</span>
                  <button type="button" class="btn btn-xs flb-2look-bp-sim" data-bp-idx="${i}" data-tooltip="Preview in 3D popup" aria-label="Simulate BP case ${i + 1} in 3D popup">${ICON_POPUP_SIM}<span>Sim</span></button>
                </div>
              `).join('')}
            </div>
          </div>
          <div>
            <h4 class="flb-2look-subhead">Step 2: Finish Last Corner FP into DFR (5 Triggers)</h4>
            <div class="flb-2look-list">
              ${FIRST_LAYER_TWO_LOOK.optionA.fpFinishes.map((f, i) => `
                <div class="flb-2look-row">
                  <div>
                    <div class="flb-2look-desc">${escapeHtml(f.label)}</div>
                    <div class="hint">${escapeHtml(f.note)}</div>
                  </div>
                  <span class="flb-2look-alg">${escapeHtml(f.alg)}</span>
                  <button type="button" class="btn btn-xs flb-2look-fp-sim" data-fp-idx="${i}" data-tooltip="Preview in 3D popup" aria-label="Simulate FP finish ${i + 1} in 3D popup">${ICON_POPUP_SIM}<span>Sim</span></button>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </section>
    </div>
  `;
}

function getNormalizedBucket(c) {
  if (c.bucket === 'in-top' || c.bucket === 'both-top') return 'top';
  if (c.bucket === 'in-bottom' || c.bucket === 'both-bottom') return 'bottom';
  return 'mixed';
}

const BUCKET_ORDER_RANK = { top: 0, mixed: 1, bottom: 2 };

function ensureQuizGroupsSet(state) {
  if (!(state.quizGroups instanceof Set)) {
    const init = QUIZ_GROUP_ORDER.includes(state.quizGroup) ? [state.quizGroup] : [];
    state.quizGroups = new Set(init);
  }
  return state.quizGroups;
}

function getActiveQuizGroups(state) {
  const set = ensureQuizGroupsSet(state);
  return set.size === 0
    ? QUIZ_GROUP_ORDER
    : QUIZ_GROUP_ORDER.filter(id => set.has(id));
}

function getQuizBaseList(state) {
  const activeGroups = getActiveQuizGroups(state);
  const out = [];
  for (const grpId of activeGroups) {
    const items = [...getCasesForGroup(grpId)].sort((a, b) => {
      const ba = BUCKET_ORDER_RANK[getNormalizedBucket(a)] ?? 9;
      const bb = BUCKET_ORDER_RANK[getNormalizedBucket(b)] ?? 9;
      if (ba !== bb) return ba - bb;
      return (a.index || 0) - (b.index || 0);
    });
    out.push(...items);
  }
  return out;
}

function getGroupBuckets(activeGroups, baseList) {
  if (activeGroups.length === 1) {
    const norm = normalizeGroupId(activeGroups[0]);
    if (norm === 'three-bottom') {
      return [
        { id: 'all', label: `All (${baseList.length})` },
        { id: 'mixed', label: `Last Corner Top (${baseList.filter(c => c.bucket === 'mixed').length})` },
        { id: 'both-bottom', label: `Last Corner Twisted (${baseList.filter(c => c.bucket === 'both-bottom').length})` }
      ];
    }
    return [
      { id: 'all', label: `All (${baseList.length})` },
      { id: 'both-top', label: `Both Top (${baseList.filter(c => c.bucket === 'both-top').length})` },
      { id: 'mixed', label: `1 Top + 1 Bottom (${baseList.filter(c => c.bucket === 'mixed').length})` },
      { id: 'both-bottom', label: `Both Bottom (${baseList.filter(c => c.bucket === 'both-bottom').length})` }
    ];
  }
  return [
    { id: 'all', label: `All (${baseList.length})` },
    { id: 'top', label: `Both Top (${baseList.filter(c => getNormalizedBucket(c) === 'top').length})` },
    { id: 'mixed', label: `1 Top + 1 Bottom (${baseList.filter(c => getNormalizedBucket(c) === 'mixed').length})` },
    { id: 'bottom', label: `Bottom (${baseList.filter(c => getNormalizedBucket(c) === 'bottom').length})` }
  ];
}

function getQuizPerspective(state) {
  if (state.quizPerspective === 'roadmap' || state.quizPerspective === 'technique') {
    return state.quizPerspective;
  }
  return 'shape';
}

function matchesQuizBucket(c, state, isMultiGroup) {
  if (!state.quizBucket || state.quizBucket === 'all') return true;
  if (isMultiGroup) return getNormalizedBucket(c) === state.quizBucket;
  return c.bucket === state.quizBucket || getNormalizedBucket(c) === state.quizBucket;
}

function getCaseChapterKey(c) {
  return `${c.group || 'two-bar'}:${c.subShape}`;
}

function getAvailableChaptersForShape(activeGroups) {
  const out = [];
  for (const grpId of activeGroups) {
    const list = QUIZ_CHAPTERS_BY_GROUP[grpId] || [];
    out.push(...list);
  }
  return out;
}

function getFilteredQuizCases(state) {
  const perspective = getQuizPerspective(state);

  if (perspective === 'roadmap') {
    return ALL_LAYER_114_CASES.filter(c => {
      if (state.quizChapter && state.quizChapter !== 'all' && getCaseRoadmapLevel(c) !== state.quizChapter) {
        return false;
      }
      if (state.quizMoves !== 'all' && String(getCaseMoveCount(c)) !== String(state.quizMoves)) return false;
      return true;
    });
  }

  if (perspective === 'technique') {
    return ALL_LAYER_114_CASES.filter(c => {
      if (state.quizChapter && state.quizChapter !== 'all' && getCaseTechniqueId(c) !== state.quizChapter) {
        return false;
      }
      if (state.quizMoves !== 'all' && String(getCaseMoveCount(c)) !== String(state.quizMoves)) return false;
      return true;
    });
  }

  const activeGroups = getActiveQuizGroups(state);
  const isMultiGroup = activeGroups.length > 1;
  const baseList = getQuizBaseList(state);
  const availChapters = new Set(getAvailableChaptersForShape(activeGroups).map(ch => ch.id));
  const chapterFilter = (state.quizChapter && state.quizChapter !== 'all' && availChapters.has(state.quizChapter))
    ? state.quizChapter
    : 'all';

  return baseList.filter(c => {
    if (!matchesQuizBucket(c, state, isMultiGroup)) return false;
    if (chapterFilter !== 'all' && getCaseChapterKey(c) !== chapterFilter) return false;
    if (state.quizMoves !== 'all' && String(getCaseMoveCount(c)) !== String(state.quizMoves)) return false;
    return true;
  });
}

function renderQuizCard(c, idx) {
  const mv = getCaseMoveCount(c);
  const primaryAlg = getCasePrimaryMoves(c);
  const overlay = getCaseCornerOverlay(c);
  const canStep = mv > 0;
  const wrongSlotWhite = hasWrongSlotWhiteDown(c);
  return `
    <article class="flb-case-card ${c.isRimBar ? 'is-rim' : ''}" data-quiz-case-id="${c.id}">
      <div class="flb-card-head">
        <span class="flb-quiz-num">${escapeHtml(getCaseCodeBadge(c))}</span>
        <span class="badge ${getMoveBadgeClass(mv)}">${mv}m</span>
        <span class="flb-card-shape">${escapeHtml(c.subShape)}</span>
        <button type="button" class="btn btn-xs btn-icon-only flb-card-diag-btn flb-open-in-exp-btn" data-exp-case="${c.id}" data-exp-group="${c.group || 'two-bar'}" data-tooltip="Open 2D diagrams in Explorer" aria-label="Open 2D diagrams in Explorer">${ICON_DIAGRAM}</button>
      </div>
      <div class="flb-card-3d-wrap flb-card-3d-live" data-card-id="${c.id}" data-card-setup="${escapeHtml(c.setup)}" data-card-alg="${escapeHtml(primaryAlg)}">
        ${renderFirstLayer3dSvg(c)}
      </div>
      <div class="flb-card-corners">
        ${overlay.pieceA ? `<span class="flb-tag-a">${escapeHtml(overlay.pieceA.tagText)}</span>` : ''}
        ${overlay.pieceB ? `<span class="flb-tag-b">${escapeHtml(overlay.pieceB.tagText)}</span>` : ''}
        ${wrongSlotWhite ? `<span class="flb-swap-warn" title="White faces down in the wrong bottom slot — side colors do not match the solved bar">⚠ Wrong-slot white</span>` : ''}
      </div>
      <div class="flb-card-alg-box">
        ${c.triggerDisplay && c.fullTriggerAlg
          ? `<button type="button" class="flb-card-alg-opt is-active" data-card-id="${c.id}" data-alg-mode="primary" aria-pressed="true" data-tooltip="Simulate optimal &lt;R, U&gt; solution"><span class="flb-sol-alg">${escapeHtml(primaryAlg)}</span></button>
             <button type="button" class="flb-card-alg-opt is-alt" data-card-id="${c.id}" data-alg-mode="trigger" aria-pressed="false" data-tooltip="Simulate Alt (${escapeHtml(c.triggerDisplay)}): ${escapeHtml(c.fullTriggerAlg)}"><span class="flb-trig-mini">Alt: ${escapeHtml(c.triggerDisplay)}</span><span class="flb-trig-expanded-mini">${escapeHtml(c.fullTriggerAlg)}</span></button>`
          : `<span class="flb-sol-alg">${escapeHtml(primaryAlg)}</span>
             ${c.barAlg && c.finishAlg ? `<span class="flb-step-hint-mini">Bar: ${escapeHtml(c.barAlg)} &rarr; + ${escapeHtml(c.finishAlg)}</span>` : ''}`
        }
      </div>
      <div class="flb-card-actions" role="group" aria-label="3D controls for ${escapeHtml(getCaseCodeBadge(c))}">
        <button type="button" class="btn btn-xs btn-icon-only flb-card-icon-btn flb-card-reset-3d-btn" data-card-id="${c.id}" data-tooltip="Reset 3D orientation" aria-label="Reset 3D orientation">${ICON_RESET_ANGLE}</button>
        <button type="button" class="btn btn-xs btn-icon-only flb-card-icon-btn flb-card-start-btn" data-card-id="${c.id}" data-tooltip="Reset to case start" aria-label="Reset to case start" disabled>${ICON_SKIP_START}</button>
        <button type="button" class="btn btn-xs btn-icon-only btn-primary flb-card-icon-btn flb-card-play-btn" data-card-id="${c.id}" data-play-state="play" data-tooltip="Play / Pause solution" aria-label="Play solution" ${canStep ? '' : 'disabled'}>${ICON_PLAY}</button>
        <button type="button" class="btn btn-xs btn-icon-only flb-card-icon-btn flb-card-next-btn" data-card-id="${c.id}" data-tooltip="Step forward 1 move" aria-label="Step forward 1 move" ${canStep ? '' : 'disabled'}>${ICON_STEP_FORWARD}</button>
        <button type="button" class="btn btn-xs btn-icon-only flb-card-icon-btn flb-quiz-sim-btn" data-quiz-idx="${idx}" data-quiz-case-id="${c.id}" data-tooltip="Open popup simulator" aria-label="Open popup simulator">${ICON_POPUP_SIM}</button>
      </div>
    </article>
  `;
}

function renderQuizTab(state) {
  const perspective = getQuizPerspective(state);
  const filtered = getFilteredQuizCases(state);
  const selectedChapter = state.quizChapter || 'all';
  const moveValuesAll = Array.from(new Set(ALL_LAYER_114_CASES.map(getCaseMoveCount))).sort((a, b) => a - b);

  const perspectiveBarHtml = `
    <div class="flb-perspective-bar" role="tablist" aria-label="1st Layer study perspective">
      <span class="study-filter-label">View:</span>
      <div class="flb-perspective-tabs">
        <button type="button" class="flb-perspective-btn ${perspective === 'shape' ? 'active' : ''}" role="tab" aria-selected="${perspective === 'shape'}" data-quiz-perspective="shape">&#x1F9E9; By Bottom Shape</button>
        <button type="button" class="flb-perspective-btn ${perspective === 'roadmap' ? 'active' : ''}" role="tab" aria-selected="${perspective === 'roadmap'}" data-quiz-perspective="roadmap">&#x1F4C8; Beginner &rarr; Master</button>
        <button type="button" class="flb-perspective-btn ${perspective === 'technique' ? 'active' : ''}" role="tab" aria-selected="${perspective === 'technique'}" data-quiz-perspective="technique">&#x1F9F1; Bar Building &amp; Technique</button>
      </div>
    </div>
  `;

  let toolbarHtml = '';
  let gridBodyHtml = '';

  if (perspective === 'roadmap') {
    const levelCounts = new Map(ROADMAP_LEVELS.map(l => [l.id, ALL_LAYER_114_CASES.filter(c => getCaseRoadmapLevel(c) === l.id).length]));
    const activeLevelId = ROADMAP_LEVELS.some(l => l.id === selectedChapter) ? selectedChapter : 'all';
    const levelPool = activeLevelId === 'all'
      ? ALL_LAYER_114_CASES
      : ALL_LAYER_114_CASES.filter(c => getCaseRoadmapLevel(c) === activeLevelId);
    const moveValues = moveValuesAll.filter(m => levelPool.some(c => getCaseMoveCount(c) === m));

    toolbarHtml = `
      <div class="flb-quiz-toolbar">
        <div class="flb-filter-group">
          <span class="study-filter-label">Skill Level:</span>
          <div class="ui-seg-group" role="radiogroup" aria-label="Filter by skill level">
            <button type="button" class="ui-seg-btn ${activeLevelId === 'all' ? 'active' : ''}" role="radio" aria-checked="${activeLevelId === 'all'}" data-quiz-chapter="all">All (${TOTAL_LAYER_CASES})</button>
            ${ROADMAP_LEVELS.map(l => `
              <button type="button" class="ui-seg-btn ${activeLevelId === l.id ? 'active' : ''}" role="radio" aria-checked="${activeLevelId === l.id}" data-quiz-chapter="${l.id}">${escapeHtml(l.shortLabel)}</button>
            `).join('')}
          </div>
        </div>
        <div class="flb-filter-group">
          <span class="study-filter-label">Moves:</span>
          <div class="ui-seg-group" role="radiogroup" aria-label="Filter by move count">
            <button type="button" class="ui-seg-btn ${state.quizMoves === 'all' ? 'active' : ''}" role="radio" aria-checked="${state.quizMoves === 'all'}" data-quiz-moves="all">All</button>
            ${moveValues.map(m => {
              const cnt = levelPool.filter(c => getCaseMoveCount(c) === m).length;
              const isActiveMove = String(state.quizMoves) === String(m);
              return `<button type="button" class="ui-seg-btn ${isActiveMove ? 'active' : ''}" role="radio" aria-checked="${isActiveMove}" data-quiz-moves="${m}">${m}m (${cnt})</button>`;
            }).join('')}
          </div>
        </div>
      </div>
    `;

    let flatIdx = 0;
    const sectionsHtml = ROADMAP_LEVELS
      .filter(l => activeLevelId === 'all' || l.id === activeLevelId)
      .map(l => {
        const items = filtered.filter(c => getCaseRoadmapLevel(c) === l.id);
        if (!items.length) return '';
        return `
          <section class="flb-group-section" data-quiz-roadmap="${l.id}">
            <div class="flb-group-section-head">
              <div class="flb-group-section-title-row">
                <h3 class="flb-group-section-title">${escapeHtml(l.title)}</h3>
                <span class="badge">${items.length} of ${levelCounts.get(l.id)}</span>
              </div>
              <p class="flb-group-section-desc">${escapeHtml(l.desc)}</p>
            </div>
            <div class="flb-case-grid">${items.map(c => renderQuizCard(c, flatIdx++)).join('')}</div>
          </section>
        `;
      }).join('');
    gridBodyHtml = sectionsHtml
      ? `<div class="flb-group-sections">${sectionsHtml}</div>`
      : `<div class="flb-group-banner"><span>No cases match the active filters.</span></div>`;
  } else if (perspective === 'technique') {
    const techCounts = new Map(TECHNIQUE_GROUPS.map(t => [t.id, ALL_LAYER_114_CASES.filter(c => getCaseTechniqueId(c) === t.id).length]));
    const activeTechId = TECHNIQUE_GROUPS.some(t => t.id === selectedChapter) ? selectedChapter : 'all';
    const techPool = activeTechId === 'all'
      ? ALL_LAYER_114_CASES
      : ALL_LAYER_114_CASES.filter(c => getCaseTechniqueId(c) === activeTechId);
    const moveValues = moveValuesAll.filter(m => techPool.some(c => getCaseMoveCount(c) === m));

    toolbarHtml = `
      <div class="flb-bar-building-note">
        <div><strong>Bar-Building Perspectives (before these 114 cases):</strong></div>
        <div>
          &bull; <strong>Color Neutrality:</strong> ~87%+ of scrambles already start with a 2-piece Bar on at least one color &mdash; inspect all 6 colors for an existing Bar first.<br>
          &bull; <strong>1-Move Bar Building:</strong> Only 1 solved corner? Rotate it to <code>DBL</code>, spot any matching partner, and drop it into <code>DFL</code> in 1–2 intuitive moves to enter the <strong>2 Bottom: Bar</strong> flow.
        </div>
      </div>
      <div class="flb-quiz-toolbar">
        <div class="flb-filter-group">
          <span class="study-filter-label">Technique:</span>
          <div class="ui-seg-group" role="radiogroup" aria-label="Filter by solving technique">
            <button type="button" class="ui-seg-btn ${activeTechId === 'all' ? 'active' : ''}" role="radio" aria-checked="${activeTechId === 'all'}" data-quiz-chapter="all">All (${TOTAL_LAYER_CASES})</button>
            ${TECHNIQUE_GROUPS.map(t => `
              <button type="button" class="ui-seg-btn ${activeTechId === t.id ? 'active' : ''}" role="radio" aria-checked="${activeTechId === t.id}" data-quiz-chapter="${t.id}">${escapeHtml(t.shortLabel)} (${techCounts.get(t.id)})</button>
            `).join('')}
          </div>
        </div>
        <div class="flb-filter-group">
          <span class="study-filter-label">Moves:</span>
          <div class="ui-seg-group" role="radiogroup" aria-label="Filter by move count">
            <button type="button" class="ui-seg-btn ${state.quizMoves === 'all' ? 'active' : ''}" role="radio" aria-checked="${state.quizMoves === 'all'}" data-quiz-moves="all">All</button>
            ${moveValues.map(m => {
              const cnt = techPool.filter(c => getCaseMoveCount(c) === m).length;
              const isActiveMove = String(state.quizMoves) === String(m);
              return `<button type="button" class="ui-seg-btn ${isActiveMove ? 'active' : ''}" role="radio" aria-checked="${isActiveMove}" data-quiz-moves="${m}">${m}m (${cnt})</button>`;
            }).join('')}
          </div>
        </div>
      </div>
    `;

    let flatIdx = 0;
    const sectionsHtml = TECHNIQUE_GROUPS
      .filter(t => activeTechId === 'all' || t.id === activeTechId)
      .map(t => {
        const items = filtered.filter(c => getCaseTechniqueId(c) === t.id);
        if (!items.length) return '';
        return `
          <section class="flb-group-section" data-quiz-technique="${t.id}">
            <div class="flb-group-section-head">
              <div class="flb-group-section-title-row">
                <h3 class="flb-group-section-title">${escapeHtml(t.title)}</h3>
                <span class="badge">${items.length} of ${techCounts.get(t.id)}</span>
              </div>
              <p class="flb-group-section-desc">${escapeHtml(t.desc)}</p>
            </div>
            <div class="flb-case-grid">${items.map(c => renderQuizCard(c, flatIdx++)).join('')}</div>
          </section>
        `;
      }).join('');
    gridBodyHtml = sectionsHtml
      ? `<div class="flb-group-sections">${sectionsHtml}</div>`
      : `<div class="flb-group-banner"><span>No cases match the active filters.</span></div>`;
  } else {
    // Default perspective: By Bottom Shape (Option A mini-chapters under 2-Bar / 2-Diag / 3-Bottom)
    const selectedSet = ensureQuizGroupsSet(state);
    const activeGroups = getActiveQuizGroups(state);
    const isAllSelected = selectedSet.size === 0;
    const baseList = getQuizBaseList(state);
    const buckets = getGroupBuckets(activeGroups, baseList);
    const chapters = getAvailableChaptersForShape(activeGroups);
    const activeChapterId = chapters.some(ch => ch.id === selectedChapter) ? selectedChapter : 'all';
    const moveValues = Array.from(new Set(baseList.map(getCaseMoveCount))).sort((a, b) => a - b);

    toolbarHtml = `
      <div class="flb-bottom-group-bar ui-chip-group" role="group" aria-label="Filter cases by pieces in bottom (multi-select)">
        <span class="study-filter-label">Bottom Pieces:</span>
        <button type="button" class="flb-bottom-group-btn ui-chip-reset ${isAllSelected ? 'active' : ''}" data-quiz-group="all" aria-pressed="${isAllSelected}">All (${TOTAL_LAYER_CASES})</button>
        <span class="ui-chip-divider" aria-hidden="true"></span>
        ${QUIZ_GROUP_TABS.map(tab => {
          const active = selectedSet.has(tab.id);
          return `
            <button type="button" class="flb-bottom-group-btn ui-filter-chip ${active ? 'active' : ''}" data-quiz-group="${tab.id}" aria-pressed="${active}">
              <span class="ui-chip-check" aria-hidden="true"></span><span>${escapeHtml(tab.label)}</span>
            </button>
          `;
        }).join('')}
      </div>

      <div class="flb-chapter-bar">
        <span class="study-filter-label">Mini-Chapter:</span>
        <div class="ui-seg-group" role="radiogroup" aria-label="Filter by mini-chapter">
          <button type="button" class="ui-seg-btn ${activeChapterId === 'all' ? 'active' : ''}" role="radio" aria-checked="${activeChapterId === 'all'}" data-quiz-chapter="all">All Chapters (${chapters.length})</button>
          ${chapters.map(ch => `
            <button type="button" class="ui-seg-btn ${activeChapterId === ch.id ? 'active' : ''}" role="radio" aria-checked="${activeChapterId === ch.id}" data-quiz-chapter="${ch.id}">${escapeHtml(ch.shortLabel)}</button>
          `).join('')}
        </div>
      </div>

      <div class="flb-quiz-toolbar">
        <div class="flb-filter-group">
          <span class="study-filter-label">Bucket:</span>
          <div class="ui-seg-group" role="radiogroup" aria-label="Filter by corner bucket (single-select)">
            ${buckets.map(b => `
              <button type="button" class="ui-seg-btn ${state.quizBucket === b.id ? 'active' : ''}" role="radio" aria-checked="${state.quizBucket === b.id}" data-quiz-bucket="${b.id}">${escapeHtml(b.label)}</button>
            `).join('')}
          </div>
        </div>

        <div class="flb-filter-group">
          <span class="study-filter-label">Moves:</span>
          <div class="ui-seg-group" role="radiogroup" aria-label="Filter by move count (single-select)">
            <button type="button" class="ui-seg-btn ${state.quizMoves === 'all' ? 'active' : ''}" role="radio" aria-checked="${state.quizMoves === 'all'}" data-quiz-moves="all">All</button>
            ${moveValues.map(m => {
              const cnt = baseList.filter(c => getCaseMoveCount(c) === m).length;
              const isActiveMove = String(state.quizMoves) === String(m);
              return `<button type="button" class="ui-seg-btn ${isActiveMove ? 'active' : ''}" role="radio" aria-checked="${isActiveMove}" data-quiz-moves="${m}">${m}m (${cnt})</button>`;
            }).join('')}
          </div>
        </div>
      </div>
    `;

    let flatIdx = 0;
    const sectionsHtml = activeGroups.map(grpId => {
      const grpTab = QUIZ_GROUP_TABS.find(t => t.id === grpId);
      const grpCases = filtered.filter(c => (c.group || 'two-bar') === grpId);
      if (grpCases.length === 0) return '';
      const grpChapters = QUIZ_CHAPTERS_BY_GROUP[grpId] || [];
      const chaptersHtml = grpChapters.map(ch => {
        const chCases = grpCases.filter(c => c.subShape === ch.subShape);
        if (!chCases.length) return '';
        return `
          <div class="flb-chapter-section" data-quiz-chapter-section="${ch.id}">
            <div class="flb-chapter-head">
              <h4 class="flb-chapter-title">${escapeHtml(ch.label)}</h4>
              <span class="badge">${chCases.length} ${chCases.length === 1 ? 'case' : 'cases'}</span>
            </div>
            <div class="flb-case-grid">${chCases.map(c => renderQuizCard(c, flatIdx++)).join('')}</div>
          </div>
        `;
      }).join('');

      return `
        <section class="flb-group-section" data-quiz-section="${grpId}">
          <div class="flb-group-section-head">
            <div class="flb-group-section-title-row">
              <h3 class="flb-group-section-title">${escapeHtml(grpTab?.label || grpId)}</h3>
              <span class="badge">${grpCases.length} shown</span>
            </div>
            <p class="flb-group-section-desc">${escapeHtml(getGroupBanner(grpId))}</p>
          </div>
          <div class="flb-chapter-sections">${chaptersHtml}</div>
        </section>
      `;
    }).join('');
    gridBodyHtml = sectionsHtml
      ? `<div class="flb-group-sections">${sectionsHtml}</div>`
      : `<div class="flb-group-banner"><span>No cases match the active filters.</span></div>`;
  }

  return `
    <div class="flb-quiz-wrap">
      ${perspectiveBarHtml}
      ${toolbarHtml}
      <div class="flb-icon-legend-wrap">
        ${renderIconLegendHtml({ includeStepBack: false, includeEnd: false })}
      </div>
      ${gridBodyHtml}
    </div>
  `;
}

function toQuickSimSolution(c, mode = 'primary') {
  const isAlt = mode === 'trigger' && Boolean(c.fullTriggerAlg);
  const moves = isAlt ? c.fullTriggerAlg : getCasePrimaryMoves(c);
  const mv = isAlt ? c.fullTriggerAlg.split(' ').filter(Boolean).length : getCaseMoveCount(c);
  const overlay = getCaseCornerOverlay(c);
  const code = getCaseCodeBadge(c);
  const cornerTag = `${overlay.pieceA?.tagText || ''}${overlay.pieceB ? `, ${overlay.pieceB.tagText}` : ''}`;
  return {
    _caseId: c.id,
    _algMode: isAlt ? 'trigger' : 'primary',
    label: isAlt
      ? `${code} ${c.subShape} · Alt ${c.triggerDisplay} (${cornerTag})`
      : `${code} ${c.subShape} (${cornerTag})`,
    shortLabel: isAlt ? `${code} Alt` : `${code} (${mv}m)`,
    pillLabel: isAlt ? `${code} · Alt (${c.triggerDisplay})` : `${code} · ${mv}m`,
    face: 'white',
    moves,
    moveCount: mv,
    inspection: 'none',
    scramble: `z2 ${c.setup}`,
    note: isAlt
      ? `${usesSledgeHedgeShorthand(c.triggerDisplay) ? 'Trigger Alt' : 'Ergonomic Alt'}: ${c.triggerDisplay} (${c.fullTriggerAlg})${usesSledgeHedgeShorthand(c.triggerDisplay) ? " — S = R' F R F' · H = F R' F' R" : ''}. ${c.cue}`
      : `${c.cue}${c.triggerDisplay ? ` Alt: ${c.triggerDisplay} (${c.fullTriggerAlg})` : ''}`
  };
}

function buildQuickSimSolutionsList(cases) {
  const out = [];
  for (const c of cases || []) {
    out.push(toQuickSimSolution(c, 'primary'));
    if (c.triggerDisplay && c.fullTriggerAlg) {
      out.push(toQuickSimSolution(c, 'trigger'));
    }
  }
  return out;
}

function findQuickSimIndex(solutions, caseId, mode = 'primary') {
  const normMode = mode === 'trigger' ? 'trigger' : 'primary';
  const exact = solutions.findIndex(s => s._caseId === caseId && s._algMode === normMode);
  if (exact >= 0) return exact;
  const fallback = solutions.findIndex(s => s._caseId === caseId);
  return fallback >= 0 ? fallback : 0;
}

export function bindFirstLayerStudyEvents(container, state, {
  onRerender,
  onQuickSimSolutions,
  getSimSpeed = () => 1,
  onSetSimSpeed = null,
  getShowReflection = () => true
} = {}) {
  container.querySelectorAll('.flb-subtab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.subTab = btn.dataset.flbTab || 'quiz';
      onRerender?.();
    });
  });

  // Explorer bindings
  container.querySelectorAll('[data-flb-exp-group]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextGrp = normalizeGroupId(btn.dataset.flbExpGroup || 'two-bar');
      state.explorerGroup = nextGrp;
      const list = getCasesForGroup(nextGrp);
      if (list.length) {
        state.activeCaseId = list[0].id;
        state.activeShape = list[0].subShape;
      }
      state.explorerAlgMode = 'primary';
      onRerender?.();
    });
  });

  container.querySelectorAll('.flb-shape-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeShape = btn.dataset.flbShape;
      const list = getCasesForGroup(state.explorerGroup || 'two-bar').filter(c => c.subShape === state.activeShape);
      if (list.length) state.activeCaseId = list[0].id;
      state.explorerAlgMode = 'primary';
      onRerender?.();
    });
  });

  container.querySelectorAll('.flb-variant-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeCaseId = btn.dataset.flbCase;
      state.explorerAlgMode = 'primary';
      onRerender?.();
    });
  });

  container.querySelectorAll('[data-flb-alg-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.explorerAlgMode = btn.dataset.flbAlgMode === 'trigger' ? 'trigger' : 'primary';
      onRerender?.();
    });
  });

  container.querySelector('#flbPrevVariantBtn')?.addEventListener('click', () => {
    const pool = getExplorerPool(state);
    const idx = pool.findIndex(c => c.id === state.activeCaseId);
    if (idx > 0) {
      state.activeCaseId = pool[idx - 1].id;
      state.explorerAlgMode = 'primary';
      onRerender?.();
    }
  });

  container.querySelector('#flbNextVariantBtn')?.addEventListener('click', () => {
    const pool = getExplorerPool(state);
    const idx = pool.findIndex(c => c.id === state.activeCaseId);
    if (idx >= 0 && idx < pool.length - 1) {
      state.activeCaseId = pool[idx + 1].id;
      state.explorerAlgMode = 'primary';
      onRerender?.();
    }
  });

  container.querySelector('#flbSimActiveBtn')?.addEventListener('click', () => {
    const pool = getExplorerPool(state);
    const activeIdx = Math.max(0, pool.findIndex(c => c.id === state.activeCaseId));
    const activeCase = pool[activeIdx] || pool[0];
    if (!activeCase) return;
    const solutions = buildQuickSimSolutionsList(pool);
    const activeIndex = findQuickSimIndex(solutions, activeCase.id, state.explorerAlgMode || 'primary');
    onQuickSimSolutions?.({
      puzzle: '222',
      scramble: `z2 ${activeCase.setup}`,
      solutions,
      activeIndex,
      title: `1st Layer Explorer · ${activeCase.subLabel}`
    });
  });

  const activeSubTab = state.subTab || 'quiz';
  if (activeSubTab === 'explorer') {
    teardownGrid3d();
    void mountFirstLayerExplorer3d(container, state, { getSimSpeed, onSetSimSpeed, getShowReflection });
  } else if (activeSubTab === 'quiz') {
    void mountFirstLayerGrid3d(container, getFilteredQuizCases(state), { getSimSpeed, getShowReflection });
  } else {
    teardownGrid3d();
  }

  // Guide bindings
  container.querySelectorAll('.flb-guide-sim-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.guideCase;
      const idx = Math.max(0, RIM_BAR_CASES.findIndex(c => c.id === targetId));
      onQuickSimSolutions?.({
        puzzle: '222',
        scramble: `z2 ${RIM_BAR_CASES[idx].setup}`,
        solutions: RIM_BAR_CASES.map(toQuickSimSolution),
        activeIndex: idx,
        title: '1st Layer · The 3 One-Move Rim Bars'
      });
    });
  });

  container.querySelectorAll('.flb-2look-bp-sim').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.bpIdx) || 0;
      const list = FIRST_LAYER_TWO_LOOK.optionA.bpCases;
      onQuickSimSolutions?.({
        puzzle: '222',
        scramble: `z2 ${list[idx].setup}`,
        solutions: list.map((b, i) => ({
          label: b.label,
          shortLabel: `BP #${i + 1} (${b.bpSlot}/${b.bpWhite})`,
          face: 'white',
          moves: b.alg,
          moveCount: b.alg.split(' ').length,
          inspection: 'none',
          scramble: `z2 ${b.setup}`,
          note: 'Step 1 of 2-Look: Solve BP into DBR while preserving the Left Bar (DFL+DBL).'
        })),
        activeIndex: idx,
        title: '2-Look Step 1: Solve BP First'
      });
    });
  });

  container.querySelectorAll('.flb-2look-fp-sim').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.fpIdx) || 0;
      const list = FIRST_LAYER_TWO_LOOK.optionA.fpFinishes;
      onQuickSimSolutions?.({
        puzzle: '222',
        scramble: `z2 ${list[idx].setup}`,
        solutions: list.map((f, i) => ({
          label: f.label,
          shortLabel: `FP #${i + 1}`,
          face: 'white',
          moves: f.alg,
          moveCount: f.alg.split(' ').length,
          inspection: 'none',
          scramble: `z2 ${f.setup}`,
          note: f.note
        })),
        activeIndex: idx,
        title: '2-Look Step 2: Finish Last Corner FP'
      });
    });
  });

  // Perspective & Grid filter bindings (multi-select Bottom Pieces chips + mini-chapters / roadmap / technique)
  container.querySelectorAll('[data-quiz-perspective]').forEach(btn => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.quizPerspective || 'shape';
      if (state.quizPerspective === next) return;
      state.quizPerspective = ['shape', 'roadmap', 'technique'].includes(next) ? next : 'shape';
      state.quizChapter = 'all';
      state.quizBucket = 'all';
      state.quizMoves = 'all';
      onRerender?.();
    });
  });

  container.querySelectorAll('[data-quiz-chapter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.quizChapter = btn.dataset.quizChapter || 'all';
      onRerender?.();
    });
  });

  container.querySelectorAll('[data-quiz-group]').forEach(btn => {
    btn.addEventListener('click', () => {
      const set = ensureQuizGroupsSet(state);
      const val = btn.dataset.quizGroup || 'all';
      if (val === 'all') {
        set.clear();
      } else if (QUIZ_GROUP_ORDER.includes(val)) {
        if (set.has(val)) set.delete(val);
        else {
          set.add(val);
          if (QUIZ_GROUP_ORDER.every(id => set.has(id))) {
            set.clear();
          }
        }
      }
      delete state.quizGroup;
      state.quizChapter = 'all';
      state.quizBucket = 'all';
      state.quizMoves = 'all';
      onRerender?.();
    });
  });

  container.querySelectorAll('[data-quiz-bucket]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.quizBucket = btn.dataset.quizBucket || 'all';
      onRerender?.();
    });
  });

  container.querySelectorAll('[data-quiz-moves]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.quizMoves = btn.dataset.quizMoves || 'all';
      onRerender?.();
    });
  });

  container.querySelectorAll('.flb-open-in-exp-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetGrp = normalizeGroupId(btn.dataset.expGroup || 'two-bar');
      const list = getCasesForGroup(targetGrp);
      const found = list.find(c => c.id === btn.dataset.expCase);
      if (found) {
        state.explorerGroup = targetGrp;
        state.activeShape = found.subShape;
        state.activeCaseId = found.id;
        state.explorerAlgMode = 'primary';
        state.subTab = 'explorer';
        onRerender?.();
      }
    });
  });

  container.querySelectorAll('.flb-quiz-sim-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.quizIdx) || 0;
      const caseId = btn.dataset.quizCaseId || '';
      const filtered = getFilteredQuizCases(state);
      const item = (caseId && filtered.find(c => c.id === caseId)) || filtered[idx] || filtered[0];
      if (!item) return;
      const reqMode = btn.dataset.simMode || getGridCardAlgMode(item.id) || 'primary';
      const solutions = buildQuickSimSolutionsList(filtered);
      const activeIndex = findQuickSimIndex(solutions, item.id, reqMode);
      onQuickSimSolutions?.({
        puzzle: '222',
        scramble: `z2 ${item.setup}`,
        solutions,
        activeIndex,
        title: `1st Layer Cases (${filtered.length} cases · ${solutions.length} algs)`
      });
    });
  });
}

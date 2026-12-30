// Study View: Handles Case Grid, 3D Flashcard, and Reference Guide for any active track

import {
  getTrack,
  getPreferredAlg,
  setPreferredAlg,
  getCustomAlgsForCase,
  addCustomAlgForCase,
  removeCustomAlgForCase,
  formatCaseDisplayId,
  getDistinctCaseName
} from './data/algRegistry.js';
import { renderCaseSvg } from './caseVisualizer.js';
import { algDisplayText } from './cube/algPresentation.js';
import { escapeHtml } from './services/htmlUtils.js';
import { getEffectiveAlgsForCase } from './cube/algMirror.js';
import { verifyCustomAlgForCase } from './cube/customAlgVerifier.js';
import { parseScrambleInput, cleanAlg, countAlgMoves } from './algParser.js';
import { sanitizeF2lMode } from './state/appStore.js';
import {
  ESSENTIAL_F2L_IDS,
  ESSENTIAL_F2L_MIRROR_MAP,
  getEssentialMirrorPartnerId,
  F2L_INTERMEDIATE_GROUPS,
  F2L_ADVANCED_GROUPS,
  f2lIntermediateCases,
  f2lAdvancedCases,
  f2lExtendedById
} from './data/f2lExtendedData.js';
import {
  ICON_SKIP_START,
  ICON_STEP_BACK,
  ICON_PLAY,
  ICON_STEP_FORWARD,
  ICON_SKIP_END,
  ICON_RESET_ANGLE,
  ICON_POPUP_SIM,
  ICON_DIAGRAM
} from './ui/transportIcons.js';
import {
  renderFirstFaceStudyHtml,
  bindFirstFaceStudyEvents,
  createFirstLayerExplorerState,
  renderFirstLayerStudyHtml,
  bindFirstLayerStudyEvents,
  syncFirstLayerExplorerSpeed,
  teardownFirstLayerExplorer3d
} from './features/study/firstLayerExplorer.js';
import {
  createTwoByTwoTutorialState,
  renderTwoByTwoTutorialHtml,
  bindTwoByTwoTutorialEvents,
  syncTwoByTwoTutorialSpeed,
  teardownTwoByTwoTutorial3d
} from './features/study/twoByTwoTutorialView.js';
import {
  createThreeByThreeTutorialState,
  renderThreeByThreeTutorialHtml,
  bindThreeByThreeTutorialEvents,
  syncThreeByThreeTutorialSpeed,
  teardownThreeByThreeTutorial3d
} from './features/study/threeByThreeTutorialView.js';
import {
  createFtoTutorialState,
  renderFtoTutorialHtml,
  bindFtoTutorialEvents,
  syncFtoTutorialSpeed,
  teardownFtoTutorial3d
} from './features/study/ftoTutorialView.js';
import { renderStudyGuideViewHtml } from './features/study/studyGuideRenderer.js';
import {
  TWO_LOOK_PLL_STUDY_IDS,
  renderTwoSidedViewHtml,
  createStudyTwoSidedController
} from './features/study/studyTwoSidedView.js';
import { createStudyMiniPlayer } from './features/study/studyMiniPlayer.js';

export { TWO_LOOK_PLL_STUDY_IDS };

export const TWO_LOOK_OLL_STUDY_IDS = new Set([
  "oll-02", "oll-44", "oll-45",
  "oll-21", "oll-22", "oll-23", "oll-24", "oll-25", "oll-26", "oll-27"
]);

const TWO_LOOK_OLL_GROUP_OVERRIDES = {
  "oll-45": "Line (I-Shape)",
  "oll-44": "L-Shapes",
  "oll-02": "Dot Shapes"
};

const TWO_LOOK_OLL_GROUP_ORDER = [
  "All Edges Oriented (Cross)",
  "Line (I-Shape)",
  "L-Shapes",
  "Dot Shapes"
];

export class StudyView {
  constructor(options) {
    this.container = options.container;
    this.onSelectCase = options.onSelectCase; // (caseObj) => void
    this.onSimulateCase = options.onSimulateCase; // (caseObj, algObj) => void
    this.onStartAlgDrill = options.onStartAlgDrill;
    this.onPracticeCase = options.onPracticeCase; // (caseObj) => void
    this.onEditLabel = options.onEditLabel; // (caseObj, algObj) => void
    this.onQuickSimSolutions = options.onQuickSimSolutions || null; // (payload) => void
    this.getAlgCustomLabel = options.getAlgCustomLabel; // (caseObj, algObj) => string
    this.getSelectedCaseIds = options.getSelectedCaseIds || (() => new Set());
    this.getAlwaysWhiteBottom = options.getAlwaysWhiteBottom || (() => true);
    this.getShowReflection = options.getShowReflection || (() => true);
    this.getOhHand = options.getOhHand || (() => "left");
    this.onSetOhHand = options.onSetOhHand || null;
    this.getOhTableAbuse = options.getOhTableAbuse || (() => true);
    this.onSetOhTableAbuse = options.onSetOhTableAbuse || null;
    this.getOhSettingsEnabled = options.getOhSettingsEnabled || (() => true);
    this.getOllMode = options.getOllMode || (() => "full");
    this.onSetOllMode = options.onSetOllMode || null;
    this.getPllMode = options.getPllMode || (() => "full");
    this.onSetPllMode = options.onSetPllMode || null;
    this.getF2lMode = options.getF2lMode || (() => "basic");
    this.onSetF2lMode = options.onSetF2lMode || null;
    this.getSimSpeed = options.getSimSpeed || (() => 1);
    this.onSetSimSpeed = options.onSetSimSpeed || null;

    this.currentPuzzle = "222";
    this.currentTrackId = "cll";
    this.currentView = "grid"; // "grid" | "hybrid" | "detail" | "twosided" | "guide"
    this.activeGroupFilters = new Set(); // empty = All groups
    this.onlySelectedFilter = false;
    this.flippedEssentialIds = new Set();
    this.selectedCaseId = null;
    this.previewAlgId = null;
    this.tutorialState = createTwoByTwoTutorialState();
    this.threeByThreeTutorialState = createThreeByThreeTutorialState();
    this.ftoTutorialState = createFtoTutorialState();
    this.firstLayerExplorerState = createFirstLayerExplorerState();
    this._renderToken = 0;

    this._miniPlayer = createStudyMiniPlayer({
      getContainer: () => this.container,
      getCurrentPuzzle: () => this.currentPuzzle,
      getCurrentTrackId: () => this.currentTrackId,
      getCurrentView: () => this.currentView,
      getSelectedCaseId: () => this.selectedCaseId,
      getPreviewAlgId: () => this.previewAlgId,
      getRenderToken: () => this._renderToken,
      getPreferredAlgObj: (track, c) => this.getPreferredAlgObj(track, c),
      getSimSpeed: () => this.getSimSpeed?.(),
      onSetSimSpeed: (spd) => this.onSetSimSpeed?.(spd),
      getShowReflection: () => this.getShowReflection?.(),
      onSyncPlaybackSpeed: (spd) => this.syncPlaybackSpeed(spd)
    });
    this._twoSidedCtrl = createStudyTwoSidedController({
      getContainer: () => this.container,
      getCurrentPuzzle: () => this.currentPuzzle,
      getCurrentTrackId: () => this.currentTrackId,
      getRenderToken: () => this._renderToken,
      getSimSpeed: () => this.getSimSpeed?.(),
      getCaseById: (track, caseId) => this.getCaseById(track, caseId)
    });
    this._twoSided3d = this._twoSidedCtrl.state;
  }

  get activeDisplay3d() {
    return this._miniPlayer?.getActiveDisplay3d() || null;
  }

  set activeDisplay3d(el) {
    this._miniPlayer?.setActiveDisplay3d(el);
  }

  get _miniSetupCount() {
    return this._miniPlayer?.getSetupCount?.() ?? 0;
  }

  set _miniSetupCount(v) {
    this._miniPlayer?.setSetupCount?.(v);
  }

  get _miniAlgMoves() {
    return this._miniPlayer?.getAlgMoves?.() ?? [];
  }

  set _miniAlgMoves(v) {
    this._miniPlayer?.setAlgMoves?.(v);
  }

  get _miniCombinedMoves() {
    return this._miniPlayer?.getCombinedMoves?.() ?? [];
  }

  set _miniCombinedMoves(v) {
    this._miniPlayer?.setCombinedMoves?.(v);
  }

  _updateMiniProgress(moveCount) {
    this._miniPlayer?.updateProgress?.(moveCount);
  }

  getCaseAlgs(track, c) {
    const baseAlgs = getEffectiveAlgsForCase(this.currentPuzzle, this.currentTrackId, c, {
      ohHand: this.getOhHand(),
      ohTableAbuse: this.getOhTableAbuse(),
      trackCases: track?.cases || []
    });
    const customAlgs = getCustomAlgsForCase(this.currentPuzzle, c.id);
    return customAlgs.length ? [...baseAlgs, ...customAlgs] : baseAlgs;
  }

  getPrefSubScope() {
    if (this.currentPuzzle !== "333oh") return null;
    const hand = this.getOhHand();
    return this.getOhTableAbuse() ? hand : `${hand}:no-table`;
  }

  getPreferredAlgObj(track, c) {
    const algs = this.getCaseAlgs(track, c);
    const defaultAlg = algs.find(a => a.isDefault) || algs[0];
    const prefId = getPreferredAlg(c.id, defaultAlg?.id, this.currentPuzzle, this.getPrefSubScope());
    return {
      algs,
      prefAlgId: prefId,
      preferredAlg: algs.find(a => a.id === prefId) || defaultAlg
    };
  }

  buildCaseQuickSimPayload(track, c, activeAlgId = null) {
    const { algs: resolvedAlgs, prefAlgId, preferredAlg } = this.getPreferredAlgObj(track, c);
    const fallbackAlg = c?.alg || c?.solutionAlg || '';
    const algs = resolvedAlgs.length > 0
      ? resolvedAlgs
      : (fallbackAlg ? [{ id: `${c.id}-default`, alg: fallbackAlg, note: '' }] : []);

    const needsZ2 = ["lbl", "cll", "ortega", "eg1", "eg2", "f2l", "oll", "pll", "coll", "cmll", "wv", "parity"].includes(this.currentTrackId);
    const displayId = formatCaseDisplayId(c.id);
    const distinctName = getDistinctCaseName(c);
    const baseTitle = `${displayId}${distinctName ? ` — ${distinctName}` : ''}`;
    const ohSuffix = this.currentPuzzle === '333oh'
      ? ` (${this.getOhHand() === 'right' ? 'Right OH' : 'Left OH'}${this.getOhTableAbuse() ? '' : ' · No Table'})`
      : '';

    const solutions = algs.map((a, idx) => {
      const baseSetup = a.mirroredSetup || c.setup || c.scramble || '';
      const rawSetupWithAuf = `${baseSetup}${a.startAuf ? ' ' + a.startAuf : ''}`.trim();
      const scramble = `${needsZ2 && rawSetupWithAuf && !/^z2\b/i.test(rawSetupWithAuf) ? 'z2 ' : ''}${rawSetupWithAuf}`.trim();
      const cleanMoves = cleanAlg(a.alg || '', { puzzle: this.currentPuzzle });
      const moveCount = a.moveCount ?? countAlgMoves(cleanMoves, { puzzle: this.currentPuzzle });
      const customLabel = this.getAlgCustomLabel ? this.getAlgCustomLabel(c, a) : '';
      const isPref = a.id === prefAlgId;
      const shortName = a.ohBadge
        || (customLabel ? customLabel.slice(0, 18) : (idx === 0 ? 'Primary' : `Alg ${idx + 1}`));
      const pillLabel = `${isPref ? '★ ' : ''}${shortName}${moveCount ? ` · ${moveCount}m` : ''}`;
      const note = [customLabel, a.note].filter(Boolean).join(' · ');

      return {
        label: `${baseTitle}${ohSuffix}`,
        shortLabel: shortName,
        pillLabel,
        moves: cleanMoves,
        moveCount,
        inspection: 'none',
        scramble,
        note,
        group: c.group || null,
        ohBadge: a.ohBadge || null,
        startAuf: a.startAuf || null,
        displayMoves: a.display || null,
        moveLabels: a.labels || null,
        view: this.currentPuzzle === 'fto' ? { hold: a.hold, cameraLongitude: a.cameraLongitude } : null,
        _algObj: a,
        _rawSetupWithAuf: rawSetupWithAuf
      };
    });

    const targetAlgId = activeAlgId || prefAlgId;
    let activeIndex = targetAlgId ? algs.findIndex(a => a.id === targetAlgId) : 0;
    if (activeIndex < 0) activeIndex = 0;

    return {
      puzzle: this.currentPuzzle,
      scramble: solutions[activeIndex]?.scramble || '',
      solutions,
      activeIndex,
      title: `${baseTitle}${ohSuffix}`,
      onOpenFullSim: this.onSimulateCase
        ? (_payload, activeSol) => {
            const chosenAlg = activeSol?._algObj || preferredAlg || algs[0];
            const setup = activeSol?._rawSetupWithAuf ?? '';
            this.onSimulateCase({ ...c, setup }, chosenAlg);
          }
        : null
    };
  }

  openCaseQuickSim(track, c, activeAlgId = null) {
    if (!c) return;
    const payload = this.buildCaseQuickSimPayload(track, c, activeAlgId);
    if (this.onQuickSimSolutions && payload.solutions.length > 0) {
      this.onQuickSimSolutions(payload);
      return;
    }
    if (this.onSimulateCase) {
      const targetSol = payload.solutions[payload.activeIndex] || payload.solutions[0];
      const algObj = targetSol?._algObj || this.getPreferredAlgObj(track, c).preferredAlg;
      const setup = targetSol?._rawSetupWithAuf || c.setup || '';
      this.onSimulateCase({ ...c, setup }, algObj);
    }
  }

  _teardownTwoSided3d() {
    this._twoSidedCtrl?.teardown();
  }

  _teardownMiniPlayer() {
    teardownFirstLayerExplorer3d();
    teardownTwoByTwoTutorial3d();
    teardownThreeByThreeTutorial3d();
    teardownFtoTutorial3d();
    this._teardownTwoSided3d();
    this._miniPlayer?.teardown();
  }

  /**
   * Tear down active 3D cube instances and cancel pending async renders when leaving Study mode.
   */
  deactivate() {
    this._renderToken++;
    this._teardownMiniPlayer();
  }

  syncPlaybackSpeed(spd) {
    const next = Number(spd);
    if (!Number.isFinite(next) || next <= 0) return;
    this._miniPlayer?.syncSpeed(next);
    this._twoSidedCtrl?.syncSpeed(next);
    syncFirstLayerExplorerSpeed(next);
    syncTwoByTwoTutorialSpeed(next);
    syncThreeByThreeTutorialSpeed(next);
    syncFtoTutorialSpeed(next);
  }

  supportsTwoSidedView(puzzleId = this.currentPuzzle, track = getTrack(puzzleId, this.currentTrackId)) {
    if (!track) return false;
    if (puzzleId === "333" && track.id === "tutorial") return false;
    if ((puzzleId === "333" || puzzleId === "333oh") && (track.id === "pll" || track.id === "oll")) {
      return true;
    }
    return puzzleId === "222" && !["tutorial", "face", "layer"].includes(track.id) && (track.cases || []).length > 0;
  }

  isF2lStudyTrack() {
    return (this.currentPuzzle === "333" || this.currentPuzzle === "333oh") && this.currentTrackId === "f2l";
  }

  getActiveF2lStudyMode() {
    if (!this.isF2lStudyTrack()) return null;
    return sanitizeF2lMode(this.getF2lMode?.());
  }

  getCaseById(track, caseId) {
    if (!caseId) return null;
    return track?.caseById?.get(caseId) || (this.isF2lStudyTrack() ? f2lExtendedById.get(caseId) : null) || null;
  }

  getActiveLlStudyMode() {
    if (this.currentPuzzle !== "333" && this.currentPuzzle !== "333oh") return null;
    if (this.currentTrackId === "oll") {
      return { kind: "oll", mode: this.getOllMode?.() === "2look" ? "2look" : "full" };
    }
    if (this.currentTrackId === "pll") {
      return { kind: "pll", mode: this.getPllMode?.() === "2look" ? "2look" : "full" };
    }
    return null;
  }

  getTrackOrderedGroups(track) {
    const f2lMode = this.getActiveF2lStudyMode();
    if (f2lMode === "intermediate") return F2L_INTERMEDIATE_GROUPS;
    if (f2lMode === "advanced") return F2L_ADVANCED_GROUPS;
    const llStudy = this.getActiveLlStudyMode();
    if (llStudy?.kind === "oll" && llStudy.mode === "2look") {
      return TWO_LOOK_OLL_GROUP_ORDER;
    }
    return track?.groups || [];
  }

  getTrackBaseCases(track) {
    const all = track?.cases || [];
    const f2lMode = this.getActiveF2lStudyMode();
    if (f2lMode === "essential") {
      return all.filter(c => ESSENTIAL_F2L_IDS.has(c.id));
    }
    if (f2lMode === "intermediate") {
      return f2lIntermediateCases;
    }
    if (f2lMode === "advanced") {
      return f2lAdvancedCases;
    }
    const llStudy = this.getActiveLlStudyMode();
    if (llStudy?.kind === "oll" && llStudy.mode === "2look") {
      return all
        .filter(c => TWO_LOOK_OLL_STUDY_IDS.has(c.id))
        .map(c => (TWO_LOOK_OLL_GROUP_OVERRIDES[c.id] ? { ...c, group: TWO_LOOK_OLL_GROUP_OVERRIDES[c.id] } : c));
    }
    if (llStudy?.kind === "pll" && llStudy.mode === "2look") {
      return all.filter(c => TWO_LOOK_PLL_STUDY_IDS.has(c.id));
    }
    return all;
  }

  getTrackSelectedCases(track) {
    const sel = this.getSelectedCaseIds ? this.getSelectedCaseIds() : new Set();
    if (!sel || sel.size === 0) return [];
    return this.getTrackBaseCases(track).filter(c => sel.has(c.id));
  }

  getFilteredCases(track) {
    let list = this.getTrackBaseCases(track);
    if (this.onlySelectedFilter) {
      const sel = this.getSelectedCaseIds ? this.getSelectedCaseIds() : new Set();
      if (sel && sel.size > 0) {
        list = list.filter(c => sel.has(c.id));
      }
    }
    if (this.activeGroupFilters.size > 0) {
      const availableGroups = new Set(list.map(c => c.group));
      const matchingGroups = [...this.activeGroupFilters].filter(g => availableGroups.has(g));
      if (matchingGroups.length > 0) {
        list = list.filter(c => this.activeGroupFilters.has(c.group));
      }
    }
    return list;
  }

  getNavigableCases(track) {
    const filtered = this.getFilteredCases(track);
    if (filtered.length > 0) return filtered;
    const selectedInTrack = this.getTrackSelectedCases(track);
    if (selectedInTrack.length > 0) return selectedInTrack;
    return this.getTrackBaseCases(track);
  }

  setTrack(puzzleId, trackId) {
    this.currentPuzzle = puzzleId;
    this.currentTrackId = trackId;
    this.activeGroupFilters.clear();
    this.flippedEssentialIds.clear();
    this.previewAlgId = null;
    const track = getTrack(puzzleId, trackId);
    if (track && track.cases.length > 0) {
      if (this.currentView === "guide" || (this.currentView === "twosided" && !this.supportsTwoSidedView(puzzleId, track))) {
        this.currentView = "grid";
      }
      const nav = this.getNavigableCases(track);
      this.selectedCaseId = (nav[0] || track.cases[0]).id;
    } else {
      this.selectedCaseId = null;
      this.currentView = "guide";
    }
    this.render();
  }

  setView(view, { keepSelected = false } = {}) {
    this.currentView = view === 'detail' ? 'hybrid' : view;
    if (this.currentView === 'hybrid') {
      const track = getTrack(this.currentPuzzle, this.currentTrackId);
      if (track) {
        const nav = this.getNavigableCases(track);
        const baseIds = new Set(this.getTrackBaseCases(track).map(c => c.id));
        const mirrorOk = this.getActiveF2lStudyMode() === 'essential' && Boolean(this.selectedCaseId && baseIds.has(getEssentialMirrorPartnerId(this.selectedCaseId)));
        const hasValidSelected = Boolean(this.selectedCaseId && (baseIds.has(this.selectedCaseId) || mirrorOk));
        if (!keepSelected && nav.length > 0 && (!hasValidSelected || !nav.some(c => c.id === this.selectedCaseId))) {
          this.selectedCaseId = nav[0].id;
          this.previewAlgId = null;
        } else if (!hasValidSelected && track.cases.length > 0) {
          this.selectedCaseId = (nav[0] || track.cases[0]).id;
          this.previewAlgId = null;
        }
      }
    }
    this.render();
  }

  render() {
    this._renderToken++;
    this._teardownMiniPlayer();
    if (!this.container) return;
    const track = getTrack(this.currentPuzzle, this.currentTrackId);
    if (!track) return;

    const activeView = this.currentView === 'detail' ? 'hybrid' : this.currentView;
    const is222FaceOrLayer =
      (this.currentPuzzle === "222" && ["tutorial", "face", "layer"].includes(this.currentTrackId)) ||
      (this.currentPuzzle === "333" && this.currentTrackId === "tutorial") ||
      Boolean(track.tutorial);
    const isOh = this.currentPuzzle === "333oh";
    const ohHand = this.getOhHand();
    const ohTableAbuse = this.getOhTableAbuse();
    const llStudy = this.getActiveLlStudyMode();
    const f2lMode = this.getActiveF2lStudyMode();
    const showOhControls = isOh && Boolean(this.getOhSettingsEnabled?.());
    const baseCases = this.getTrackBaseCases(track);

    this.container.innerHTML = `
      <div class="study-header">
        <div class="study-track-title-wrap">
          <h2 class="study-track-title">${track.name}</h2>
          <span class="study-track-desc">${track.description}</span>
        </div>
        ${(showOhControls || llStudy || f2lMode) ? `
          <div class="oh-controls-group">
            ${f2lMode ? `
              <div class="oh-hand-switcher study-ll-mode-switcher study-f2l-mode-switcher" role="group" aria-label="F2L Curriculum Level">
                <span class="oh-hand-label">F2L Level:</span>
                <button type="button" class="study-ll-mode-btn ${f2lMode === 'essential' ? 'active' : ''}" data-study-f2l-mode="essential" aria-pressed="${f2lMode === 'essential'}" data-tooltip="Show 21 core F2L shapes (the remaining 20 Basic cases are left/right mirrors)">Essential (21)</button>
                <button type="button" class="study-ll-mode-btn ${f2lMode === 'basic' ? 'active' : ''}" data-study-f2l-mode="basic" aria-pressed="${f2lMode === 'basic'}" data-tooltip="Show all 41 standard front-right &amp; mirror F2L cases">Basic (41)</button>
                <button type="button" class="study-ll-mode-btn ${f2lMode === 'intermediate' ? 'active' : ''}" data-study-f2l-mode="intermediate" aria-pressed="${f2lMode === 'intermediate'}" data-tooltip="Rotationless Back-Right (BR), Back-Left (BL), Left-Front (FL), and Keyhole F2L inserts">Intermediate (16)</button>
                <button type="button" class="study-ll-mode-btn ${f2lMode === 'advanced' ? 'active' : ''}" data-study-f2l-mode="advanced" aria-pressed="${f2lMode === 'advanced'}" data-tooltip="Multi-slot cross-slot swaps (piece in another slot &rarr; target slot) &amp; Force Yellow Cross edge control">Advanced (14)</button>
              </div>
            ` : ''}
            ${llStudy ? `
              <div class="oh-hand-switcher study-ll-mode-switcher" role="group" aria-label="${llStudy.kind === 'oll' ? 'OLL Case Set (Full vs 2-Look)' : 'PLL Case Set (Full vs 2-Look)'}">
                <span class="oh-hand-label">${llStudy.kind === 'oll' ? 'OLL Set:' : 'PLL Set:'}</span>
                <button type="button" class="study-ll-mode-btn ${llStudy.mode === 'full' ? 'active' : ''}" data-study-${llStudy.kind}-mode="full" aria-pressed="${llStudy.mode === 'full'}" data-tooltip="${llStudy.kind === 'oll' ? 'Show all 57 OLL cases (shared with Stats &amp; Settings)' : 'Show all 21 PLL cases (shared with Stats &amp; Settings)'}">${llStudy.kind === 'oll' ? 'Full OLL (57)' : 'Full PLL (21)'}</button>
                <button type="button" class="study-ll-mode-btn ${llStudy.mode === '2look' ? 'active' : ''}" data-study-${llStudy.kind}-mode="2look" aria-pressed="${llStudy.mode === '2look'}" data-tooltip="${llStudy.kind === 'oll' ? 'Show 10 essential 2-Look OLL cases (3 EO + 7 OCLL) — shared with Stats &amp; Settings' : 'Show 6 essential 2-Look PLL cases (2 Corner + 4 Edge) — shared with Stats &amp; Settings'}">${llStudy.kind === 'oll' ? '2-Look OLL (10)' : '2-Look PLL (6)'}</button>
              </div>
            ` : ''}
            ${showOhControls ? `
              <div class="oh-hand-switcher" role="group" aria-label="3x3 OH Solving Hand">
                <span class="oh-hand-label">Solving Hand<sup class="beta-sup" aria-label="Experimental">β</sup>:</span>
                <button type="button" class="oh-hand-btn ${ohHand === 'left' ? 'active' : ''}" data-oh-hand="left" aria-pressed="${ohHand === 'left'}" data-tooltip="Cube held in left hand (standard <R, U> algorithms)">&#x1F91A; Left Hand (RU)</button>
                <button type="button" class="oh-hand-btn ${ohHand === 'right' ? 'active' : ''}" data-oh-hand="right" aria-pressed="${ohHand === 'right'}" data-tooltip="Cube held in right hand (verified <L, U> mirrors & z' <U, L> variants)">&#x270B; Right Hand (Mirror / z')</button>
              </div>
              <div class="oh-hand-switcher" role="group" aria-label="3x3 OH Table Abuse Style">
                <span class="oh-hand-label">Style:</span>
                <button type="button" class="oh-table-btn ${ohTableAbuse ? 'active' : ''}" data-oh-table="table" aria-pressed="${ohTableAbuse}" data-tooltip="Allow table-assisted M/S/E slice moves (e.g. M2' U M2' U2 M2' U M2' H-Perm)">Table Abuse</button>
                <button type="button" class="oh-table-btn ${!ohTableAbuse ? 'active' : ''}" data-oh-table="no-table" aria-pressed="${!ohTableAbuse}" data-tooltip="In-air OH only: L, R, U with occasional F/D; zero M slices and B moves rewritten via x' + U">No Table Abuse</button>
              </div>
            ` : ''}
          </div>
        ` : ''}
        ${!is222FaceOrLayer ? `
          <div class="study-subnav" role="group" aria-label="Study view">
            ${track.cases.length > 0 ? `
              <button type="button" class="study-subnav-btn ${activeView === 'grid' ? 'active' : ''}" data-view="grid" data-tooltip="Browse all cases in a filterable visual card grid"><span class="track-btn-full">Case Grid (${baseCases.length})</span><span class="track-btn-short">Grid</span></button>
              <button type="button" class="study-subnav-btn ${activeView === 'hybrid' ? 'active' : ''}" data-view="hybrid" data-tooltip="Compact case sidebar alongside an interactive 3D flashcard & alternative algs">Grid + 3D</button>
            ` : ''}
            ${this.supportsTwoSidedView(this.currentPuzzle, track) ? `
              <button type="button" class="study-subnav-btn ${activeView === 'twosided' ? 'active' : ''}" data-view="twosided" data-tooltip="Inspect cases from a fixed Front + Right 3D angle without rotating"><span class="track-btn-full">2-Sided Recognition</span><span class="track-btn-short">2-Sided</span></button>
            ` : ''}
            <button type="button" class="study-subnav-btn ${activeView === 'guide' ? 'active' : ''}" data-view="guide" data-tooltip="Method fundamentals, overview tables, and training tips for this track"><span class="track-btn-full">Reference Guide</span><span class="track-btn-short">Guide</span></button>
          </div>
        ` : ''}
      </div>

      <div class="study-content">
        ${is222FaceOrLayer
          ? (track.tutorial ? renderFtoTutorialHtml(this.ftoTutorialState, track.id) : this.currentTrackId === 'tutorial'
              ? (this.currentPuzzle === '333'
                  ? renderThreeByThreeTutorialHtml(this.threeByThreeTutorialState)
                  : renderTwoByTwoTutorialHtml(this.tutorialState))
              : this.currentTrackId === 'face'
                ? renderFirstFaceStudyHtml()
                : renderFirstLayerStudyHtml(this.firstLayerExplorerState, this.getSimSpeed ? this.getSimSpeed() : 1))
          : `
            ${activeView === 'grid' ? this.renderGridView(track) : ''}
            ${activeView === 'hybrid' ? this.renderHybridView(track) : ''}
            ${activeView === 'twosided' ? this.renderTwoSidedView(track) : ''}
            ${activeView === 'guide' ? this.renderGuideView(track) : ''}
          `}
      </div>
    `;

    this.bindEvents(track, is222FaceOrLayer);
  }

  renderGroupFilterBar(track) {
    const groups = this.getTrackOrderedGroups(track);
    const cases = this.getTrackBaseCases(track);
    const availableGroups = groups.filter(g => cases.some(c => c.group === g));
    const selectedInTrack = this.getTrackSelectedCases(track);
    const activeMatchingCount = [...this.activeGroupFilters].filter(g => availableGroups.includes(g)).length;
    const isAll = activeMatchingCount === 0;
    const count = this.getFilteredCases(track).length;
    return `
      <div class="study-group-filter-bar ui-chip-group" role="group" aria-label="Filter cases by group (multi-select)">
        <span class="study-filter-label">Group:</span>
        <button type="button" class="study-group-pill ui-chip-reset ${isAll ? 'active' : ''}" data-group="all" aria-pressed="${isAll}">All (${cases.length})</button>
        <span class="ui-chip-divider" aria-hidden="true"></span>
        ${selectedInTrack.length > 0 && selectedInTrack.length < cases.length ? `
          <button type="button" class="study-group-pill ui-filter-chip study-selected-pill ${this.onlySelectedFilter ? 'active' : ''}" data-only-selected="1" aria-pressed="${this.onlySelectedFilter}" data-tooltip="Show only cases selected in Active Cases"><span class="ui-chip-check" aria-hidden="true"></span><span>★ Selected (${selectedInTrack.length})</span></button>
        ` : ''}
        ${availableGroups.map(g => {
          const count = cases.filter(c => c.group === g).length;
          const active = this.activeGroupFilters.has(g);
          return `<button type="button" class="study-group-pill ui-filter-chip ${active ? 'active' : ''}" data-group="${g}" aria-pressed="${active}"><span class="ui-chip-check" aria-hidden="true"></span><span>${g.replace(/-Group$/, "")} (${count})</span></button>`;
        }).join('')}
        ${this.onStartAlgDrill && count && !track.studyOnly ? `
          <button type="button" id="studyDrillFiltered" class="btn btn-small">Practise these ${count}</button>` : ""}
      </div>
    `;
  }

  getGroupedSections(track) {
    const filtered = this.getFilteredCases(track);
    const orderedGroups = [...this.getTrackOrderedGroups(track)];
    for (const c of filtered) {
      if (c.group && !orderedGroups.includes(c.group)) orderedGroups.push(c.group);
    }
    const sections = [];
    for (const g of orderedGroups) {
      const items = filtered.filter(c => c.group === g);
      if (items.length > 0) sections.push({ group: g, cases: items });
    }
    if (sections.length === 0 && filtered.length > 0) {
      sections.push({ group: "All", cases: filtered });
    }
    return sections;
  }

  renderGridView(track) {
    const sections = this.getGroupedSections(track);
    const showGroupHeaders = sections.length > 1;
    const f2lMode = this.getActiveF2lStudyMode();
    const use3dF2lCards = this.isF2lStudyTrack();
    const whiteBottom = true;

    const f2lBannerHtml = f2lMode === "essential"
      ? `<div class="study-f2l-tier-note" role="note"><strong>Essential 21 F2L:</strong> Master these 21 foundational shapes first &mdash; click <strong>⇄ Flip</strong> on any card to view its mirrored left/right case from <strong>Basic (41)</strong>.</div>`
      : f2lMode === "intermediate"
        ? `<div class="study-f2l-tier-note" role="note"><strong>Intermediate 16 F2L:</strong> Rotationless Back-Right (BR), Back-Left (BL), Left-Front (FL), and Keyhole inserts viewed from the default Green Front &middot; Yellow Top &middot; Orange Right angle &mdash; drag any 3D cube to peek around a back slot or click ↻ to reset.</div>`
        : f2lMode === "advanced"
          ? `<div class="study-f2l-tier-note" role="note"><strong>Advanced 14 F2L:</strong> Multi-slot techniques where a piece sits in another slot (BR/FL/BL &rarr; target slot), plus Sledge/Wide inserts to force a Yellow Cross before OLL &mdash; viewed from the default Green Front &middot; Yellow Top &middot; Orange Right angle.</div>`
          : '';

    const renderCard = (baseCase) => {
      const mirrorId = f2lMode === "essential" ? (ESSENTIAL_F2L_MIRROR_MAP[baseCase.id] || null) : null;
      const isFlipped = Boolean(mirrorId && this.flippedEssentialIds.has(baseCase.id));
      const c = (isFlipped ? track.caseById?.get(mirrorId) : null) || baseCase;
      const { algs, preferredAlg: activeAlg } = this.getPreferredAlgObj(track, c);
      const displayId = formatCaseDisplayId(c.id);
      const distinctName = getDistinctCaseName(c);
      const customLabel = activeAlg && this.getAlgCustomLabel ? this.getAlgCustomLabel(c, activeAlg) : "";
      const noteText = customLabel || activeAlg?.note || "";
      const oppBadge = c.opposite
        ? ` <span class="study-card-opp" data-tooltip="Opposite / inverse CLL case: ${escapeHtml(c.opposite)}">(Opp ${escapeHtml(c.opposite)})</span>`
        : '';

      const rawSetup = activeAlg?.mirroredSetup || c.setup || c.scramble || "";
      const setupStr = (whiteBottom && rawSetup && !/^z2\b/i.test(rawSetup) ? `z2 ${rawSetup}` : rawSetup).trim();
      const algStr = cleanAlg(activeAlg?.alg || "", { puzzle: this.currentPuzzle });
      const parsedAlg = algStr ? parseScrambleInput(algStr, { puzzle: this.currentPuzzle }) : { ok: false };
      const algMovesList = parsedAlg.ok ? parsedAlg.moves : (algStr ? algStr.split(/\s+/).filter(Boolean) : []);
      const algMoveCount = algMovesList.length;
      const camLng = Number.isFinite(c.cameraLongitude) ? c.cameraLongitude : 30;
      const visualHtml = use3dF2lCards
        ? `<div class="twosided-card-3d-wrap study-f2l-card-3d" data-twosided-case-id="${escapeHtml(c.id)}" data-twosided-setup="${escapeHtml(setupStr)}" data-f2l-alg="${escapeHtml(algStr)}" data-camera-longitude="${camLng}"><span class="study-visual-loading">Loading 3D...</span></div>
           <div class="study-f2l-3d-controls" role="group" aria-label="3D playback controls for ${escapeHtml(displayId)}">
             <button type="button" class="btn btn-xs btn-icon-only btn-f2l-start-3d" data-twosided-case-id="${escapeHtml(c.id)}" data-tooltip="Reset to case start" aria-label="Reset to case start" disabled>${ICON_SKIP_START}</button>
             <button type="button" class="btn btn-xs btn-icon-only btn-primary btn-f2l-play-3d" data-twosided-case-id="${escapeHtml(c.id)}" data-tooltip="Play / Pause solution" aria-label="Play solution" ${algMoveCount === 0 ? 'disabled' : ''}>${ICON_PLAY}</button>
             <button type="button" class="btn btn-xs btn-icon-only btn-f2l-next-3d" data-twosided-case-id="${escapeHtml(c.id)}" data-tooltip="Step forward 1 move" aria-label="Step forward 1 move" ${algMoveCount === 0 ? 'disabled' : ''}>${ICON_STEP_FORWARD}</button>
             <span class="study-f2l-3d-status">${algMoveCount > 0 ? `0/${algMoveCount}` : 'Done'}</span>
           </div>`
        : `<div class="study-card-visual" id="studyCardVisual_${c.id}" data-case-id="${c.id}"><span class="study-visual-loading">Loading diagram...</span></div>`;

      return `
        <div class="study-card ${this.selectedCaseId === c.id ? 'selected' : ''}" data-case-id="${c.id}">
          <div class="study-card-head">
            <span class="study-card-id">${displayId}${oppBadge}</span>
            <div class="study-card-head-meta">
              ${isFlipped ? '<span class="study-card-mirror-pill" data-tooltip="Viewing mirrored left/right counterpart">Mirrored</span>' : ''}
              ${activeAlg?.ohBadge ? `<span class="oh-alg-badge">${escapeHtml(activeAlg.ohBadge)}</span>` : ''}
              ${algs.length > 1 ? `<span class="study-card-algs-pill" data-tooltip="${algs.length} algorithm variants available">${algs.length} algs</span>` : ''}
              ${!activeAlg?.ohBadge && !showGroupHeaders ? `<span class="study-card-group">${escapeHtml(c.group)}</span>` : ''}
            </div>
          </div>
          ${visualHtml}
          ${distinctName ? `<div class="study-card-name" data-tooltip="${escapeHtml(distinctName)}">${escapeHtml(distinctName)}</div>` : ''}
          <div class="study-card-alg-box">
            <div class="study-card-alg-primary">${activeAlg ? escapeHtml(algDisplayText(activeAlg)) : 'No alg'}</div>
            ${noteText ? `<div class="study-card-alg-note" data-tooltip="${escapeHtml(noteText)}">${escapeHtml(noteText)}</div>` : ''}
          </div>

          <div class="study-card-actions ${use3dF2lCards ? 'is-f2l-actions' : ''}">
            ${use3dF2lCards ? `<button type="button" class="btn btn-xs btn-icon-only btn-twosided-reset-3d" data-twosided-case-id="${escapeHtml(c.id)}" data-tooltip="Reset 3D angle" aria-label="Reset 3D angle for ${escapeHtml(displayId)}">${ICON_RESET_ANGLE}</button>` : ''}
            ${mirrorId ? `<button type="button" class="btn btn-xs btn-f2l-flip ${isFlipped ? 'active' : ''}" data-essential-base-id="${escapeHtml(baseCase.id)}" data-tooltip="Flip between ${escapeHtml(formatCaseDisplayId(baseCase.id))} and its mirror (${escapeHtml(formatCaseDisplayId(mirrorId))})" aria-label="Flip between ${escapeHtml(baseCase.id)} and ${escapeHtml(mirrorId)}" aria-pressed="${isFlipped}">⇄ Flip</button>` : ''}
            <button type="button" class="btn btn-xs btn-study-view" data-case-id="${c.id}" data-tooltip="Open Grid + 3D to compare all algorithms, starting angles &amp; labels" aria-label="View algorithms for ${escapeHtml(displayId)}">${ICON_DIAGRAM}<span>Algs</span></button>
            ${use3dF2lCards ? '' : `<button type="button" class="btn btn-xs btn-study-sim" data-case-id="${c.id}" data-tooltip="Simulate in an interactive 3D popup (switch across all ${algs.length} alg variant${algs.length === 1 ? '' : 's'})" aria-label="Simulate ${escapeHtml(displayId)} in 3D popup">${ICON_POPUP_SIM}<span>Sim</span></button>`}
          </div>
        </div>
      `;
    };

    return `
      <div class="study-grid-wrap">
        ${this.renderGroupFilterBar(track)}
        ${f2lBannerHtml}
        ${sections.length === 0
          ? `<p class="empty-state" style="padding: 20px;">No cases match the active filter.</p>`
          : `<div class="study-groups-flow ${showGroupHeaders ? 'is-grouped' : 'is-flat'}">
              ${sections.map(sec => `
                <div class="study-group-section" style="--group-count: ${sec.cases.length}">
                  ${showGroupHeaders ? `<div class="study-group-section-title">${sec.group} <span class="study-group-section-count">(${sec.cases.length})</span></div>` : ''}
                  <div class="study-case-grid">
                    ${sec.cases.map(renderCard).join('')}
                  </div>
                </div>
              `).join('')}
            </div>`}
      </div>
    `;
  }

  renderHybridView(track) {
    const sections = this.getGroupedSections(track);
    const isSingleGroup = sections.length === 1;
    const showGroupHeaders = sections.length > 1;
    const navCases = this.getNavigableCases(track);
    const navIds = new Set(navCases.map(nc => nc.id));
    const isMirrorInNav = this.getActiveF2lStudyMode() === 'essential' && Boolean(this.selectedCaseId && navIds.has(getEssentialMirrorPartnerId(this.selectedCaseId)));
    if (navCases.length > 0 && !navIds.has(this.selectedCaseId) && !isMirrorInNav) {
      this.selectedCaseId = navCases[0].id;
      this.previewAlgId = null;
    }

    const renderHybridCard = (c) => {
      const displayId = formatCaseDisplayId(c.id);
      const isSelected = this.selectedCaseId === c.id;
      const inPool = this.getTrackSelectedCases(track).some(sc => sc.id === c.id);
      const oppBadge = isSingleGroup && c.opposite
        ? ` <span class="study-card-opp">(Opp ${escapeHtml(c.opposite)})</span>`
        : '';
      return `
        <button type="button" class="study-hybrid-card ${isSelected ? 'selected' : ''} ${inPool ? 'in-pool' : ''}" data-case-id="${c.id}" aria-selected="${isSelected}" data-tooltip="${escapeHtml(c.name || displayId)}${c.opposite ? ` · Opp ${escapeHtml(c.opposite)}` : ''}">
          <span class="study-hybrid-card-id">${displayId}${oppBadge}</span>
          <span class="study-card-visual study-hybrid-visual" data-case-id="${c.id}">
            <span class="study-visual-loading">...</span>
          </span>
        </button>
      `;
    };

    return `
      <div class="study-hybrid-wrap">
        ${this.renderGroupFilterBar(track)}
        <div class="study-hybrid-layout ${isSingleGroup ? 'is-single-group' : ''}">
          <div class="study-hybrid-grid-pane ${isSingleGroup ? 'is-single-group' : 'is-grouped'}" role="listbox" aria-label="Cases">
            ${sections.length === 0
              ? `<p class="empty-state" style="padding: 18px;">No cases match the active filter.</p>`
              : sections.map(sec => `
                  <div class="study-hybrid-group-section">
                    ${showGroupHeaders ? `<div class="study-hybrid-group-label">${sec.group} (${sec.cases.length})</div>` : ''}
                    <div class="study-hybrid-grid ${isSingleGroup ? 'is-single-group' : ''}">
                      ${sec.cases.map(renderHybridCard).join('')}
                    </div>
                  </div>
                `).join('')}
          </div>
          <div class="study-hybrid-detail-pane">
            ${this.renderDetailView(track)}
          </div>
        </div>
      </div>
    `;
  }

  renderDetailView(track) {
    const baseCases = this.getTrackBaseCases(track);
    const navCases = this.getNavigableCases(track);
    const c = (this.selectedCaseId ? baseCases.find(bc => bc.id === this.selectedCaseId) : null)
      || this.getCaseById(track, this.selectedCaseId)
      || navCases[0]
      || baseCases[0]
      || track.cases[0];
    if (!c) return `<p class="empty-state">No case selected</p>`;
    const isF2lTrack = this.isF2lStudyTrack();
    const f2lMode = this.getActiveF2lStudyMode();
    const mirrorPartnerId = f2lMode === "essential" ? getEssentialMirrorPartnerId(c.id) : null;
    const isFlippedMirror = Boolean(mirrorPartnerId && !ESSENTIAL_F2L_IDS.has(c.id));
    const isPracticeableCase = Boolean(track.caseById.has(c.id));

    const navIdx = navCases.findIndex(nc => nc.id === c.id);
    const navCountText = navCases.length > 0
      ? `${navIdx >= 0 ? navIdx + 1 : 1} / ${navCases.length}`
      : '';

    const { algs, prefAlgId, preferredAlg } = this.getPreferredAlgObj(track, c);
    const activePreviewAlg = algs.find(a => a.id === this.previewAlgId) || preferredAlg || algs[0];
    const displayId = formatCaseDisplayId(c.id);
    const distinctName = getDistinctCaseName(c);
    const formatAufBadge = (auf) => {
      if (!auf) return "Start: Standard";
      return `Start: ${auf}`;
    };

    const currentSpeed = Number(this.getSimSpeed ? this.getSimSpeed() : 1) || 1;
    return `
      <div class="study-detail-view">
        <div class="study-detail-card">
          <div class="study-detail-header">
            <div class="study-detail-title-group">
              <span class="study-detail-id">${displayId}</span>
              ${isFlippedMirror ? '<span class="study-card-mirror-pill">Mirrored</span>' : ''}
              ${c.opposite ? `<span class="study-detail-opp" data-tooltip="Opposite / inverse CLL case: ${escapeHtml(c.opposite)}">(Opp ${escapeHtml(c.opposite)})</span>` : ''}
              ${distinctName ? `<h3 class="study-detail-name">${distinctName}</h3>` : ''}
              <span class="study-detail-group">${c.group}</span>
              ${isPracticeableCase ? `<button type="button" id="studyPracticeThisBtn" class="btn btn-primary btn-small" data-case-id="${c.id}">Drill this case &rarr;</button>` : ''}
            </div>
            <div class="study-detail-nav-btns">
              ${mirrorPartnerId ? `<button type="button" id="studyFlipMirrorBtn" class="btn btn-xs btn-f2l-flip ${isFlippedMirror ? 'active' : ''}" data-mirror-partner-id="${escapeHtml(mirrorPartnerId)}" data-tooltip="Flip to mirrored counterpart (${escapeHtml(formatCaseDisplayId(mirrorPartnerId))})" aria-pressed="${isFlippedMirror}">⇄ Flip Mirror</button>` : ''}
              <button type="button" id="studyPrevCaseBtn" class="btn btn-xs">&larr; Prev</button>
              ${navCountText ? `<span class="study-nav-count" data-tooltip="Cycling through selected/filtered cases">${navCountText}</span>` : ''}
              <button type="button" id="studyNextCaseBtn" class="btn btn-xs">Next &rarr;</button>
            </div>
          </div>

          <div class="study-detail-grid">
            <div class="study-visual-box">
              <div class="study-visual-top-strip">
                ${isF2lTrack ? '' : `<div class="study-visual-diagram" id="studyDetailDiagram">
                  <span class="study-visual-loading">Loading diagram...</span>
                </div>`}
                <div class="study-start-angle-meta" id="studyStartAngleMeta">
                  <span class="study-auf-pill ${activePreviewAlg?.startAuf ? 'has-auf' : ''}">${formatAufBadge(activePreviewAlg?.startAuf)}</span>
                  <span class="study-auf-alg">${activePreviewAlg ? escapeHtml(algDisplayText(activePreviewAlg)) : ''}</span>
                </div>
              </div>
              <div class="study-visual-3d-wrap" id="studyDetail3dWrap">
                <span class="study-visual-loading" style="display:flex;height:100%;align-items:center;justify-content:center;">Loading 3D...</span>
              </div>
              <div class="study-mini-sim-bar" role="group" aria-label="Inline 3D algorithm playback">
                <button type="button" class="btn btn-xs btn-icon-only study-mini-btn" id="studyMiniStartBtn" data-tooltip="Jump to case start" aria-label="Jump to case start">${ICON_SKIP_START}</button>
                <button type="button" class="btn btn-xs btn-icon-only study-mini-btn" id="studyMiniPrevBtn" data-tooltip="Step back 1 move" aria-label="Step back 1 move">${ICON_STEP_BACK}</button>
                <button type="button" class="btn btn-xs btn-icon-only btn-primary study-mini-play-btn" id="studyMiniPlayBtn" data-play-state="play" data-tooltip="Play / Pause algorithm" aria-label="Play algorithm">${ICON_PLAY}</button>
                <button type="button" class="btn btn-xs btn-icon-only study-mini-btn" id="studyMiniNextBtn" data-tooltip="Step forward 1 move" aria-label="Step forward 1 move">${ICON_STEP_FORWARD}</button>
                <button type="button" class="btn btn-xs btn-icon-only study-mini-btn" id="studyMiniEndBtn" data-tooltip="Jump to solved end" aria-label="Jump to solved end">${ICON_SKIP_END}</button>
                <button type="button" class="btn btn-xs study-mini-speed-btn" id="studyMiniSpeedBtn" data-tooltip="Cycle 3D playback pace (site-wide)" aria-label="Playback pace ${currentSpeed}x">${currentSpeed}x</button>
              </div>
              <div class="study-mini-step-status" id="studyMiniStepStatus" aria-live="polite">Ready</div>
              <div class="study-visual-3d-controls">
                <button type="button" class="btn btn-xs" id="studyReset3dBtn" data-tooltip="Reset 3D camera orientation" aria-label="Reset 3D camera orientation">${ICON_RESET_ANGLE}<span>Reset 3D</span></button>
                <button type="button" class="btn btn-xs btn-primary" id="studySimulateThisBtn" data-case-id="${c.id}" data-tooltip="Open interactive 3D popup simulator with clickable move timeline &amp; variant switcher">${ICON_POPUP_SIM}<span>Popup Sim</span></button>
              </div>
            </div>

            <div class="study-detail-body">
              ${c.description ? `<p class="study-detail-desc">${c.description}</p>` : ''}

              <div class="study-algs-section">
                <h4 class="study-section-title">Algorithms &amp; Fingertricks (${algs.length}) <small class="study-alg-hint">Click any option to preview its starting angle</small></h4>
                <div class="study-alg-list">
                  ${algs.map(a => {
                    const isPref = a.id === prefAlgId;
                    const isPreview = activePreviewAlg && a.id === activePreviewAlg.id;
                    const aufText = a.startAuf ? `Start: ${a.startAuf}` : 'Start: Standard';
                    const algMoveCount = a.moveCount ?? countAlgMoves(a.alg || '', { puzzle: this.currentPuzzle });
                    const customLabel = this.getAlgCustomLabel ? this.getAlgCustomLabel(c, a) : "";
                    return `
                      <div class="study-alg-row ${isPref ? 'preferred' : ''} ${isPreview ? 'previewing' : ''}" data-case-id="${c.id}" data-alg-id="${a.id}" role="button" tabindex="0" data-tooltip="Click to preview this algorithm's starting top-layer angle">
                        <button type="button" class="study-star-btn ${isPref ? 'starred' : ''}" data-case-id="${c.id}" data-alg-id="${a.id}" data-tooltip="${isPref ? 'Preferred algorithm' : 'Set as preferred algorithm'}" aria-label="${isPref ? 'Preferred algorithm' : 'Set as preferred algorithm'}">
                          ${isPref ? '★' : '☆'}
                        </button>
                        <div class="study-alg-info">
                          <span class="study-alg-text">${escapeHtml(algDisplayText(a))}</span>
                          <div class="study-alg-meta-row">
                            ${algMoveCount > 0 ? `<span class="study-auf-badge">${algMoveCount}m</span>` : ''}
                            <span class="study-auf-badge ${a.startAuf ? 'has-auf' : ''}">${aufText}</span>
                            ${a.isCustom ? '<span class="study-custom-alg-badge" data-tooltip="Verified against KPuzzle simulation">Custom ✓</span>' : ''}
                            ${a.ohBadge ? `<span class="oh-alg-badge">${escapeHtml(a.ohBadge)}</span>` : ''}
                            ${customLabel ? `<span class="study-alg-custom-label" data-tooltip="Custom label">${escapeHtml(customLabel)}</span>` : ''}
                            ${a.note ? `<span class="study-alg-note">${escapeHtml(a.note)}</span>` : ''}
                          </div>
                        </div>
                        <div class="study-alg-actions">
                          ${this.onEditLabel ? `<button type="button" class="btn btn-xs btn-alg-label" data-case-id="${c.id}" data-alg-id="${a.id}" data-tooltip="Customize trigger or memory label">Label</button>` : ''}
                          <button type="button" class="btn btn-xs btn-alg-sim" data-case-id="${c.id}" data-alg-id="${a.id}" data-alg="${escapeHtml(a.alg)}" data-tooltip="Simulate this algorithm in the 3D popup" aria-label="Simulate algorithm ${escapeHtml(algDisplayText(a))} in 3D popup">${ICON_POPUP_SIM}<span>Sim</span></button>
                          ${a.isCustom ? `<button type="button" class="btn btn-xs study-custom-alg-del-btn" data-case-id="${c.id}" data-alg-id="${a.id}" data-tooltip="Remove this custom algorithm" aria-label="Delete custom algorithm">&times;</button>` : ''}
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>

                <div class="study-custom-alg-form" data-case-id="${c.id}">
                  <div class="study-custom-alg-form-row">
                    <input type="text" id="studyCustomAlgInput" class="study-custom-alg-input" placeholder="${this.currentPuzzle === 'fto' ? "Add your own alg, corner in front (e.g. R B' R' B)" : "Add your own alg (e.g. R U R' U' ...)"}" aria-label="Custom algorithm moves" />
                    <input type="text" id="studyCustomAlgNoteInput" class="study-custom-alg-note-input" placeholder="Trigger / note (optional)" aria-label="Algorithm trigger or note" />
                    <button type="button" id="studyAddCustomAlgBtn" class="btn btn-xs btn-primary" data-case-id="${c.id}">Verify &amp; Add</button>
                  </div>
                  <div id="studyCustomAlgFeedback" class="study-custom-alg-feedback ${this.customAlgNotice?.caseId === c.id ? (this.customAlgNotice.ok ? 'ok' : 'err') : ''}" ${this.customAlgNotice?.caseId === c.id ? '' : 'hidden'}>${this.customAlgNotice?.caseId === c.id ? escapeHtml(this.customAlgNotice.msg) : ''}</div>
                </div>
              </div>

            </div>
          </div>
        </div>
      </div>
    `;
  }

  renderGuideView(track) {
    return renderStudyGuideViewHtml({
      currentPuzzle: this.currentPuzzle,
      currentTrackId: this.currentTrackId,
      track
    });
  }

  renderTwoSidedView(track) {
    return renderTwoSidedViewHtml({
      currentPuzzle: this.currentPuzzle,
      currentTrackId: this.currentTrackId,
      track,
      getPllMode: () => this.getPllMode?.(),
      getOllMode: () => this.getOllMode?.(),
      renderGroupFilterBar: (t) => this.renderGroupFilterBar(t),
      getGroupedSections: (t) => this.getGroupedSections(t),
      getTrackBaseCases: (t) => this.getTrackBaseCases(t)
    });
  }

  bindEvents(track, is222FaceOrLayer = false) {
    // 4-Tier 3x3 F2L Curriculum switcher
    this.container.querySelectorAll('[data-study-f2l-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMode = sanitizeF2lMode(btn.dataset.studyF2lMode);
        this.activeGroupFilters.clear();
        this.previewAlgId = null;
        this.selectedCaseId = null;
        if (this.onSetF2lMode) {
          const prevMode = sanitizeF2lMode(this.getF2lMode ? this.getF2lMode() : 'basic');
          this.onSetF2lMode(nextMode);
          if (prevMode === nextMode) this.render();
        } else {
          this.render();
        }
      });
    });

    // 2-Look vs Full OLL / PLL switcher (synced with Stats & Settings)
    this.container.querySelectorAll('[data-study-oll-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.studyOllMode === '2look' ? '2look' : 'full';
        this.activeGroupFilters.clear();
        this.previewAlgId = null;
        if (this.onSetOllMode) {
          const prevMode = this.getOllMode ? this.getOllMode() : 'full';
          this.onSetOllMode(nextMode);
          if (prevMode === nextMode) this.render();
        } else {
          this.render();
        }
      });
    });

    this.container.querySelectorAll('[data-study-pll-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.studyPllMode === '2look' ? '2look' : 'full';
        this.activeGroupFilters.clear();
        this.previewAlgId = null;
        if (this.onSetPllMode) {
          const prevMode = this.getPllMode ? this.getPllMode() : 'full';
          this.onSetPllMode(nextMode);
          if (prevMode === nextMode) this.render();
        } else {
          this.render();
        }
      });
    });

    // 3x3 OH Hand & Table Abuse switchers
    this.container.querySelectorAll('.oh-hand-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.ohHand && this.onSetOhHand) {
          this.previewAlgId = null;
          this.onSetOhHand(btn.dataset.ohHand);
        }
      });
    });

    this.container.querySelectorAll('.oh-table-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.ohTable && this.onSetOhTableAbuse) {
          this.previewAlgId = null;
          this.onSetOhTableAbuse(btn.dataset.ohTable === 'table');
        }
      });
    });

    if (is222FaceOrLayer) {
      if (track.tutorial) {
        bindFtoTutorialEvents(this.container, this.ftoTutorialState, track.id, {
          onRerender: () => this.render(),
          onQuickSimSolutions: this.onQuickSimSolutions,
          onSimulateCase: this.onSimulateCase,
          getSimSpeed: this.getSimSpeed,
          getShowReflection: this.getShowReflection
        });
      } else if (this.currentTrackId === 'tutorial') {
        const tutorialOpts = {
          onRerender: () => this.render(),
          onQuickSimSolutions: this.onQuickSimSolutions,
          onSimulateCase: this.onSimulateCase,
          getSimSpeed: this.getSimSpeed,
          getShowReflection: this.getShowReflection
        };
        if (this.currentPuzzle === '333') {
          bindThreeByThreeTutorialEvents(this.container, this.threeByThreeTutorialState, tutorialOpts);
        } else {
          bindTwoByTwoTutorialEvents(this.container, this.tutorialState, tutorialOpts);
        }
      } else if (this.currentTrackId === 'face') {
        bindFirstFaceStudyEvents(this.container, {
          onQuickSimSolutions: this.onQuickSimSolutions,
          getSimSpeed: this.getSimSpeed,
          getShowReflection: this.getShowReflection
        });
      } else {
        bindFirstLayerStudyEvents(this.container, this.firstLayerExplorerState, {
          onRerender: () => this.render(),
          onQuickSimSolutions: this.onQuickSimSolutions,
          getSimSpeed: this.getSimSpeed,
          onSetSimSpeed: this.onSetSimSpeed,
          getShowReflection: this.getShowReflection
        });
      }
      return;
    }

    // Subnav view buttons
    this.container.querySelectorAll('.study-subnav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.setView(btn.dataset.view);
      });
    });

    // Group filter pills: consistent multi-select toggle across all tracks; "All" resets filter
    this.container.querySelectorAll('.study-group-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.onlySelected) {
          this.onlySelectedFilter = !this.onlySelectedFilter;
        } else {
          const grp = btn.dataset.group;
          if (grp === "all") {
            this.activeGroupFilters.clear();
          } else if (this.activeGroupFilters.has(grp)) {
            this.activeGroupFilters.delete(grp);
          } else {
            this.activeGroupFilters.add(grp);
          }
        }
        this.render();
      });
    });

    // Essential F2L card flip buttons (base <-> left/right mirror)
    this.container.querySelectorAll('.btn-f2l-flip[data-essential-base-id]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const baseId = btn.dataset.essentialBaseId;
        if (!baseId) return;
        if (this.flippedEssentialIds.has(baseId)) {
          this.flippedEssentialIds.delete(baseId);
        } else {
          this.flippedEssentialIds.add(baseId);
        }
        this.render();
      });
    });

    const flipDetailBtn = this.container.querySelector('#studyFlipMirrorBtn');
    if (flipDetailBtn) {
      flipDetailBtn.addEventListener('click', () => {
        const partnerId = flipDetailBtn.dataset.mirrorPartnerId;
        if (!partnerId) return;
        this.selectedCaseId = partnerId;
        this.previewAlgId = null;
        this.render();
      });
    }

    const picker = this.container.querySelector('.study-hybrid-grid-pane');
    const selected = picker?.querySelector?.('.selected');
    if (selected && picker.scrollWidth > picker.clientWidth) {
      picker.scrollLeft = selected.offsetLeft - (picker.clientWidth - selected.offsetWidth) / 2;
    }

    // Card click in hybrid view (stays in hybrid, updates right detail pane)
    this.container.querySelectorAll('.study-hybrid-card').forEach(card => {
      card.addEventListener('click', () => {
        this.selectedCaseId = card.dataset.caseId;
        this.previewAlgId = null;
        this.render();
      });
    });

    // Card click in grid -> open Grid + 3D on that exact case
    this.container.querySelectorAll('.study-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return; // handled by button
        this.selectedCaseId = card.dataset.caseId;
        this.previewAlgId = null;
        this.setView('hybrid', { keepSelected: true });
      });
    });

    // Detail button -> open Grid + 3D on that exact case
    this.container.querySelectorAll('.btn-study-view').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectedCaseId = btn.dataset.caseId;
        this.previewAlgId = null;
        this.setView('hybrid', { keepSelected: true });
      });
    });

    // Simulate buttons -> open in-place #quickSimModal popup with all alg variants
    this.container.querySelectorAll('.btn-study-sim').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const c = this.getCaseById(track, btn.dataset.caseId);
        if (c) this.openCaseQuickSim(track, c);
      });
    });

    this.container.querySelectorAll('.btn-alg-label').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const c = this.getCaseById(track, btn.dataset.caseId);
        if (c && this.onEditLabel) {
          const algs = this.getCaseAlgs(track, c);
          const algObj = algs.find(a => a.id === btn.dataset.algId) || algs[0];
          this.onEditLabel(c, algObj);
        }
      });
    });

    this.container.querySelectorAll('.btn-alg-sim').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const c = this.getCaseById(track, btn.dataset.caseId);
        if (c) this.openCaseQuickSim(track, c, btn.dataset.algId);
      });
    });

    // Click alg row to preview its starting top-layer angle on 2D + 3D flashcard
    this.container.querySelectorAll('.study-alg-row').forEach(row => {
      const selectPreview = () => {
        const caseId = row.dataset.caseId;
        const algId = row.dataset.algId;
        const c = this.getCaseById(track, caseId);
        if (!c || !algId) return;
        this.previewAlgId = algId;
        this.container.querySelectorAll('.study-alg-row').forEach(r => {
          r.classList.toggle('previewing', r.dataset.algId === algId);
        });
        const algObj = this.getCaseAlgs(track, c).find(a => a.id === algId);
        const metaEl = this.container.querySelector('#studyStartAngleMeta');
        if (metaEl && algObj) {
          metaEl.innerHTML = `
            <span class="study-auf-pill ${algObj.startAuf ? 'has-auf' : ''}">${algObj.startAuf ? 'Start: ' + algObj.startAuf : 'Start: Standard'}</span>
            <span class="study-auf-alg">${escapeHtml(algDisplayText(algObj))}</span>
          `;
        }
        this.populateDetailVisuals(track, c);
      };
      row.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        selectPreview();
      });
      row.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button')) {
          e.preventDefault();
          selectPreview();
        }
      });
    });

    // Star preferred algorithm button
    this.container.querySelectorAll('.study-star-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const caseId = btn.dataset.caseId;
        const algId = btn.dataset.algId;
        setPreferredAlg(caseId, algId, this.currentPuzzle, this.getPrefSubScope());
        this.previewAlgId = algId;
        this.render();
      });
    });

    // Delete custom algorithm button
    this.container.querySelectorAll('.study-custom-alg-del-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const caseId = btn.dataset.caseId;
        const algId = btn.dataset.algId;
        const c = this.getCaseById(track, caseId);
        removeCustomAlgForCase(this.currentPuzzle, caseId, algId);
        if (this.previewAlgId === algId) {
          this.previewAlgId = null;
        }
        if (c) {
          const remaining = this.getCaseAlgs(track, c);
          const fallback = remaining.find(a => a.isDefault) || remaining[0];
          const currentPref = getPreferredAlg(caseId, fallback?.id, this.currentPuzzle, this.getPrefSubScope());
          if (currentPref === algId && fallback) {
            setPreferredAlg(caseId, fallback.id, this.currentPuzzle, this.getPrefSubScope());
          }
        }
        this.customAlgNotice = { caseId, ok: true, msg: 'Removed custom algorithm.' };
        this.render();
      });
    });

    // Verify & Add custom algorithm form
    const customAddBtn = this.container.querySelector('#studyAddCustomAlgBtn');
    const customAlgInput = this.container.querySelector('#studyCustomAlgInput');
    const customNoteInput = this.container.querySelector('#studyCustomAlgNoteInput');
    const customFeedback = this.container.querySelector('#studyCustomAlgFeedback');
    if (customAddBtn && customAlgInput) {
      const submitCustomAlg = async () => {
        const caseId = customAddBtn.dataset.caseId;
        const c = this.getCaseById(track, caseId);
        if (!c) return;
        const rawAlg = customAlgInput.value;
        const triggerNote = customNoteInput?.value || '';

        customAddBtn.disabled = true;
        if (customFeedback) {
          customFeedback.hidden = false;
          customFeedback.className = 'study-custom-alg-feedback pending';
          customFeedback.textContent = 'Checking the algorithm...';
        }

        const res = await verifyCustomAlgForCase(this.currentPuzzle, this.currentTrackId, c, rawAlg);
        if (this.selectedCaseId !== caseId) return;

        if (!res.valid) {
          customAddBtn.disabled = false;
          if (customFeedback) {
            customFeedback.hidden = false;
            customFeedback.className = 'study-custom-alg-feedback err';
            customFeedback.textContent = res.reason || 'Invalid algorithm for this case.';
          }
          return;
        }

        const created = addCustomAlgForCase(this.currentPuzzle, caseId, {
          alg: res.normalizedAlg,
          trigger: triggerNote,
          startAuf: res.startAuf
        });
        if (created) {
          setPreferredAlg(caseId, created.id, this.currentPuzzle, this.getPrefSubScope());
          this.previewAlgId = created.id;
          this.customAlgNotice = { caseId, ok: true, msg: res.reason || 'Verified & added!' };
        }
        this.render();
      };

      customAddBtn.addEventListener('click', submitCustomAlg);
      customAlgInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitCustomAlg();
        }
      });
      if (customNoteInput) {
        customNoteInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submitCustomAlg();
          }
        });
      }
    }

    // Prev / Next case in detail & hybrid view (cycles only through selected cases when any are selected)
    const prevBtn = this.container.querySelector('#studyPrevCaseBtn');
    const nextBtn = this.container.querySelector('#studyNextCaseBtn');
    if (prevBtn && nextBtn) {
      const cases = this.getNavigableCases(track);
      const idx = cases.findIndex(c => c.id === this.selectedCaseId);
      prevBtn.addEventListener('click', () => {
        if (cases.length === 0) return;
        const curIdx = idx >= 0 ? idx : 0;
        const nextIdx = (curIdx - 1 + cases.length) % cases.length;
        this.selectedCaseId = cases[nextIdx].id;
        this.previewAlgId = null;
        this.render();
      });
      nextBtn.addEventListener('click', () => {
        if (cases.length === 0) return;
        const curIdx = idx >= 0 ? idx : -1;
        const nextIdx = (curIdx + 1) % cases.length;
        this.selectedCaseId = cases[nextIdx].id;
        this.previewAlgId = null;
        this.render();
      });
    }

    const startDrill = caseIds => this.onStartAlgDrill?.({
      puzzleId: this.currentPuzzle, trackId: this.currentTrackId, caseIds, temporary: true
    });
    this.container.querySelector("#studyDrillFiltered")?.addEventListener("click", () => {
      startDrill(this.getFilteredCases(track).map(c => c.id));
    });

    // Practice this case button
    const practiceBtn = this.container.querySelector('#studyPracticeThisBtn');
    if (practiceBtn) {
      practiceBtn.addEventListener('click', () => {
        const c = this.getCaseById(track, practiceBtn.dataset.caseId);
        if (c && this.onStartAlgDrill) startDrill([c.id]);
        else if (c && this.onPracticeCase) {
          this.onPracticeCase(c);
        }
      });
    }

    // Open in-place popup simulator button
    const simBtn = this.container.querySelector('#studySimulateThisBtn');
    if (simBtn) {
      simBtn.addEventListener('click', () => {
        const c = this.getCaseById(track, simBtn.dataset.caseId);
        if (c) this.openCaseQuickSim(track, c, this.previewAlgId || null);
      });
    }

    // Populate visual representations
    const token = this._renderToken;
    if (this.currentView === 'grid') {
      if (this.isF2lStudyTrack()) {
        this.populateTwoSided3d(track, token);
      } else {
        this.populateGridVisuals(track, token);
      }
    } else if (this.currentView === 'hybrid') {
      if (!this.isF2lStudyTrack()) {
        this.populateGridVisuals(track, token);
      }
      const fallbackCase = this.getNavigableCases(track)[0] || this.getTrackBaseCases(track)[0] || track.cases[0];
      const c = this.getCaseById(track, this.selectedCaseId) || fallbackCase;
      if (c) {
        this.populateDetailVisuals(track, c, token);
      }
    } else if (this.currentView === 'twosided') {
      this.populateTwoSided3d(track, token);
    }
  }

  async populateTwoSided3d(track, token = this._renderToken) {
    return this._twoSidedCtrl.populate(track, token);
  }

  async populateGridVisuals(track, token = this._renderToken) {
    const puzzle = this.currentPuzzle;
    const trackId = this.currentTrackId;
    const visualEls = this.container.querySelectorAll('.study-card-visual');
    for (const el of visualEls) {
      if (token !== this._renderToken) return;
      const caseId = el.dataset.caseId;
      const c = track.caseById.get(caseId);
      if (!c) continue;
      try {
        const svg = await renderCaseSvg(puzzle, trackId, c);
        if (token === this._renderToken && this.currentPuzzle === puzzle && this.currentTrackId === trackId && (this.currentView === 'grid' || this.currentView === 'hybrid')) {
          el.innerHTML = svg;
        }
      } catch (err) {
        console.error("Failed to render visual for", caseId, err);
      }
    }
  }

  async populateDetailVisuals(track, c, token = this._renderToken) {
    return this._miniPlayer.populateDetailVisuals(track, c, token);
  }

  applyReflection() {
    this._miniPlayer.applyReflection();
  }
}

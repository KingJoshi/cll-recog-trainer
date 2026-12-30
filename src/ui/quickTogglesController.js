// Floating side panel for cube display, inspection, solutions and solve statistics.

import { PUZZLES } from '../data/algRegistry.js';
import { isTimerViewMode, isSimulateViewMode } from '../state/appStore.js';
import { showToast } from './toastService.js';
import { getKeypadRows } from '../cube/puzzleMoves.js';

export const QUICK_TOGGLES_COLLAPSED_KEY = 'cll_quick_toggles_collapsed';

/**
 * Pure computation of visibility, active state, labels, and tooltips for the quick display controls.
 */
export function computeQuickTogglesViewState(state = {}, { stageShown = true } = {}) {
  const puzzle = state.currentPuzzle || '333';
  const isTimer = isTimerViewMode(state);
  const isSim = isSimulateViewMode(state);
  const activePDef = PUZZLES[puzzle];
  const customNoScramble = Boolean(
    activePDef?.isCustomEvent && (!activePDef.wcaEvent || activePDef.wcaEvent === 'none')
  );

  const dockHidden = Boolean(state.focusMode && isTimer);

  const reflectionActive = Boolean(state.showReflection);
  const reflection = {
    visible: !customNoScramble,
    active: reflectionActive,
    label: 'Hidden faces',
    tooltip: reflectionActive ? 'Hide extra stickers around the cube' : 'Show stickers from hidden faces',
    ariaLabel: 'Hidden faces'
  };

  const cubeActive = Boolean(state.solveShowCube);
  const cube = {
    visible: isTimer && !customNoScramble,
    active: cubeActive,
    label: '3D Cube',
    tooltip: cubeActive ? '3D Cube: Shown (click to hide)' : '3D Cube: Hidden (click to show)',
    ariaLabel: cubeActive ? 'Hide 3D Cube' : 'Show 3D Cube'
  };

  const inspectionActive = Boolean(state.solveInspection);
  const inspection = {
    visible: isTimer,
    active: inspectionActive,
    label: '15s Inspection',
    tooltip: inspectionActive ? '15s Inspection: On (click to turn off)' : '15s Inspection: Off (click to turn on)',
    ariaLabel: inspectionActive ? 'Turn off 15s inspection timer' : 'Turn on 15s inspection timer'
  };

  const solutionsKind = (puzzle === '333' || puzzle === '333oh')
    ? 'cross'
    : (puzzle === '222' ? 'layer' : null);
  const solutionsLabel = solutionsKind === 'cross'
    ? 'Cross Solutions'
    : (solutionsKind === 'layer'
      ? (state.solveTarget === 'face' ? '1st Face Solutions' : '1st Layer Solutions')
      : 'Solutions');
  const solutionsActive = solutionsKind === 'cross'
    ? state.showCrossSolutionsWidget !== false
    : (solutionsKind === 'layer' ? state.showLayerSolutionsWidget !== false : false);
  const solutionsVisible = Boolean(
    solutionsKind && (isTimer || isSim) && !(isTimer && state.solveTarget === 'timer-drill')
  );
  const solutions = {
    visible: solutionsVisible,
    active: solutionsActive,
    kind: solutionsKind,
    label: solutionsLabel,
    tooltip: solutionsActive ? `${solutionsLabel}: Shown (click to hide)` : `${solutionsLabel}: Hidden (click to show)`,
    ariaLabel: solutionsActive ? `Hide ${solutionsLabel}` : `Show ${solutionsLabel}`
  };

  // The turn and rotation buttons are in the card of the main stage's puzzle, so only where that is shown.
  const freeTurnsActive = state.showFreeFaceTurns === true;
  const freeTurns = {
    visible: stageShown && getKeypadRows(puzzle).length > 0,
    active: freeTurnsActive,
    label: 'Free Face Turns',
    tooltip: freeTurnsActive ? 'Turn and rotation buttons: Shown (click to hide)' : 'Turn and rotation buttons: Hidden (click to show)',
    ariaLabel: freeTurnsActive ? 'Hide Free Face Turns' : 'Show Free Face Turns'
  };

  const statsMode = state.statsDisplayMode
    || (state.showStatsPanel === false ? 'none' : (state.advancedMode ? 'advanced' : 'basic'));
  const panelVis = state.statsPanelVisibility
    || (state.showStatsPanel === false ? 'hidden' : 'always');
  const statsActive = !(
    statsMode === 'none' ||
    state.showStatsPanel === false ||
    panelVis === 'hidden' ||
    (panelVis === 'solve-only' && !isTimer)
  );
  const stats = {
    visible: true,
    active: statsActive,
    label: 'Stats & History',
    tooltip: statsActive ? 'Hide stats and solve history' : 'Show stats and solve history',
    ariaLabel: statsActive ? 'Hide Stats & History' : 'Show Stats & History'
  };

  return {
    dockHidden,
    reflection,
    cube,
    inspection,
    solutions,
    freeTurns,
    stats
  };
}

/**
 * Controller for the collapsible quick display controls.
 */
export function createQuickTogglesController({
  appStore,
  solverWidgets = null,
  getStatsCtrl = () => null,
  getTooltipCtrl = () => null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
} = {}) {
  const dock = typeof document !== 'undefined' ? document.getElementById('quickTogglesDock') : null;
  const collapseBtn = typeof document !== 'undefined' ? document.getElementById('quickTogglesCollapseBtn') : null;
  const listEl = typeof document !== 'undefined' ? document.getElementById('quickTogglesList') : null;
  const reflectionBtn = typeof document !== 'undefined' ? document.getElementById('quickToggleReflectionBtn') : null;
  const cubeBtn = typeof document !== 'undefined' ? document.getElementById('quickToggleCubeBtn') : null;
  const inspectionBtn = typeof document !== 'undefined' ? document.getElementById('quickToggleInspectionBtn') : null;
  const solutionsBtn = typeof document !== 'undefined' ? document.getElementById('quickToggleSolutionsBtn') : null;
  const statsBtn = typeof document !== 'undefined' ? document.getElementById('quickToggleStatsBtn') : null;
  const freeTurnsBtn = typeof document !== 'undefined' ? document.getElementById('quickToggleFreeTurnsBtn') : null;

  const stageCard = typeof document !== 'undefined' ? document.querySelector('.cube-card') : null;

  const compact = globalThis.matchMedia?.('(max-width: 900px)');
  let desktopCollapsed = false;
  try {
    desktopCollapsed = storage?.getItem?.(QUICK_TOGGLES_COLLAPSED_KEY) === 'true';
  } catch {}
  let collapsed = compact?.matches || desktopCollapsed;

  function applyCollapseUI() {
    if (dock) {
      dock.classList.toggle('is-collapsed', collapsed);
    }
    if (listEl) {
      listEl.hidden = collapsed;
    }
    if (collapseBtn) {
      collapseBtn.setAttribute('aria-expanded', String(!collapsed));
      const label = collapsed ? 'Open quick settings' : 'Close quick settings';
      collapseBtn.setAttribute('aria-label', label);
      collapseBtn.setAttribute('data-tooltip', label);
    }
  }

  function setCollapsed(next) {
    collapsed = Boolean(next);
    // A phone popover is temporary. Remember only the desktop panel preference.
    if (!compact?.matches) {
      desktopCollapsed = collapsed;
      try {
        storage?.setItem?.(QUICK_TOGGLES_COLLAPSED_KEY, String(collapsed));
      } catch {}
    }
    applyCollapseUI();
  }

  function onViewportChange() {
    collapsed = compact.matches || desktopCollapsed;
    applyCollapseUI();
  }

  function onOutsideInteraction(e) {
    if (compact?.matches && !collapsed && !dock.contains(e.target)) setCollapsed(true);
  }

  function onEscape(e) {
    if (e.key !== 'Escape' || collapsed || dock.hidden || !compact?.matches) return;
    setCollapsed(true);
    collapseBtn.focus();
    e.stopPropagation();
  }

  function syncButton(btn, item) {
    if (!btn || !item) return;
    const label = btn.querySelector?.('.toggle-label');
    if (label) label.textContent = item.label;
    btn.hidden = !item.visible;
    btn.classList.toggle('is-active', Boolean(item.active));
    btn.setAttribute('aria-pressed', String(Boolean(item.active)));
    btn.setAttribute('aria-label', item.ariaLabel);
    btn.setAttribute('data-tooltip', item.tooltip);
  }

  function render() {
    const view = computeQuickTogglesViewState(appStore?.state || {}, { stageShown: !stageCard?.hidden });
    if (dock) {
      dock.hidden = view.dockHidden;
    }
    applyCollapseUI();
    syncButton(reflectionBtn, view.reflection);
    syncButton(cubeBtn, view.cube);
    syncButton(inspectionBtn, view.inspection);
    syncButton(solutionsBtn, view.solutions);
    syncButton(freeTurnsBtn, view.freeTurns);
    syncButton(statsBtn, view.stats);
  }

  function finishClick(btn, e) {
    if (compact?.matches && btn !== collapseBtn) {
      setCollapsed(true);
      if (e?.detail === 0) collapseBtn.focus();
    }
    if (e && e.detail > 0) {
      btn?.blur?.();
    }
    getTooltipCtrl()?.hide?.();
  }

  function onCollapseClick(e) {
    setCollapsed(!collapsed);
    finishClick(collapseBtn, e);
  }

  function onReflectionClick(e) {
    const next = !Boolean(appStore.state.showReflection);
    if (typeof appStore.setShowReflection === 'function') {
      appStore.setShowReflection(next);
    } else {
      appStore.state.showReflection = next;
      appStore.saveSettings?.();
      appStore.notify?.('reflection', { showReflection: next });
    }
    showToast(next ? 'Showing stickers from hidden faces' : 'Showing visible faces only', 'info', 1800);
    finishClick(reflectionBtn, e);
  }

  function onCubeClick(e) {
    const next = !Boolean(appStore.state.solveShowCube);
    appStore.setSolveShowCube?.(next);
    showToast(next ? '3D Cube: Shown' : '3D Cube: Hidden', 'info', 1800);
    finishClick(cubeBtn, e);
  }

  function onInspectionClick(e) {
    const next = !Boolean(appStore.state.solveInspection);
    appStore.setSolveInspection?.(next);
    showToast(next ? '15s Inspection: On' : '15s Inspection: Off', 'info', 1800);
    finishClick(inspectionBtn, e);
  }

  function onSolutionsClick(e) {
    const view = computeQuickTogglesViewState(appStore.state);
    const kind = view.solutions.kind;
    if (!kind) {
      finishClick(solutionsBtn, e);
      return;
    }
    const next = !view.solutions.active;
    const scr = appStore.state.currentSolveScramble || appStore.state.scrambleMoves || appStore.state.scramble;
    if (kind === 'cross') {
      appStore.setWidgetVisibility?.('showCrossSolutionsWidget', next);
      if (next) {
        const crossWidget = typeof document !== 'undefined' ? document.getElementById('crossSolutionsWidget') : null;
        if (crossWidget) crossWidget.open = true;
        appStore.state.crossSolutionsOpen = true;
        appStore.saveSettings?.();
        if (scr) solverWidgets?.updateCrossSolutions?.(scr);
      }
      showToast(next ? 'Cross Solutions: Shown' : 'Cross Solutions: Hidden', 'info', 1800);
    } else {
      appStore.setWidgetVisibility?.('showLayerSolutionsWidget', next);
      if (next) {
        const layerWidget = typeof document !== 'undefined' ? document.getElementById('layerSolutionsWidget') : null;
        if (layerWidget) layerWidget.open = true;
        appStore.state.layerSolutionsOpen = true;
        appStore.saveSettings?.();
        if (scr) solverWidgets?.updateLayerSolutions?.(scr);
      }
      showToast(next ? `${view.solutions.label}: Shown` : `${view.solutions.label}: Hidden`, 'info', 1800);
    }
    if (next) {
      const id = kind === 'cross' ? 'crossSolutionsWidget' : 'layerSolutionsWidget';
      document.getElementById(id)?.scrollIntoView?.({ block: 'nearest' });
    }
    finishClick(solutionsBtn, e);
  }

  function onStatsClick(e) {
    const view = computeQuickTogglesViewState(appStore.state);
    if (view.stats.active) {
      appStore.setStatsPanelVisibility?.('hidden');
      showToast('Stats & History: Hidden', 'info', 1800);
    } else {
      appStore.setStatsPanelVisibility?.('always');
      if (appStore.state.statsCollapsed) {
        appStore.state.statsCollapsed = false;
        appStore.saveSettings?.();
        getStatsCtrl()?.syncStatsPanel?.();
      }
      // The first open loads the log asynchronously. Scroll after it has a height.
      const panel = document.getElementById('statsPanel');
      const reveal = () => {
        if (panel && !panel.hidden && !appStore.state.statsCollapsed) {
          panel.scrollIntoView?.({ block: 'start' });
        }
      };
      const pending = getStatsCtrl()?.updateStatsTable?.();
      if (pending?.then) pending.then(reveal);
      else reveal();
    }
    finishClick(statsBtn, e);
  }

  function onFreeTurnsClick(e) {
    const next = appStore.state.showFreeFaceTurns !== true;
    // Open it too: the toggle is for the buttons, not for a closed bar. Saved with the setting.
    if (next) appStore.state.freeMovesOpen = true;
    appStore.setWidgetVisibility?.('showFreeFaceTurns', next);
    if (next) {
      const panel = document.getElementById('freeMovesPanel');
      if (panel) {
        panel.open = true;
        panel.scrollIntoView?.({ block: 'nearest' });
      }
    }
    showToast(next ? 'Free Face Turns: Shown' : 'Free Face Turns: Hidden', 'info', 1800);
    finishClick(freeTurnsBtn, e);
  }

  compact?.addEventListener?.('change', onViewportChange);
  dock?.ownerDocument?.addEventListener('pointerdown', onOutsideInteraction);
  dock?.ownerDocument?.addEventListener('focusin', onOutsideInteraction);
  dock?.ownerDocument?.addEventListener('keydown', onEscape, true);
  collapseBtn?.addEventListener('click', onCollapseClick);
  reflectionBtn?.addEventListener('click', onReflectionClick);
  cubeBtn?.addEventListener('click', onCubeClick);
  inspectionBtn?.addEventListener('click', onInspectionClick);
  solutionsBtn?.addEventListener('click', onSolutionsClick);
  statsBtn?.addEventListener('click', onStatsClick);
  freeTurnsBtn?.addEventListener('click', onFreeTurnsClick);

  const REACTIVE_EVENTS = new Set([
    'reflection',
    'widgetVisibility',
    'solveOptions',
    'advancedMode',
    'focusMode',
    'hydrate',
    'sessions',
    'customEvents'
  ]);
  const unsubscribe = appStore?.subscribe?.((evt) => {
    if (REACTIVE_EVENTS.has(evt)) {
      render();
    }
  });

  // The page, the case picker and the cube toggle each show and hide the puzzle.
  const stageObserver = stageCard && typeof MutationObserver !== 'undefined' ? new MutationObserver(render) : null;
  stageObserver?.observe(stageCard, { attributes: true, attributeFilter: ['hidden'] });

  function destroy() {
    stageObserver?.disconnect();
    compact?.removeEventListener?.('change', onViewportChange);
    dock?.ownerDocument?.removeEventListener('pointerdown', onOutsideInteraction);
    dock?.ownerDocument?.removeEventListener('focusin', onOutsideInteraction);
    dock?.ownerDocument?.removeEventListener('keydown', onEscape, true);
    collapseBtn?.removeEventListener('click', onCollapseClick);
    reflectionBtn?.removeEventListener('click', onReflectionClick);
    cubeBtn?.removeEventListener('click', onCubeClick);
    inspectionBtn?.removeEventListener('click', onInspectionClick);
    solutionsBtn?.removeEventListener('click', onSolutionsClick);
    statsBtn?.removeEventListener('click', onStatsClick);
    freeTurnsBtn?.removeEventListener('click', onFreeTurnsClick);
    unsubscribe?.();
  }

  return {
    render,
    setCollapsed,
    isCollapsed: () => collapsed,
    destroy
  };
}

// Rotation keys for the 3D puzzle on screen, opened from the side panel.

import { getRotationMoves } from '../cube/puzzleMoves.js';
import { rotateDisplay } from '../cube/viewRotation.js';
import { formatKeyCombo } from '../services/keyboardShortcuts.js';
import { escapeHtml } from '../services/htmlUtils.js';
import { isTimerViewMode, isSimulateViewMode } from '../state/appStore.js';

const isShown = el => Boolean(el?.isConnected && el.getClientRects().length);
const hasDisplay = node => node.nodeName === 'SCRAMBLE-DISPLAY' || Boolean(node.querySelector?.('scramble-display'));

/**
 * What the keys rotate: the puzzle of the main stage, or else every puzzle that
 * the open page shows (a lesson can show several).
 */
export function findRotationTarget({ stageDisplay = null, stageLocked = false, puzzleId = null, pageDisplays = [] }) {
  if (isShown(stageDisplay)) {
    return stageLocked ? null : { stage: true, puzzleId, displays: [stageDisplay] };
  }
  const displays = pageDisplays.filter(isShown);
  return displays.length ? { stage: false, puzzleId: displays[0].event, displays } : null;
}

export function createRotatePanel({
  appStore,
  cubeStage,
  freeMovesCtrl,
  isSolving = () => false,
  getTooltipCtrl = () => null
}) {
  const panel = document.getElementById('rotatePanel');
  const keys = document.getElementById('rotatePanelKeys');
  const closeBtn = document.getElementById('rotatePanelCloseBtn');
  const trigger = document.getElementById('quickToggleRotateBtn');
  const dock = document.getElementById('quickTogglesDock');
  const page = document.querySelector('main.app');
  let open = false;
  let rendered = '';

  function target() {
    return findRotationTarget({
      stageDisplay: cubeStage.getDisplay(),
      stageLocked: cubeStage.isTwoSidedLocked(),
      puzzleId: appStore.state.currentPuzzle,
      pageDisplays: [...page.querySelectorAll('scramble-display')]
    });
  }

  function renderKeys(found, moves) {
    const s = appStore.state;
    // The keyboard turns the main stage only, and not during recognition training.
    const keyboard = found.stage && (isTimerViewMode(s) || isSimulateViewMode(s))
      ? appStore.getKeyboardShortcuts()
      : {};
    const html = moves.map(m => {
      const combo = formatKeyCombo(keyboard[`move:${m.move}`]);
      return `<button type="button" class="rotate-key" data-rotate="${escapeHtml(m.move)}" aria-label="${escapeHtml(`${m.label}: ${m.title}`)}" data-tooltip="${escapeHtml(m.title + (combo ? ` · Keyboard: ${combo}` : ''))}">${escapeHtml(m.label)}</button>`;
    }).join('');
    if (html === rendered) return;
    const focused = keys.contains(document.activeElement);
    keys.innerHTML = rendered = html;
    if (focused) keys.querySelector('button').focus();
  }

  function sync() {
    const found = target();
    const moves = found ? getRotationMoves(found.puzzleId) : [];
    trigger.hidden = moves.length === 0;
    if (!moves.length) open = false;
    if (open) renderKeys(found, moves);
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    // On a desktop the keys take the place of the side panel.
    dock.classList.toggle('is-rotating', open);
  }

  function close({ focus = false } = {}) {
    open = false;
    sync();
    getTooltipCtrl()?.hide?.();
    if (!focus) return;
    // The button is not shown when the side panel is closed.
    const visible = trigger.getClientRects().length ? trigger : document.getElementById('quickTogglesCollapseBtn');
    visible?.focus();
  }

  function toggle({ keyboard = false } = {}) {
    if (open) {
      close({ focus: keyboard });
      return;
    }
    open = true;
    sync();
    if (open && keyboard) keys.querySelector('button')?.focus();
  }

  function onKeyClick(e) {
    const btn = e.target.closest('[data-rotate]');
    if (!btn) return;
    const move = btn.dataset.rotate;
    const found = target();
    if (found?.stage) {
      if (!isSolving()) void freeMovesCtrl.applyFreeMove(move);
    } else {
      for (const display of found?.displays || []) void rotateDisplay(display, move);
    }
    // Give Space back to the timer after a tap, but keep the place of a keyboard user.
    if (e.detail > 0) btn.blur();
  }

  keys.addEventListener('click', onKeyClick);
  closeBtn.addEventListener('click', e => close({ focus: e.detail === 0 }));
  panel.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close({ focus: true });
  });
  appStore.subscribe(evt => {
    if (evt === 'shortcuts' && open) sync();
  });

  // Lessons and case pages add their 3D views when they are ready.
  new MutationObserver(changes => {
    if (changes.some(c => [...c.addedNodes, ...c.removedNodes].some(hasDisplay))) sync();
  }).observe(page, { childList: true, subtree: true });

  return { sync, toggle, close, isOpen: () => open };
}

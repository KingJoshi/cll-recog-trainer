// Learn: the step-by-step guides for the FTO (Cuboss and Bencisco), and a Cuboss walkthrough for any scramble.

import { escapeHtml } from '../../services/htmlUtils.js';
import { generateWcaScrambleForPuzzle } from '../../services/scrambleService.js';
import { applyFtoAlg, countFtoMoves, isValidFtoAlg, tokenizeFtoAlg } from '../../cube/ftoEngine.js';
import { renderFtoStateSvg } from '../../cube/ftoCaseSvg.js';
import { ftoHoldLetters } from '../../cube/ftoHolds.js';
import { FTO_SOURCES } from '../../data/ftoData.js';
import { BENCISCO_LESSONS, CUBOSS_LESSONS } from '../../data/ftoTutorialData.js';
import {
  bindTutorialStepSimButtons,
  createInlineCubeManager,
  renderTutorialStepSectionsHtml
} from './inlineCubePlayer.js';
import {
  ICON_PLAY,
  ICON_RESET_ANGLE,
  ICON_SKIP_END,
  ICON_SKIP_START,
  ICON_STEP_BACK,
  ICON_STEP_FORWARD
} from '../../ui/transportIcons.js';

const DEFAULT_SCRAMBLE = "BR L' U B' R F' D BL U' L B R' BR' F U B' L' D' R BL' F U' BR B";

const cubeManagerFto = createInlineCubeManager({ maxLive: 6 });

export function createFtoTutorialState() {
  return { activeTab: 'guide', scramble: DEFAULT_SCRAMBLE, style: 'beginner', plan: null, planKey: '', error: '' };
}

const planKeyOf = state => `${state.style}|${state.scramble}`;

export async function ensureFtoTutorialPlan(state) {
  const key = planKeyOf(state);
  if (state.plan && state.planKey === key) return state.plan;
  state.error = '';
  let plan = null;
  let error = '';
  try {
    const bad = tokenizeFtoAlg(state.scramble).find(token => !isValidFtoAlg(token));
    if (bad) throw new Error(`"${bad}" is not an FTO turn. Use U, R, F, L, D, B, BR and BL, each with an optional '.`);
    const { solveFtoCuboss } = await import('../../cube/ftoCubossSolver.js');
    plan = solveFtoCuboss(state.scramble, { style: state.style });
  } catch (err) {
    error = err?.message || 'Could not compute the steps for this scramble.';
  }
  if (planKeyOf(state) !== key) return null; // a newer scramble was entered
  state.plan = plan;
  state.planKey = key;
  state.error = error;
  return plan;
}

const sourceLink = ({ label, url }) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;

const SOLVED = applyFtoAlg('');

function holdFigure(hold, title, text) {
  return `
    <div class="fto-hold">
      ${renderFtoStateSvg({
        state: SOLVED,
        hold,
        longitude: hold === 'edge' ? 60 : 0,
        letters: ftoHoldLetters(hold),
        label: `${title}: letters of the faces, front view and view from behind`
      })}
      <strong>${title}</strong>
      <p>${text}</p>
    </div>
  `;
}

function renderHoldCard() {
  return `
    <section class="guide-card guide-card-full">
      <h3 class="guide-card-title">How to hold and read it</h3>
      <div class="fto-holds">
        ${holdFigure('corner', 'Corner in front', 'One corner points at you. Scrambles use this hold, with white on top and green in front.')}
        ${holdFigure('edge', 'Edge in front', 'A small turn of the whole puzzle, a sixth of a circle. The front face is now flat below the top.')}
      </div>
      <ul class="guide-list">
        <li>A letter turns that face a third of a circle clockwise, as seen when you look straight at it. <code>'</code> turns it back. Every turn is a third, so there is no <code>R2</code>.</li>
        <li><code>Rw</code> turns two layers, <code>Rs</code> only the slice next to R, and <code>Ro</code> the whole puzzle. <code>T</code> turns the whole puzzle a quarter about the corner in front.</li>
        <li><code>y</code> is the small turn between the two holds. <code>{U,R}</code> and <code>{U,L}</code> say which two faces meet at the edge in front of you, with the letters of the corner hold.</li>
        <li>Six corners, twelve edges and 24 triangles. The three triangles of one colour look the same: any of them will do.</li>
      </ul>
    </section>
  `;
}

function cheatCard(title, badge, alg, text) {
  return `
    <div class="tut-cheat-card">
      <div class="tut-cheat-head"><strong>${title}</strong><span class="badge">${badge}</span></div>
      <code>${escapeHtml(alg)}</code>
      <span>${text}</span>
    </div>
  `;
}

function renderCubossGuide() {
  return `
    <section class="guide-card guide-card-full flb-hero-card">
      <h3 class="guide-card-title">Cuboss method: layer by layer</h3>
      <p class="flb-hero-lead">The first layer needs no algorithm. After it, the whole puzzle takes four short ones. Part 5 has the ways to get faster from the second video.</p>
      <div class="tut-cheat-grid">
        ${cheatCard('Middle edges', 'Edge, then corner in front', "R U R' U' y L' U' L U", 'And its mirror image for the left.')}
        ${cheatCard('Top corners', 'Corner in front', "R' L R L'", 'The sledge: turns two corners over.')}
        ${cheatCard('Top edges', 'Edge in front', "(R U' R' U') (R U' R' U')", 'Moves three edges anticlockwise.')}
        ${cheatCard('Triangles', 'Edge in front', "R U' Rs' U R' U' Rs U", 'Swaps two triangles.')}
      </div>
    </section>
    ${renderHoldCard()}
    ${renderTutorialStepSectionsHtml(CUBOSS_LESSONS, 'fto')}
    <section class="guide-card guide-card-full">
      <h3 class="guide-card-title">Sources</h3>
      <p>This guide follows two videos, in our own words: ${sourceLink(FTO_SOURCES.cubossBeginner)} and ${sourceLink(FTO_SOURCES.cubossFaster)}.</p>
    </section>
    <div class="tut-guide-cta-bar">
      <button type="button" class="btn btn-primary btn-small" data-tut-tab="walkthrough">Open the walkthrough &rarr;</button>
    </div>
  `;
}

function renderBenciscoGuide() {
  return `
    <div class="flb-wrap">
      <div class="flb-tab-panel">
        <section class="guide-card guide-card-full flb-hero-card">
          <h3 class="guide-card-title">Bencisco method: centres first</h3>
          <p class="flb-hero-lead">Build four centres, then six triples (a corner with its two triangles). When the centres and the three bottom triples are done, only three triples are left. Fewer turns than layer by layer, but you plan more yourself. Nearly everything after the centres is a sledge or a hedge.</p>
          <div class="tut-cheat-grid">
            ${cheatCard('Sledge (S)', 'Corner in front', S_TEXT, 'Top triples clockwise, right two turned over.')}
            ${cheatCard('Hedge (H)', 'Corner in front', H_TEXT, 'Top triples anticlockwise, right two turned over.')}
            ${cheatCard('Insert a triple', 'Corner in front', "L R L' R'", 'The last triple of the bottom layer.')}
            ${cheatCard('Last triangles', 'Edge in front', "R U' Rs' U R' U' Rs U", 'Swaps two triangles.')}
          </div>
        </section>
        ${renderHoldCard()}
        ${renderTutorialStepSectionsHtml(BENCISCO_LESSONS, 'fto')}
        <section class="guide-card guide-card-full">
          <h3 class="guide-card-title">Go on from here, and sources</h3>
          <p>Next to this guide are the sets of the method: <strong>L2C</strong> (last two centres), <strong>OLP</strong> (all pairs in one look), <strong>TCP</strong> (corners and triangles together) and <strong>1L3T</strong> (the whole last step).</p>
          <p>The method is by Ben Streeter. This guide draws on ${sourceLink(FTO_SOURCES.benStreeter)} and ${sourceLink(FTO_SOURCES.yutong)}. The algorithm sets come from the ${sourceLink(FTO_SOURCES.benciscoDb)}; each one was checked by computer.</p>
        </section>
      </div>
    </div>
  `;
}
const S_TEXT = "R' L R L'";
const H_TEXT = "R B' R' B";

function transportButton(cls, title, icon, disabled = false) {
  return `<button type="button" class="btn btn-xs btn-icon-only ${cls}" data-cube-id="fto-scramble-preview" title="${title}" aria-label="${title}" ${disabled ? 'disabled' : ''}>${icon}</button>`;
}

function renderWalkthrough(state) {
  const ready = Boolean(state.plan && state.planKey === planKeyOf(state));
  const count = countFtoMoves(state.scramble);
  const styleButton = (id, label) => `
    <button type="button" class="ui-seg-btn ${state.style === id ? 'active' : ''}" role="radio" aria-checked="${state.style === id}" data-fto-style="${id}">${label}</button>`;
  return `
    <section class="guide-card guide-card-full tut-controls-card">
      <div class="tut-scramble-card-layout">
        <div class="tut-scramble-3d-box tut-3d-card">
          <div class="tut-scramble-3d-head">
            <strong>Scramble</strong>
            <span class="badge">White top · Green front</span>
          </div>
          <div class="tut-3d-wrap tut-scramble-3d-wrap" data-cube-id="fto-scramble-preview" data-cube-puzzle="fto" data-cube-setup="" data-cube-moves="${escapeHtml(state.scramble)}">
            <span class="study-visual-loading">3D FTO</span>
          </div>
          <div class="tut-3d-controls" role="group" aria-label="Scramble preview controls">
            ${transportButton('tut-3d-reset-btn', 'Reset 3D angle', ICON_RESET_ANGLE)}
            ${transportButton('tut-3d-start-btn', 'Jump to solved', ICON_SKIP_START, true)}
            ${transportButton('tut-3d-prev-btn', 'Step back 1 turn', ICON_STEP_BACK, true)}
            ${transportButton('btn-primary tut-3d-play-btn', 'Play or pause the scramble', ICON_PLAY, !count)}
            ${transportButton('tut-3d-next-btn', 'Step forward 1 turn', ICON_STEP_FORWARD, !count)}
            ${transportButton('tut-3d-end-btn', 'Jump to the end of the scramble', ICON_SKIP_END, !count)}
            <span class="tut-3d-status">${count ? `0/${count}` : 'Solved'}</span>
          </div>
        </div>
        <div class="tut-scramble-controls-col">
          <div class="tut-scramble-row">
            <label for="ftoScrambleInput" class="tut-control-label">FTO scramble:</label>
            <input type="text" id="ftoScrambleInput" class="sim-input tut-scramble-input" value="${escapeHtml(state.scramble)}" spellcheck="false" autocomplete="off">
            <button type="button" class="btn btn-small btn-primary" id="ftoSolveBtn">Solve steps</button>
            <button type="button" class="btn btn-small" id="ftoNewScrambleBtn">New scramble</button>
          </div>
          <div class="tut-scramble-row">
            <span class="tut-control-label" id="ftoStyleLabel">Algorithms:</span>
            <div class="ui-seg-group" role="radiogroup" aria-labelledby="ftoStyleLabel">
              ${styleButton('beginner', 'Beginner')}
              ${styleButton('faster', 'Faster')}
            </div>
          </div>
          ${ready ? `
            <div class="tut-plan-summary">
              <span class="badge badge-solved">${state.plan.steps.length} steps</span>
              <span class="badge">${state.plan.totalMoves} turns</span>
              <span class="hint">${state.style === 'faster' ? 'With the clockwise edge cycle and the six triangle cycles.' : 'Only the algorithms of the first video.'}</span>
            </div>` : ''}
        </div>
      </div>
    </section>
    ${state.error ? `<div class="guide-card guide-card-full tut-error-card" role="alert">${escapeHtml(state.error)}</div>` : ''}
    ${ready
      ? renderTutorialStepSectionsHtml(state.plan.steps, 'fto')
      : (state.error ? '' : '<div class="guide-card guide-card-full"><span class="study-visual-loading">Computing the steps…</span></div>')}
  `;
}

export function renderFtoTutorialHtml(state, trackId) {
  if (trackId === 'bencisco-guide') return renderBenciscoGuide();
  const tab = state.activeTab === 'walkthrough' ? 'walkthrough' : 'guide';
  const tabButton = (id, label) =>
    `<button type="button" class="flb-subtab-btn ${tab === id ? 'active' : ''}" data-tut-tab="${id}" role="tab" aria-selected="${tab === id}">${label}</button>`;
  return `
    <div class="flb-wrap">
      <div class="flb-subtabs" role="tablist" aria-label="Cuboss guide views">
        ${tabButton('guide', '&#x1F4D6; Guide')}
        ${tabButton('walkthrough', '&#x1F9ED; Walkthrough')}
      </div>
      <div class="flb-tab-panel">${tab === 'guide' ? renderCubossGuide() : renderWalkthrough(state)}</div>
    </div>
  `;
}

export function bindFtoTutorialEvents(
  container,
  state,
  trackId,
  { onRerender, onQuickSimSolutions, onSimulateCase, getSimSpeed, getShowReflection } = {}
) {
  if (!container) return;
  const bencisco = trackId === 'bencisco-guide';
  const walkthrough = !bencisco && state.activeTab === 'walkthrough';

  const showSteps = (steps, titlePrefix) => {
    bindTutorialStepSimButtons(container, steps, 'fto', { titlePrefix, onQuickSimSolutions, onSimulateCase });
    void cubeManagerFto.mountAll(container, { getSimSpeed, getShowReflection });
  };

  container.querySelectorAll('[data-tut-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.tutTab === state.activeTab) return;
      cubeManagerFto.teardown();
      state.activeTab = btn.dataset.tutTab;
      onRerender?.();
    });
  });

  if (!walkthrough) {
    showSteps(bencisco ? BENCISCO_LESSONS : CUBOSS_LESSONS, bencisco ? 'Bencisco guide' : 'Cuboss guide');
    return;
  }

  const solve = () => void ensureFtoTutorialPlan(state).then(() => onRerender?.());
  const input = container.querySelector('#ftoScrambleInput');
  const useScramble = scramble => {
    state.scramble = String(scramble || '').trim();
    solve();
  };
  container.querySelector('#ftoSolveBtn')?.addEventListener('click', () => useScramble(input.value));
  input?.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    useScramble(input.value);
  });
  container.querySelector('#ftoNewScrambleBtn')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    useScramble(await generateWcaScrambleForPuzzle('fto'));
  });
  container.querySelectorAll('[data-fto-style]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (state.style === btn.dataset.ftoStyle) return;
      state.style = btn.dataset.ftoStyle;
      solve();
    });
  });

  if (state.planKey !== planKeyOf(state)) {
    solve();
    return;
  }
  showSteps(state.plan?.steps || [], 'Cuboss walkthrough');
}

export function syncFtoTutorialSpeed(speed) {
  cubeManagerFto.syncSpeed(speed);
}

export function teardownFtoTutorial3d() {
  cubeManagerFto.teardown();
}

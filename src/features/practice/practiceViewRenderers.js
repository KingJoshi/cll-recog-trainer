// Pure HTML renderers & keypad metadata for PracticeView (Inspection & Recognition Drills)

import { getActiveKeypadGroups } from './ftoKeypad.js';
import { ICON_POPUP_SIM } from '../../ui/transportIcons.js';

export function escapeHtmlAttr(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderInspectionScrambleBox(inspectionScramble) {
  if (!inspectionScramble) return '';
  return `
      <div class="inspection-scramble-box">
        <span class="inspection-scramble-lbl">Scramble:</span>
        <code class="inspection-scramble-code">${escapeHtmlAttr(inspectionScramble)}</code>
      </div>
    `;
}

export function renderInspectionSolutionsList(view, is3x3) {
  const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : 'White';
  const heading = is3x3
    ? 'Optimal Cross Solutions:'
    : (view.currentTrackId === 'face' ? 'Optimal 1st Face (Ortega / EG) Solutions:' : 'Optimal 1st Layer Solutions:');
  const solutions = Array.isArray(view.inspectionSolutions) ? view.inspectionSolutions : [];
  return `
      <div class="inspection-solutions-reveal">
        <h4 class="inspection-reveal-title">
          ${heading}
        </h4>
        <div class="inspection-solutions-list">
          ${solutions.length === 0
            ? `<p class="hint" style="margin: 6px 0 0;">No optimal solutions found within search depth for the selected target color(s).</p>`
            : solutions.map((sol, idx) => `
            <div class="inspection-sol-item">
              <div class="inspection-sol-head">
                <span class="face-badge face-badge-${sol.face || 'white'}">${cap(sol.face || 'white')}</span>
                <span class="sol-badge">#${idx + 1} (${sol.moveCount} moves)</span>
                <span class="sol-insp">Inspection: <strong>${sol.insp || 'none'}</strong></span>
                ${sol.bottomPerm ? `<span class="sol-chip chip-perm">D: ${sol.bottomPerm}</span>` : ''}
                ${sol.crossPlus1?.hasPair ? `<span class="sol-chip chip-cross1">${sol.crossPlus1.description}</span>` : ''}
                ${sol.eoSummary ? `<span class="sol-chip chip-eo">${sol.eoSummary.note}</span>` : ''}
                ${view.onQuickSimSolutions ? `<button type="button" class="btn btn-xs inspection-sol-sim-btn" data-idx="${idx}" data-tooltip="Simulate this solution in an interactive 3D popup" aria-label="Simulate solution ${idx + 1} in 3D popup">${ICON_POPUP_SIM}<span>Sim</span></button>` : ''}
              </div>
              <div class="inspection-sol-moves">${sol.moves || '(already solved)'}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
}

function renderInspectionDrillCard(view, { timed }) {
  const is3x3 = view.currentPuzzle === "333" || view.currentPuzzle === "333oh";
  const clockClass = view.inspectionSeconds <= 3 ? 'danger' : view.inspectionSeconds <= 7 ? 'warning' : '';
  const statusLabel = timed
    ? (view.inspectionRunning ? 'WCA Inspection in progress' : 'Ready for next inspection')
    : (view.inspectionRunning ? 'Inspection time remaining' : 'Ready');
  const startLabel = view.inspectionRunning ? 'Inspecting...' : (timed ? 'Start 15s Timer' : 'Start 15s Inspection');
  const scrambleBtnLabel = timed ? 'Next Scramble' : 'New Scramble';
  const revealBtnLabel = view.solutionRevealed
    ? 'Hide Solutions'
    : (timed ? 'Done & Reveal Solutions' : 'Reveal Optimal Solutions');

  return `
      <div class="inspection-drill-card">
        <div class="inspection-timer-box">
          <div class="inspection-clock ${clockClass}">
            ${view.inspectionSeconds}s
          </div>
          <span class="inspection-clock-label">${statusLabel}</span>
        </div>

        ${renderInspectionScrambleBox(view.inspectionScramble)}

        <div class="inspection-actions-row">
          <button type="button" id="startInspectionBtn" class="btn btn-primary" ${view.inspectionRunning ? 'disabled' : ''}>
            ${startLabel}
          </button>
          <button type="button" id="newDrillScrambleBtn" class="btn btn-small">${scrambleBtnLabel}</button>
          <button type="button" id="revealSolutionsBtn" class="btn btn-small ${view.solutionRevealed ? 'active' : ''}" aria-pressed="${Boolean(view.solutionRevealed)}">
            ${revealBtnLabel}
          </button>
        </div>

        ${view.solutionRevealed ? renderInspectionSolutionsList(view, is3x3) : ''}
      </div>
    `;
}

export function renderInspectionDrill(view) {
  return renderInspectionDrillCard(view, { timed: false });
}

export function renderTimedInspectionDrill(view) {
  return renderInspectionDrillCard(view, { timed: true });
}

function renderTwoSidedBanner(trackId) {
  return `
          <div class="twosided-banner">
            <span class="twosided-banner-icon">👀</span>
            <span><strong>2-Sided Recognition Drill Active:</strong> Identify the ${String(trackId || '').toUpperCase()} case looking only at the <strong>Front and Right</strong> faces without rotating the cube!</span>
          </div>
        `;
}

export function getCllKeypadMeta(track) {
  const cases = track?.cases || [];
  const groupCasesMap = new Map();
  const allNums = new Set();
  for (const c of cases) {
    const m = String(c.id || "").match(/^(?:EG[12]-)?([A-Z]+)(\d+)$/i);
    const grp = m ? m[1].toUpperCase() : String(c.group || c.id || "").charAt(0).toUpperCase();
    const num = m ? m[2] : "";
    if (!grp) continue;
    if (!groupCasesMap.has(grp)) groupCasesMap.set(grp, new Set());
    if (num) {
      groupCasesMap.get(grp).add(num);
      allNums.add(num);
    }
  }
  const preferredOrder = ["H", "P", "U", "T", "L", "S", "A"];
  const groups = [
    ...preferredOrder.filter(g => groupCasesMap.has(g)),
    ...[...groupCasesMap.keys()].filter(g => !preferredOrder.includes(g))
  ];
  const numbers = [...allNums].sort((a, b) => Number(a) - Number(b));
  return { groups, numbers, groupCasesMap };
}

export function renderKeypadForTrack(track, { currentPuzzle, guessGroup, guessCase, getSelectedCases } = {}) {
  if (!track) return '';

  if (currentPuzzle === "fto") {
    const groups = getActiveKeypadGroups(track, getSelectedCases?.());
    return `
        <p class="guess-label">Which ${escapeHtmlAttr(track.shortName)} case is it?</p>
        <div class="fto-keypad">
          ${groups.map(({ group, cases }) => `
            <div class="fto-keypad-group" role="group" aria-label="${escapeHtmlAttr(group)}">
              <span class="ortega-group-label">${escapeHtmlAttr(group)}</span>
              <div class="fto-keypad-keys">
                ${cases.map(({ id, label }) => `<button type="button" class="btn-recog-key ${guessCase === id ? 'active' : ''}" data-case="${id}" aria-pressed="${guessCase === id}">${escapeHtmlAttr(label)}</button>`).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      `;
  }

  if (track.id === "parity") {
    const parityCases = track.cases || [];
    return `
        <p class="guess-label">Which ${currentPuzzle === "444" ? "4x4" : "5x5"} Parity is it?</p>
        <div class="ortega-pill-row" style="flex-wrap: wrap; gap: 8px;">
          ${parityCases.map(c => `
            <button type="button" class="btn-recog-key ${guessCase === c.id ? 'active' : ''}" data-case="${c.id}" aria-pressed="${guessCase === c.id}">${c.shortName || c.name}</button>
          `).join('')}
        </div>
      `;
  }

  if (track.id === "pll") {
    const pllCases = track.cases || [];
    return `
        <p class="guess-label">Which PLL is it?</p>
        <div class="pll-keypad-grid">
          ${pllCases.map(c => `
            <button type="button" class="btn-recog-key pll-key ${guessCase === c.id ? 'active' : ''}" data-case="${c.id}" aria-pressed="${guessCase === c.id}">${c.id}</button>
          `).join('')}
        </div>
      `;
  }

  if (track.id === "ortega" || track.id === "lbl") {
    const groups = track.groups || [];
    const cases = track.cases || [];
    const title = track.id === "lbl" ? "Select the LBL case:" : "Select the Ortega case:";
    return `
        <p class="guess-label">${title}</p>
        <div class="ortega-keypad-sections">
          ${groups.map((g, idx) => {
            const sectionLabel = g.split(" ")[0] || g;
            const groupCases = cases.filter(c => c.group === g);
            return `
              <div class="ortega-keypad-group" ${idx > 0 ? 'style="margin-top: 8px;"' : ''}>
                <span class="ortega-group-label">${sectionLabel}:</span>
                <div class="ortega-pill-row">
                  ${groupCases.map(c => {
                    const label = (c.shortName || String(c.name || c.id).replace(/^(Ortega|LBL) (OLL|PBL|PLL):\s*/i, "").replace(/\s*\([^)]*\)$/, "") || c.id).replace(/^(OLL|PLL):\s*/i, "");
                    return `<button type="button" class="btn-recog-key ${guessCase === c.id ? 'active' : ''}" data-case="${c.id}" aria-pressed="${guessCase === c.id}">${label}</button>`;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
  }

  if (track.id === "oll" || track.id === "f2l") {
    const cases = [...(track.cases || [])].sort((a, b) => (a.number || 0) - (b.number || 0));
    return `
        <p class="guess-label">Which ${track.id.toUpperCase()} case is it?<span class="keypad-range"> · 1–${cases.length}</span></p>
        <div class="pll-keypad-grid numbered-cases">
          ${cases.map(c => {
            const label = c.drillLabel || String(c.number || c.id.split("-").pop()).padStart(2, "0");
            return `<button type="button" class="btn-recog-key pll-key ${c.drillLabel ? 'named-case' : ''} ${guessCase === c.id ? 'active' : ''}" data-case="${c.id}" aria-pressed="${guessCase === c.id}">${escapeHtmlAttr(label)}</button>`;
          }).join('')}
        </div>
      `;
  }

  // Default CLL: Group buttons + dynamic valid case number buttons
  const { groups, numbers, groupCasesMap } = getCllKeypadMeta(track);
  const validForSelectedGroup = guessGroup ? groupCasesMap.get(guessGroup) : null;
  return `
      <p class="guess-label">Which case is it?</p>
      <div class="seg seg-group" role="group" aria-label="Guess the group">
        ${groups.map(g => `
          <button type="button" class="group-btn ${guessGroup === g ? 'active' : ''}" data-group="${g}" aria-pressed="${guessGroup === g}">${g}</button>
        `).join('')}
      </div>
      <div class="seg seg-case" role="group" aria-label="Guess the case number">
        ${numbers.map(n => {
          const disabled = validForSelectedGroup ? !validForSelectedGroup.has(n) : false;
          return `<button type="button" class="case-btn ${guessCase === String(n) ? 'active' : ''}" data-case="${n}" aria-pressed="${guessCase === String(n)}" ${disabled ? 'disabled aria-disabled="true"' : ''}>${n}</button>`;
        }).join('')}
      </div>
    `;
}

export function renderCasualRecognitionDrill(view, track) {
  const is3x3Recog = (view.currentPuzzle === "333" || view.currentPuzzle === "333oh") && ["pll", "oll"].includes(view.currentTrackId);
  const supportsAufQuiz = Boolean(view.isAufQuizSupported?.());
  const aufActive = Boolean(view.isAufQuizActive?.());
  const latencies = Array.isArray(view.sessionLatencies) ? view.sessionLatencies : [];
  const avgLatencyMs = latencies.length
    ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
    : null;
  const formatAuf = (auf) => (typeof view.formatAufLabel === 'function' ? view.formatAufLabel(auf) : (auf || 'No AUF'));

  const result = view.lastResult;
  const grouped = view.isGroupNumberTrack();
  const { ready } = view.getCasualAnswer();
  const formatDuration = ms => ms == null ? "—"
    : `<span title="${ms} ms">${(ms / 1000).toFixed(2)} s</span>`;

  let feedback = "";
  if (result) {
    const numbered = track.id === "oll" || track.id === "f2l";
    const shortCode = id => id.replace(/^(EG[12]|oll|f2l)-/, "");
    const answer = grouped || numbered ? shortCode(result.caseId) : result.name;
    if (result.isCorrect) {
      feedback = `Correct · ${escapeHtmlAttr(answer)}`;
    } else if (result.caseMatch) {
      feedback = `Correct case · Expected ${escapeHtmlAttr(formatAuf(result.expectedAuf))}`;
    } else if (grouped || numbered) {
      feedback = `You chose ${escapeHtmlAttr(shortCode(result.guess))} · Answer ${escapeHtmlAttr(answer)}`;
    } else {
      feedback = `Answer · ${escapeHtmlAttr(answer)}`;
    }
  } else if (view.selectWarning) {
    feedback = escapeHtmlAttr(view.selectWarningMsg);
  }

  return `
      <div class="recognition-drill-card casual-recognition">
        <div class="recognition-status-bar" role="group" aria-label="Current drill">
          <div class="recognition-score-item">
            <span class="score-label">Correct</span>
            <span class="score-value" id="practiceScoreVal">${view.score} / ${view.attempts}</span>
          </div>
          <div class="recognition-score-item">
            <span class="score-label">Streak</span>
            <span class="score-value" id="practiceStreakVal">${view.streak}</span>
          </div>
          <div class="recognition-score-item">
            <span class="score-label">Last</span>
            <span class="score-value" id="practiceLatencyVal">${formatDuration(view.lastLatencyMs)}</span>
          </div>
          <div class="recognition-score-item">
            <span class="score-label">Average</span>
            <span class="score-value">${formatDuration(avgLatencyMs)}</span>
          </div>
          ${(is3x3Recog || supportsAufQuiz) ? `
            <div class="recognition-mode-toggle-wrap">
              ${supportsAufQuiz ? `
                <button type="button" class="btn btn-xs btn-auf-quiz-toggle ${view.aufQuizMode ? 'active' : ''}" id="toggleAufQuizModeBtn" aria-pressed="${view.aufQuizMode}" data-tooltip="Also predict the final post-alg U-layer AUF (No AUF, U, U', U2) for your preferred algorithm">
                  AUF quiz
                </button>
              ` : ''}
              ${is3x3Recog ? `
                <button type="button" class="btn btn-xs btn-twosided-toggle ${view.twoSidedMode ? 'active' : ''}" id="toggleTwoSidedModeBtn" aria-pressed="${view.twoSidedMode}" data-tooltip="Lock the 3D cube camera to Front + Right faces to train fast 2-sided recognition without cube rotations">
                  2-sided
                </button>
              ` : ''}
            </div>
          ` : ''}
        </div>

        ${is3x3Recog && view.twoSidedMode ? renderTwoSidedBanner(view.currentTrackId) : ''}

        <div id="recognitionFeedback" role="status" class="recognition-feedback ${result ? (result.isCorrect ? 'correct' : 'incorrect') : 'warning'}" ${feedback ? '' : 'hidden'}>
          ${feedback}
        </div>
        <fieldset class="recognition-keypad-box" id="recognitionKeypad" aria-label="Case selection" ${view.answered ? 'disabled' : ''}>
          ${renderKeypadForTrack(track, view)}
          ${aufActive ? `
            <div class="recognition-auf-picker" role="group" aria-label="Expected Post-Alg AUF">
              <span class="auf-picker-label">Post-Alg AUF:</span>
              <div class="auf-picker-buttons">
                ${[
                  { val: "", label: "No AUF" },
                  { val: "U", label: "U" },
                  { val: "U'", label: "U'" },
                  { val: "U2", label: "U2" }
                ].map(opt => `
                  <button type="button" class="btn-recog-auf ${view.guessAuf === opt.val ? 'active' : ''}" data-auf="${escapeHtmlAttr(opt.val)}" aria-pressed="${view.guessAuf === opt.val}">${opt.label}</button>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </fieldset>

        <div class="recognition-actions">
          ${view.answered ? `
            <button type="button" id="nextRecognitionScrambleBtn" class="btn btn-primary" aria-describedby="recognitionFeedback">Next case</button>
          ` : `
            <button type="button" id="verifyRecognitionBtn" class="btn btn-primary" ${ready ? '' : 'disabled'}>Verify</button>
            <button type="button" id="nextRecognitionScrambleBtn" class="btn btn-secondary">Skip</button>
          `}
        </div>
        ${result?.aufUsed ? `
          <div class="recog-auf-alg-hint">
            Post-Alg AUF <strong>${escapeHtmlAttr(formatAuf(result.expectedAuf))}</strong>
            ${result.algUsed ? ` · Reference <code>${escapeHtmlAttr(result.algUsed)}</code>` : ''}
            ${result.preAuf ? ` (pre-AUF <b>${escapeHtmlAttr(result.preAuf)}</b>)` : ''}
          </div>` : ''}
      </div>
    `;
}

export function renderSprintSetup(sprintMinutes) {
  return `
      <div class="timed-setup">
        <p class="timed-title">Timed Recognition Sprint</p>
        <p class="hint">Answers are checked instantly as you select them, and the next case appears right away.</p>
        <div class="minutes-row">
          <button type="button" id="sprintDecBtn" class="btn" aria-label="One minute less">&minus;</button>
          <label class="minutes-field">
            <input type="number" id="sprintMinInput" min="1" max="60" step="1" inputmode="numeric" value="${sprintMinutes}" aria-label="Minutes">
            <span>min</span>
          </label>
          <button type="button" id="sprintIncBtn" class="btn" aria-label="One minute more">+</button>
        </div>
        <button type="button" id="startSprintBtn" class="btn btn-primary btn-block">Start Sprint</button>
      </div>
    `;
}

export function renderActiveSprint(view, track) {
  const is3x3Recog = (view.currentPuzzle === "333" || view.currentPuzzle === "333oh") && ["pll", "oll"].includes(view.currentTrackId);
  const remaining = Math.max(0, view.sprintSession.endTime - Date.now());
  const pct = Math.max(0, Math.min(100, (remaining / view.sprintSession.durationMs) * 100));
  const formatTime = typeof view.formatTime === 'function'
    ? (ms) => view.formatTime(ms)
    : (ms) => {
        const s = Math.max(0, Math.ceil(ms / 1000));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };

  return `
      <div class="recognition-drill-card">
        <div class="timed-bar">
          <div class="timed-bar-row">
            <span id="sprintCountdown" class="countdown ${remaining <= 10000 ? 'urgent' : ''}" role="timer">${formatTime(remaining)}</span>
            <span id="sprintLiveTally" class="live-tally">
              ${view.sprintSession.attempts
                ? `${view.sprintSession.correct} / ${view.sprintSession.attempts} correct`
                : 'Select an answer to begin'}
            </span>
            ${is3x3Recog ? `
              <button type="button" class="btn btn-xs btn-twosided-toggle ${view.twoSidedMode ? 'active' : ''}" id="toggleTwoSidedModeBtn">
                👀 2-Sided: <strong>${view.twoSidedMode ? 'ON' : 'OFF'}</strong>
              </button>
            ` : ''}
            <button type="button" id="endSprintBtn" class="btn btn-small">End</button>
          </div>
          <div class="timed-progress">
            <div id="sprintProgress" class="timed-progress-fill" style="width: ${pct}%"></div>
          </div>
        </div>

        ${is3x3Recog && view.twoSidedMode ? renderTwoSidedBanner(view.currentTrackId) : ''}

        ${view.sprintSession.lastResult ? `
          <div class="recognition-feedback ${view.sprintSession.lastResult.isCorrect ? 'correct' : 'incorrect'}">
            ${view.sprintSession.lastResult.isCorrect
              ? `✓ <strong>Correct!</strong> ${view.sprintSession.lastResult.correctId}`
              : `✗ <strong>Wrong:</strong> It was <strong>${view.sprintSession.lastResult.correctId}</strong> (you said ${view.sprintSession.lastResult.guessedId})`}
          </div>
        ` : ''}

        <div class="recognition-keypad-box" id="recognitionKeypad">
          ${renderKeypadForTrack(track, view)}
        </div>
      </div>
    `;
}

export function renderSprintSummary(s, formatTime) {
  const accuracy = s.attempts ? Math.round((100 * s.correct) / s.attempts) : 0;
  const pace = s.attempts ? (s.elapsedMs / s.attempts / 1000).toFixed(1) + "s" : "–";
  const timedOut = s.elapsedMs >= s.durationMs;
  const fmt = typeof formatTime === 'function'
    ? formatTime
    : (ms) => {
        const sec = Math.max(0, Math.ceil(ms / 1000));
        return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      };

  const groupKeys = Object.keys(s.perGroup || {});
  const groupsHtml = groupKeys.length > 0 ? groupKeys.map(g =>
    `<span class="summary-group"><b>${g}</b> ${s.perGroup[g].correct}/${s.perGroup[g].attempts}</span>`
  ).join(' ') : '';

  return `
      <div class="timed-summary" role="status">
        <p class="summary-title">${timedOut ? "Time's up!" : "Sprint ended"} <span class="summary-time">${fmt(s.elapsedMs)}</span></p>
        <div class="summary-stats">
          <div class="stat"><b>${s.attempts}</b><span>answered</span></div>
          <div class="stat stat-correct"><b>${s.correct}</b><span>correct</span></div>
          <div class="stat stat-incorrect"><b>${s.wrong}</b><span>wrong</span></div>
          <div class="stat"><b>${accuracy}%</b><span>accuracy</span></div>
          <div class="stat"><b>${pace}</b><span>per case</span></div>
        </div>
        ${groupsHtml ? `<div class="summary-groups" style="margin-top: 12px; display: flex; flex-wrap: wrap; gap: 6px; justify-content: center;">${groupsHtml}</div>` : ''}
        <div style="margin-top: 14px; display: flex; gap: 8px;">
          <button type="button" id="sprintAgainBtn" class="btn btn-primary" style="flex: 1;">Start Another Sprint</button>
          <button type="button" id="sprintDoneBtn" class="btn" style="flex: 1;">Done</button>
        </div>
      </div>
    `;
}

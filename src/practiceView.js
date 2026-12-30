// Practice View: Multi-Mode Recognition & Inspection Planning Drills
// Supports both Casual Practice and Timed Sprints (consolidated)

import { getTrack, getPreferredAlg, getCustomAlgsForCase } from './data/algRegistry.js';
import { getEffectiveAlgsForCase } from './cube/algMirror.js';
import { computeExpectedPostAuf, isAufQuizTrackSupported } from './cube/customAlgVerifier.js';
import { findCrossSolutionsAsync, findLayerSolutionsAsync, findFaceSolutionsAsync } from './workers/solverWorkerClient.js';
import { BldMemoTrainer } from './features/practice/bldMemoTrainer.js';
import { renderBottomLayerPickerHtml, bindBottomLayerPickerEvents } from './ui/bottomLayerPicker.js';
import {
  escapeHtmlAttr,
  renderInspectionScrambleBox as renderInspectionScrambleBoxHtml,
  renderInspectionDrill as renderInspectionDrillHtml,
  renderTimedInspectionDrill as renderTimedInspectionDrillHtml,
  renderInspectionSolutionsList as renderInspectionSolutionsListHtml,
  renderCasualRecognitionDrill as renderCasualRecognitionDrillHtml,
  renderSprintSetup as renderSprintSetupHtml,
  renderActiveSprint as renderActiveSprintHtml,
  renderSprintSummary as renderSprintSummaryHtml,
  getCllKeypadMeta,
  renderKeypadForTrack as renderKeypadForTrackHtml
} from './features/practice/practiceViewRenderers.js';

export class PracticeView {
  constructor(options) {
    this.container = options.container;
    this.getSelectedCases = options.getSelectedCases || (() => null);
    this.onGenerateScramble = options.onGenerateScramble; // () => Promise<{ scramble, caseObj }>
    this.onApplyScrambleToDisplay = options.onApplyScrambleToDisplay; // (scramble) => void
    this.onRecordRecognition = options.onRecordRecognition; // (caseId, isCorrect) => void
    this.onFlashCube = options.onFlashCube; // (result) => void
    this.onTwoSidedModeChange = options.onTwoSidedModeChange || null; // (enabled) => void
    this.onQuickSimSolutions = options.onQuickSimSolutions || null; // (payload) => void
    this.getCrossTargetFaces = options.getCrossTargetFaces || (() => ['white']);
    this.getLayerTargetFaces = options.getLayerTargetFaces || (() => ['white']);
    this.onSetLayerTargetFaces = options.onSetLayerTargetFaces || null;
    this.getTrainingBottomFaces = options.getTrainingBottomFaces || (() => ['white']);
    this.onSetTrainingBottomFaces = options.onSetTrainingBottomFaces || null;
    this.getOhHand = options.getOhHand || (() => 'left');
    this.onSetOhHand = options.onSetOhHand || null;
    this.getOhTableAbuse = options.getOhTableAbuse || (() => true);
    this.onSetOhTableAbuse = options.onSetOhTableAbuse || null;
    this.getOhSettingsEnabled = options.getOhSettingsEnabled || (() => true);

    this.currentPuzzle = "222";
    this.currentTrackId = "cll";
    this.practiceMode = "casual"; // "casual" | "timed"
    this.twoSidedMode = false;
    this._gen = 0;
    this._submittingSprint = false;

    // Inspection drill state (for 1st Layer / White Cross)
    this.inspectionRunning = false;
    this.inspectionSeconds = 15;
    this.inspectionTimerId = null;
    this.inspectionScramble = "";
    this.inspectionSolutions = [];
    this.solutionRevealed = false;

    // Casual Recognition quiz state
    this.currentCase = null;
    this.currentScramble = "";
    this.guessGroup = null;
    this.guessCase = null;
    this.attempts = 0;
    this.score = 0;
    this.streak = 0;
    this.answered = false;
    this.lastResult = null;
    this.selectWarning = false;
    this.selectWarningMsg = "";
    this.caseShownAt = null;
    this.lastLatencyMs = null;
    this.sessionLatencies = [];
    this.aufQuizMode = false;
    this.guessAuf = null;
    this.expectedAufInfo = null;
    this._aufComputeToken = 0;

    // Timed sprint state
    this.sprintMinutes = 3;
    this.sprintRunning = false;
    this.sprintSession = null;
    this.sprintSummary = null;
    this.sprintTimerId = null;

    // 3BLD memo trainer delegate
    this.bldMemoTrainer = null;
  }

  isBldMemoTrack() {
    return this.currentPuzzle === "333bf" && this.currentTrackId === "bld-memo";
  }

  /**
   * Stop active drill/sprint timers, invalidate async scramble fetches, and release 2-sided lock.
   */
  deactivate() {
    this._gen++;
    this._submittingSprint = false;
    this.stopInspectionTimer();
    if (this.sprintTimerId) {
      clearInterval(this.sprintTimerId);
      this.sprintTimerId = null;
    }
    this.sprintRunning = false;
    this.bldMemoTrainer?.deactivate?.();
    this.onTwoSidedModeChange?.(false);
  }

  isInspectionTrack() {
    return (this.currentPuzzle === "222" && ["face", "layer"].includes(this.currentTrackId)) ||
      ((this.currentPuzzle === "333" || this.currentPuzzle === "333oh") && this.currentTrackId === "cross");
  }

  isGroupNumberTrack(trackId = this.currentTrackId) {
    return ["cll", "eg1", "eg2"].includes(trackId);
  }

  getCaseIdPrefix(trackId = this.currentTrackId) {
    if (trackId === "eg1") return "EG1-";
    if (trackId === "eg2") return "EG2-";
    return "";
  }

  nowMs() {
    return (typeof performance !== "undefined" && typeof performance.now === "function")
      ? performance.now()
      : Date.now();
  }

  isTwoSidedActive() {
    const is3x3Recog = (this.currentPuzzle === "333" || this.currentPuzzle === "333oh") && ["pll", "oll"].includes(this.currentTrackId);
    return Boolean(!this.isInspectionTrack() && is3x3Recog && this.twoSidedMode);
  }

  isAufQuizSupported() {
    return isAufQuizTrackSupported(this.currentPuzzle, this.currentTrackId);
  }

  isAufQuizActive() {
    return Boolean(
      this.aufQuizMode &&
      !this.isInspectionTrack() &&
      this.practiceMode === "casual" &&
      this.isAufQuizSupported()
    );
  }

  getPreferredAlgTextForCase(c) {
    if (!c) return "";
    const track = getTrack(this.currentPuzzle, this.currentTrackId);
    const effective = getEffectiveAlgsForCase(this.currentPuzzle, this.currentTrackId, c, {
      ohHand: this.getOhHand(),
      ohTableAbuse: this.getOhTableAbuse(),
      trackCases: track?.cases || []
    });
    const custom = getCustomAlgsForCase(this.currentPuzzle, c.id);
    const algs = [...effective, ...custom];
    const defaultAlg = algs.find(a => a.isDefault) || algs[0];
    const subScope = this.currentPuzzle === "333oh"
      ? (this.getOhTableAbuse() ? this.getOhHand() : `${this.getOhHand()}:no-table`)
      : null;
    const prefId = getPreferredAlg(c.id, defaultAlg?.id, this.currentPuzzle, subScope);
    const preferred = algs.find(a => a.id === prefId) || defaultAlg;
    return preferred?.alg || "";
  }

  async refreshExpectedAuf() {
    const tok = ++this._aufComputeToken;
    if (!this.aufQuizMode || this.isInspectionTrack() || !this.currentCase || !this.currentScramble || !this.isAufQuizSupported()) {
      this.expectedAufInfo = null;
      return null;
    }
    const algText = this.getPreferredAlgTextForCase(this.currentCase);
    const info = await computeExpectedPostAuf(
      this.currentPuzzle,
      this.currentTrackId,
      this.currentScramble,
      algText
    );
    if (tok !== this._aufComputeToken) return null;
    this.expectedAufInfo = info;
    return info;
  }

  formatAufLabel(auf) {
    return auf ? auf : "No AUF";
  }

  async setTrack(puzzleId, trackId) {
    const gen = ++this._gen;
    const prevKey = `${this.currentPuzzle}:${this.currentTrackId}`;
    const nextKey = `${puzzleId}:${trackId}`;
    this.currentPuzzle = puzzleId;
    this.currentTrackId = trackId;
    this._submittingSprint = false;
    this.stopInspectionTimer();
    if (this.sprintRunning) {
      this.finishSprint();
    }
    this.bldMemoTrainer?.deactivate?.();
    this.onTwoSidedModeChange?.(this.isTwoSidedActive());

    if (this.isBldMemoTrack()) {
      if (!this.bldMemoTrainer) {
        this.bldMemoTrainer = new BldMemoTrainer({
          container: this.container,
          onApplyScrambleToDisplay: this.onApplyScrambleToDisplay,
          onFlashCube: this.onFlashCube,
          onQuickSimSolutions: this.onQuickSimSolutions
        });
      }
      await this.bldMemoTrainer.init();
      return;
    }
    this.solutionRevealed = false;
    this.answered = false;
    this.guessGroup = null;
    this.guessCase = null;
    this.guessAuf = null;
    this.expectedAufInfo = null;
    this.currentScramble = "";
    this.caseShownAt = null;
    this.lastResult = null;
    this.selectWarning = false;
    this.selectWarningMsg = "";
    if (prevKey !== nextKey) {
      this.attempts = 0;
      this.score = 0;
      this.streak = 0;
      this.sessionLatencies = [];
      this.lastLatencyMs = null;
    }
    this.onTwoSidedModeChange?.(this.isTwoSidedActive());

    if (this.onGenerateScramble) {
      const res = await this.onGenerateScramble(this.currentTrackId);
      if (gen !== this._gen) return;
      if (typeof res === 'object' && res?.caseObj) {
        this.currentCase = res.caseObj;
        this.currentScramble = res.fullScramble || res.scramble || "";
        if (this.aufQuizMode && this.isAufQuizSupported()) {
          await this.refreshExpectedAuf();
          if (gen !== this._gen) return;
        }
        this.caseShownAt = this.nowMs();
      } else {
        this.currentCase = null;
        this.inspectionScramble = typeof res === 'string' ? res : (res?.scramble || '');
      }
    }
    this.render();
  }

  setPracticeMode(mode) {
    if (this.practiceMode === mode) return;
    this.practiceMode = mode;
    this._submittingSprint = false;
    this.stopInspectionTimer();
    if (this.sprintRunning) {
      this.finishSprint();
    }
    this.answered = false;
    this.guessGroup = null;
    this.guessCase = null;
    this.guessAuf = null;
    this.lastResult = null;
    this.selectWarning = false;
    this.selectWarningMsg = "";
    this.caseShownAt = (mode === "casual" && this.currentCase && !this.isInspectionTrack())
      ? this.nowMs()
      : null;
    this.onTwoSidedModeChange?.(this.isTwoSidedActive());
    this.render();
  }

  render() {
    if (!this.container) return;
    if (this.isBldMemoTrack()) {
      if (!this.bldMemoTrainer) {
        this.bldMemoTrainer = new BldMemoTrainer({
          container: this.container,
          onApplyScrambleToDisplay: this.onApplyScrambleToDisplay,
          onFlashCube: this.onFlashCube,
          onQuickSimSolutions: this.onQuickSimSolutions
        });
      }
      this.bldMemoTrainer.render();
      return;
    }
    const isInspectionDrill = this.isInspectionTrack();
    const isOh = this.currentPuzzle === "333oh";
    const showOhControls = isOh && Boolean(this.getOhSettingsEnabled?.());
    const trainingFaces = this.getTrainingBottomFaces();
    const bottomLabel = trainingFaces.length === 1
      ? trainingFaces[0][0].toUpperCase() + trainingFaces[0].slice(1) + " bottom"
      : trainingFaces.length === 6 ? "All bottom colors" : trainingFaces.length + " bottom colors";
    const trackLabel = getTrack(this.currentPuzzle, this.currentTrackId)?.shortName || "Case";
    const show222InspectionBottomPicker = isInspectionDrill && this.currentPuzzle === "222";
    const ohHand = this.getOhHand();
    const ohTableAbuse = this.getOhTableAbuse();

    // Keep a long OLL or F2L list in place while picking and checking an answer.
    const keypadScroll = this.guessCase ? this.container.querySelector('.numbered-cases, .fto-keypad')?.scrollTop : 0;
    const isFto = this.currentPuzzle === "fto";
    this.container.innerHTML = `
      <div class="practice-header">
        ${isInspectionDrill ? "" : `
          <button type="button" id="trainingOptions" aria-expanded="${Boolean(this.optionsOpen)}" aria-controls="practiceOptions">
            <span>${this.practiceMode === "timed" ? "Sprint" : "Casual"}${isFto ? "" : ` · ${escapeHtmlAttr(bottomLabel)}`}${this.isAufQuizActive() ? " · AUF" : ""}</span>
            <span>Options <i class="chevron" aria-hidden="true"></i></span>
          </button>`}
        <div class="practice-title-group">
          <h2 class="practice-title">${isInspectionDrill ? 'Inspection Planning Drill' : escapeHtmlAttr(trackLabel) + ' recognition'}</h2>
          <span class="practice-subtext">
            ${isInspectionDrill
              ? `Plan your ${this.currentTrackId === "face" ? "1st Face (Ortega/EG)" : this.currentTrackId === "layer" ? "1st Layer" : "White Cross"} under 15s WCA inspection, then verify with the optimal solver`
              : `Identify the case from the 3D ${isFto ? 'puzzle' : 'cube'} and test your recognition speed`}
          </span>
        </div>

        <div class="practice-header-controls" id="practiceOptions">
          ${!isInspectionDrill && !isFto
            ? renderBottomLayerPickerHtml(trainingFaces, { label: "Bottom:" })
            : (show222InspectionBottomPicker
                ? renderBottomLayerPickerHtml(this.getLayerTargetFaces(), { label: "Bottom:" })
                : '')}
          ${showOhControls ? `
            <div class="oh-hand-switcher oh-hand-switcher-compact" role="group" aria-label="One-Handed Solving Hand">
              <button type="button" class="oh-hand-btn ${ohHand === 'left' ? 'active' : ''}" data-oh-hand="left" aria-pressed="${ohHand === 'left'}" data-tooltip="Left-Handed OH (standard <R, U>)">🤚 Left OH<sup class="beta-sup" aria-label="Experimental">β</sup></button>
              <button type="button" class="oh-hand-btn ${ohHand === 'right' ? 'active' : ''}" data-oh-hand="right" aria-pressed="${ohHand === 'right'}" data-tooltip="Right-Handed OH (mirror <L, U> / z')">✋ Right OH<sup class="beta-sup" aria-label="Experimental">β</sup></button>
            </div>
            <div class="oh-hand-switcher oh-hand-switcher-compact" role="group" aria-label="One-Handed Table Abuse Style">
              <button type="button" class="oh-table-btn ${ohTableAbuse ? 'active' : ''}" data-oh-table="table" aria-pressed="${ohTableAbuse}" data-tooltip="Allow table-assisted M/S/E slice moves">Table Abuse<sup class="beta-sup" aria-label="Experimental">β</sup></button>
              <button type="button" class="oh-table-btn ${!ohTableAbuse ? 'active' : ''}" data-oh-table="no-table" aria-pressed="${!ohTableAbuse}" data-tooltip="In-air OH: L, R, U with occasional F/D, no M moves, B via x' + U">No Table<sup class="beta-sup" aria-label="Experimental">β</sup></button>
            </div>
          ` : ''}
          <div class="practice-subnav" role="group" aria-label="Practice Mode">
            <button type="button" class="practice-subnav-btn ${this.practiceMode === 'casual' ? 'active' : ''}" data-mode="casual" aria-pressed="${this.practiceMode === 'casual'}" data-tooltip="Untimed practice: pick the case or inspect at your own pace">Casual Practice</button>
            <button type="button" class="practice-subnav-btn ${this.practiceMode === 'timed' ? 'active' : ''}" data-mode="timed" aria-pressed="${this.practiceMode === 'timed'}" data-tooltip="Timed sprint: recognize as many cases accurately as possible before time runs out">Timed Sprint</button>
          </div>
        </div>
      </div>

      <div class="practice-body">
        ${isInspectionDrill
          ? (this.practiceMode === 'timed' ? this.renderTimedInspectionDrill() : this.renderInspectionDrill())
          : (this.practiceMode === 'timed' ? this.renderTimedRecognitionDrill() : this.renderCasualRecognitionDrill())}
      </div>
    `;

    const toggle = this.container.querySelector("#trainingOptions");
    if (toggle) {
      const options = this.container.querySelector(".recognition-mode-toggle-wrap");
      if (options) this.container.querySelector(".practice-header-controls").append(options);
      toggle.onclick = () => {
        this.optionsOpen = !this.optionsOpen;
        toggle.setAttribute("aria-expanded", String(this.optionsOpen));
      };
    }
    if (keypadScroll) {
      const keypad = this.container.querySelector('.numbered-cases, .fto-keypad');
      if (keypad) keypad.scrollTop = keypadScroll;
    }
    this.bindEvents(isInspectionDrill);
  }

  renderInspectionScrambleBox() {
    return renderInspectionScrambleBoxHtml(this.inspectionScramble);
  }

  // ---------------------------------------------------------------------------
  // Casual & Timed Inspection Drills (White Cross / 1st Layer)
  // ---------------------------------------------------------------------------
  renderInspectionDrill() {
    return renderInspectionDrillHtml(this);
  }

  renderTimedInspectionDrill() {
    return renderTimedInspectionDrillHtml(this);
  }

  renderInspectionSolutionsList(is3x3) {
    return renderInspectionSolutionsListHtml(this, is3x3);
  }

  // ---------------------------------------------------------------------------
  // Casual & Timed Recognition Drills
  // ---------------------------------------------------------------------------
  renderCasualRecognitionDrill() {
    const track = getTrack(this.currentPuzzle, this.currentTrackId);
    if (this.currentCase && !this.answered && this.caseShownAt == null) {
      this.caseShownAt = this.nowMs();
    }
    return renderCasualRecognitionDrillHtml(this, track);
  }

  renderTimedRecognitionDrill() {
    if (!this.sprintRunning && !this.sprintSummary) {
      return this.renderSprintSetup();
    }
    if (this.sprintRunning) {
      return this.renderActiveSprint();
    }
    return this.renderSprintSummary();
  }

  renderSprintSetup() {
    return renderSprintSetupHtml(this.sprintMinutes);
  }

  renderActiveSprint() {
    return renderActiveSprintHtml(this, getTrack(this.currentPuzzle, this.currentTrackId));
  }

  renderSprintSummary() {
    return renderSprintSummaryHtml(this.sprintSummary, (ms) => this.formatTime(ms));
  }

  getCllKeypadMeta(track) {
    return getCllKeypadMeta(track);
  }

  renderKeypadForTrack(track) {
    return renderKeypadForTrackHtml(track, this);
  }

  // ---------------------------------------------------------------------------
  // Event Binding
  // ---------------------------------------------------------------------------
  bindEvents(isInspectionDrill) {
    this.container.querySelectorAll('.practice-subnav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.setPracticeMode(btn.dataset.mode);
      });
    });

    this.container.querySelectorAll('.oh-hand-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.ohHand && this.onSetOhHand) {
          this.onSetOhHand(btn.dataset.ohHand);
        }
      });
    });

    this.container.querySelectorAll('.oh-table-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.ohTable && this.onSetOhTableAbuse) {
          this.onSetOhTableAbuse(btn.dataset.ohTable === 'table');
        }
      });
    });

    if (isInspectionDrill && this.currentPuzzle === "222") {
      bindBottomLayerPickerEvents(
        this.container,
        () => this.getLayerTargetFaces(),
        (nextFaces) => {
          this.onSetLayerTargetFaces?.(nextFaces);
          if (this.solutionRevealed) {
            void this.revealInspectionSolutions();
          } else {
            this.render();
          }
        }
      );
    } else {
      bindBottomLayerPickerEvents(
        this.container,
        () => this.getTrainingBottomFaces(),
        (nextFaces) => {
          this.onSetTrainingBottomFaces?.(nextFaces);
        }
      );
    }

    if (isInspectionDrill) {
      const startBtn = this.container.querySelector('#startInspectionBtn');
      if (startBtn) {
        startBtn.addEventListener('click', () => this.startInspectionTimer());
      }

      const revealBtn = this.container.querySelector('#revealSolutionsBtn');
      if (revealBtn) {
        revealBtn.addEventListener('click', () => {
          if (!this.solutionRevealed) {
            this.revealInspectionSolutions();
          } else {
            this.solutionRevealed = false;
            this.render();
          }
        });
      }

      const newBtn = this.container.querySelector('#newDrillScrambleBtn');
      if (newBtn) {
        newBtn.addEventListener('click', () => this.advanceInspectionScramble());
      }

      this.container.querySelectorAll('.inspection-sol-sim-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          const is3x3 = this.currentPuzzle === "333" || this.currentPuzzle === "333oh";
          const title = is3x3
            ? "3x3 White Cross Solution Simulator"
            : (this.currentTrackId === "face" ? "2x2 1st Face (Ortega / EG) Simulator" : "2x2 1st Layer Simulator");
          this.onQuickSimSolutions?.({
            puzzle: this.currentPuzzle,
            scramble: this.inspectionScramble,
            solutions: this.inspectionSolutions.map(s => ({
              ...s,
              inspection: s.insp || s.inspection || "none"
            })),
            activeIndex: Number.isNaN(idx) ? 0 : idx,
            title
          });
        });
      });
      return;
    }

    // Timed sprint event bindings
    if (this.practiceMode === "timed") {
      if (!this.sprintRunning && !this.sprintSummary) {
        const decBtn = this.container.querySelector('#sprintDecBtn');
        const incBtn = this.container.querySelector('#sprintIncBtn');
        const minInput = this.container.querySelector('#sprintMinInput');
        const startBtn = this.container.querySelector('#startSprintBtn');

        if (decBtn) decBtn.addEventListener('click', () => {
          this.sprintMinutes = Math.max(1, this.sprintMinutes - 1);
          if (minInput) minInput.value = this.sprintMinutes;
        });
        if (incBtn) incBtn.addEventListener('click', () => {
          this.sprintMinutes = Math.min(60, this.sprintMinutes + 1);
          if (minInput) minInput.value = this.sprintMinutes;
        });
        if (minInput) minInput.addEventListener('change', () => {
          const val = parseInt(minInput.value, 10);
          this.sprintMinutes = isNaN(val) ? 3 : Math.max(1, Math.min(60, val));
          minInput.value = this.sprintMinutes;
        });
        if (startBtn) startBtn.addEventListener('click', () => this.startSprint());
        return;
      }

      if (this.sprintRunning) {
        const endBtn = this.container.querySelector('#endSprintBtn');
        if (endBtn) endBtn.addEventListener('click', () => this.finishSprint());

        const twoSidedToggle = this.container.querySelector('#toggleTwoSidedModeBtn');
        if (twoSidedToggle) {
          twoSidedToggle.addEventListener('click', () => {
            this.twoSidedMode = !this.twoSidedMode;
            this.onTwoSidedModeChange?.(this.isTwoSidedActive());
            this.render();
          });
        }

        // Instant answer submission buttons
        this.container.querySelectorAll('.btn-recog-key').forEach(btn => {
          btn.addEventListener('click', () => {
            this.submitSprintAnswer(btn.dataset.case);
          });
        });

        this.container.querySelectorAll('.group-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            this.guessGroup = btn.dataset.group;
            const { groupCasesMap } = this.getCllKeypadMeta(getTrack(this.currentPuzzle, this.currentTrackId));
            const validCases = groupCasesMap.get(this.guessGroup);
            if (this.guessCase && validCases && !validCases.has(this.guessCase)) {
              this.guessCase = null;
            }
            if (this.guessCase) {
              this.submitSprintAnswer(`${this.getCaseIdPrefix()}${this.guessGroup}${this.guessCase}`);
            } else {
              this.render();
            }
          });
        });

        this.container.querySelectorAll('.case-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            this.guessCase = btn.dataset.case;
            if (this.guessGroup) {
              this.submitSprintAnswer(`${this.getCaseIdPrefix()}${this.guessGroup}${this.guessCase}`);
            } else {
              this.render();
            }
          });
        });
        return;
      }

      if (this.sprintSummary) {
        const againBtn = this.container.querySelector('#sprintAgainBtn');
        const doneBtn = this.container.querySelector('#sprintDoneBtn');
        if (againBtn) againBtn.addEventListener('click', () => this.startSprint());
        if (doneBtn) doneBtn.addEventListener('click', () => {
          this.sprintSummary = null;
          this.render();
        });
        return;
      }
    }

    // Casual recognition drill event bindings
    const aufToggle = this.container.querySelector('#toggleAufQuizModeBtn');
    if (aufToggle) {
      aufToggle.addEventListener('click', async () => {
        const gen = this._gen;
        this.aufQuizMode = !this.aufQuizMode;
        this.guessAuf = null;
        this.selectWarning = false;
        this.selectWarningMsg = "";
        await this.refreshExpectedAuf();
        if (gen !== this._gen) return;
        this.render();
      });
    }

    const twoSidedToggle = this.container.querySelector('#toggleTwoSidedModeBtn');
    if (twoSidedToggle) {
      twoSidedToggle.addEventListener('click', () => {
        this.twoSidedMode = !this.twoSidedMode;
        this.onTwoSidedModeChange?.(this.isTwoSidedActive());
        this.render();
      });
    }

    // Rerendering replaces the keypad. Keep keyboard focus on the selected key.
    this.container.querySelectorAll('#recognitionKeypad button').forEach((btn, index) => {
      btn.addEventListener('click', (event) => {
        if (this.answered) return;
        if (btn.dataset.group) {
          this.guessGroup = btn.dataset.group;
          const { groupCasesMap } = this.getCllKeypadMeta(getTrack(this.currentPuzzle, this.currentTrackId));
          const validCases = groupCasesMap.get(this.guessGroup);
          if (validCases && !validCases.has(this.guessCase)) this.guessCase = null;
        } else if (btn.dataset.auf !== undefined) {
          this.guessAuf = btn.dataset.auf;
        } else {
          this.guessCase = btn.dataset.case;
        }
        this.selectWarning = false;
        this.selectWarningMsg = "";
        this.render();
        if (event.detail === 0) {
          this.container.querySelectorAll('#recognitionKeypad button')[index]?.focus({ preventScroll: true });
        }
      });
    });

    const verifyBtn = this.container.querySelector('#verifyRecognitionBtn');
    if (verifyBtn) {
      verifyBtn.addEventListener('click', (event) => {
        this.verifyCasualGuess();
        if (event.detail === 0 && this.answered) {
          this.container.querySelector('#nextRecognitionScrambleBtn')?.focus({ preventScroll: true });
        }
      });
    }

    const nextBtn = this.container.querySelector('#nextRecognitionScrambleBtn');
    if (nextBtn) {
      nextBtn.addEventListener('click', async (event) => {
        nextBtn.disabled = true;
        await this.advanceCasualScramble();
        if (event.detail === 0) {
          this.container.querySelector('#recognitionKeypad button:enabled')?.focus({ preventScroll: true });
        }
      });
    }
  }

  onKeyDown(e) {
    if (this.isInspectionTrack() || this.practiceMode !== "casual") return false;

    if (e.key === "Enter") {
      e.preventDefault?.();
      if (e.repeat) return true;
      if (!this.answered) {
        this.verifyCasualGuess();
      } else {
        this.advanceCasualScramble();
      }
      return true;
    }

    if (e.code === "Space" && this.answered) {
      e.preventDefault?.();
      this.advanceCasualScramble();
      return true;
    }

    return false;
  }

  // ---------------------------------------------------------------------------
  // Sprint Management
  // ---------------------------------------------------------------------------
  startSprint() {
    this._submittingSprint = false;
    this.sprintRunning = true;
    this.sprintSummary = null;
    this.onTwoSidedModeChange?.(this.isTwoSidedActive());
    const durationMs = this.sprintMinutes * 60 * 1000;
    const now = Date.now();
    this.sprintSession = {
      durationMs,
      startedAt: now,
      endTime: now + durationMs,
      attempts: 0,
      correct: 0,
      wrong: 0,
      perGroup: {},
      lastResult: null
    };
    if (this.sprintTimerId) clearInterval(this.sprintTimerId);
    this.sprintTimerId = setInterval(() => this.tickSprint(), 200);
    this.advanceSprintScramble();
  }

  tickSprint() {
    if (!this.sprintRunning || !this.sprintSession) return;
    const remaining = Math.max(0, this.sprintSession.endTime - Date.now());
    const clock = this.container?.querySelector('#sprintCountdown');
    const prog = this.container?.querySelector('#sprintProgress');
    if (clock) {
      clock.textContent = this.formatTime(remaining);
      clock.classList.toggle('urgent', remaining <= 10000);
    }
    if (prog) {
      prog.style.width = `${(remaining / this.sprintSession.durationMs) * 100}%`;
    }
    if (remaining === 0) {
      this.finishSprint();
    }
  }

  async advanceSprintScramble() {
    const gen = ++this._gen;
    this.guessGroup = null;
    this.guessCase = null;
    if (this.onGenerateScramble) {
      const res = await this.onGenerateScramble(this.currentTrackId);
      if (gen !== this._gen) return;
      this.currentCase = typeof res === 'object' ? res?.caseObj : null;
    }
    this.render();
  }

  async submitSprintAnswer(guess) {
    if (this._submittingSprint || !this.sprintRunning || !this.sprintSession || !this.currentCase) return;
    this._submittingSprint = true;
    try {
      const isCorrect = this.checkAnswerMatch(guess);
      this.sprintSession.attempts++;
      if (isCorrect) {
        this.sprintSession.correct++;
      } else {
        this.sprintSession.wrong++;
      }

      const grp = this.currentCase.group || this.currentCase.id;
      if (grp) {
        const gTally = this.sprintSession.perGroup[grp] || (this.sprintSession.perGroup[grp] = { attempts: 0, correct: 0 });
        gTally.attempts++;
        if (isCorrect) gTally.correct++;
      }

      this.sprintSession.lastResult = {
        isCorrect,
        correctId: this.currentCase.name || this.currentCase.id,
        guessedId: (this.currentPuzzle === "fto" && getTrack("fto", this.currentTrackId)?.caseById?.get(guess)?.name) || guess
      };

      if (this.onRecordRecognition) {
        this.onRecordRecognition(this.currentCase.id, isCorrect);
      }
      if (this.onFlashCube) {
        this.onFlashCube(isCorrect ? "correct" : "incorrect");
      }

      await this.advanceSprintScramble();
    } finally {
      this._submittingSprint = false;
    }
  }

  finishSprint() {
    this._gen++;
    if (this.sprintTimerId) {
      clearInterval(this.sprintTimerId);
      this.sprintTimerId = null;
    }
    this.sprintRunning = false;
    this._submittingSprint = false;
    if (!this.sprintSession) return;

    const finished = this.sprintSession;
    this.sprintSession = null;
    this.sprintSummary = {
      ...finished,
      elapsedMs: Math.min(finished.durationMs, Date.now() - finished.startedAt)
    };
    this.render();
  }

  // ---------------------------------------------------------------------------
  // Casual Practice Management
  // ---------------------------------------------------------------------------
  getCasualAnswer() {
    const grouped = this.isGroupNumberTrack();
    const hasCaseSelection = Boolean(this.guessCase && (!grouped || this.guessGroup));
    const aufRequired = this.isAufQuizActive() && this.expectedAufInfo != null;
    const missingAuf = aufRequired && this.guessAuf === null;
    const guess = grouped && hasCaseSelection
      ? `${this.getCaseIdPrefix()}${this.guessGroup}${this.guessCase}` : this.guessCase;
    return { guess, hasCaseSelection, missingAuf, aufRequired, ready: Boolean(this.currentCase && hasCaseSelection && !missingAuf) };
  }

  verifyCasualGuess() {
    if (this.answered || !this.currentCase) return;
    const { guess, hasCaseSelection, missingAuf, aufRequired, ready } = this.getCasualAnswer();
    if (!ready) {
      this.selectWarning = true;
      if (!hasCaseSelection && missingAuf) {
        this.selectWarningMsg = "Select a case and post-alg AUF";
      } else if (missingAuf) {
        this.selectWarningMsg = "Select the expected post-alg AUF";
      } else {
        this.selectWarningMsg = "Select a case to verify";
      }
      this.render();
      return;
    }
    this.selectWarning = false;
    this.selectWarningMsg = "";

    const latencyMs = this.caseShownAt != null
      ? Math.max(0, Math.round(this.nowMs() - this.caseShownAt))
      : null;
    if (latencyMs != null && Number.isFinite(latencyMs)) {
      this.lastLatencyMs = latencyMs;
      this.sessionLatencies.push(latencyMs);
    }

    this.answered = true;
    this.attempts++;
    const caseMatch = this.checkAnswerMatch(guess);
    const expectedAuf = aufRequired ? this.expectedAufInfo.postAuf : null;
    const aufMatch = !aufRequired || this.guessAuf === expectedAuf;
    const isCorrect = caseMatch && aufMatch;

    if (isCorrect) {
      this.score++;
      this.streak++;
    } else {
      this.streak = 0;
    }

    this.lastResult = {
      isCorrect,
      caseMatch,
      aufMatch,
      caseId: this.currentCase.id,
      guess,
      name: this.currentCase?.name || this.currentCase?.id || guess,
      latencyMs,
      aufUsed: aufRequired,
      expectedAuf,
      guessedAuf: this.guessAuf,
      algUsed: this.expectedAufInfo?.alg || "",
      preAuf: this.expectedAufInfo?.preAuf || ""
    };

    if (this.onRecordRecognition && this.currentCase) {
      this.onRecordRecognition(this.currentCase.id, isCorrect);
    }
    if (this.onFlashCube) {
      this.onFlashCube(isCorrect ? "correct" : "incorrect");
    }

    this.render();
  }

  refreshBottomOrientation() {
    if (this.isInspectionTrack()) {
      this.render();
      return;
    }
    if (this.practiceMode === "timed") {
      if (this.sprintRunning) {
        void this.advanceSprintScramble();
      } else {
        this.render();
      }
      return;
    }
    void this.advanceCasualScramble();
  }

  async advanceCasualScramble() {
    const gen = ++this._gen;
    this.currentCase = null;
    this.answered = false;
    this.guessGroup = null;
    this.guessCase = null;
    this.guessAuf = null;
    this.expectedAufInfo = null;
    this.currentScramble = "";
    this.lastResult = null;
    this.selectWarning = false;
    this.selectWarningMsg = "";
    this.caseShownAt = null;
    if (this.onGenerateScramble) {
      const res = await this.onGenerateScramble(this.currentTrackId);
      if (gen !== this._gen) return;
      this.currentCase = typeof res === 'object' ? res?.caseObj : null;
      this.currentScramble = typeof res === 'object' ? (res?.fullScramble || res?.scramble || "") : "";
      if (this.aufQuizMode && this.isAufQuizSupported() && this.currentCase) {
        await this.refreshExpectedAuf();
        if (gen !== this._gen) return;
      }
      if (this.currentCase) {
        this.caseShownAt = this.nowMs();
      }
    }
    this.render();
  }

  checkAnswerMatch(guess) {
    if (!this.currentCase || !guess) return false;
    const c = this.currentCase;
    if (guess === c.id || guess === c.name) return true;
    if (c.group && c.id && guess === `${c.group}${c.id.replace(c.group, '')}`) return true;
    if (c.name && guess.toLowerCase() === c.name.toLowerCase()) return true;
    const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const ng = norm(guess);
    const nid = norm(c.id);
    if (ng && nid && (ng === nid || nid === `ortega-oll-${ng}` || nid === `ortega-pbl-${ng}`)) return true;
    return false;
  }

  formatTime(ms) {
    const totalSeconds = Math.ceil(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  // ---------------------------------------------------------------------------
  // Inspection Management
  // ---------------------------------------------------------------------------
  startInspectionTimer() {
    this.inspectionRunning = true;
    this.inspectionSeconds = 15;
    this.render();

    const startAt = Date.now();
    if (this.inspectionTimerId) clearInterval(this.inspectionTimerId);
    this.inspectionTimerId = setInterval(() => {
      const remaining = Math.max(0, 15 - Math.floor((Date.now() - startAt) / 1000));
      if (remaining === this.inspectionSeconds) return;
      this.inspectionSeconds = remaining;
      if (this.inspectionSeconds <= 0) {
        this.stopInspectionTimer();
        this.revealInspectionSolutions();
      } else {
        const clock = this.container?.querySelector('.inspection-clock');
        if (clock) {
          clock.textContent = `${this.inspectionSeconds}s`;
          clock.className = `inspection-clock ${this.inspectionSeconds <= 3 ? 'danger' : this.inspectionSeconds <= 7 ? 'warning' : ''}`;
        }
      }
    }, 250);
  }

  stopInspectionTimer() {
    this.inspectionRunning = false;
    if (this.inspectionTimerId) {
      clearInterval(this.inspectionTimerId);
      this.inspectionTimerId = null;
    }
  }

  async advanceInspectionScramble() {
    const gen = ++this._gen;
    this.stopInspectionTimer();
    this.solutionRevealed = false;
    this.inspectionSeconds = 15;
    if (this.onGenerateScramble) {
      const res = await this.onGenerateScramble(this.currentTrackId);
      if (gen !== this._gen) return;
      this.inspectionScramble = typeof res === 'string' ? res : (res?.scramble || '');
    }
    this.render();
  }

  async revealInspectionSolutions() {
    const gen = ++this._gen;
    this.stopInspectionTimer();
    this.solutionRevealed = true;

    if (!this.inspectionScramble && this.onGenerateScramble) {
      const res = await this.onGenerateScramble(this.currentTrackId);
      if (gen !== this._gen) return;
      this.inspectionScramble = typeof res === 'string' ? res : (res?.scramble || '');
    }

    if (this.currentPuzzle === "333" || this.currentPuzzle === "333oh") {
      try {
        const faces = this.getCrossTargetFaces();
        const res = await findCrossSolutionsAsync(this.inspectionScramble, faces, 6);
        if (gen !== this._gen) return;
        const list = Array.isArray(res) ? res : (res?.solutions || []);
        this.inspectionSolutions = list.map(s => ({
          face: s.face || 'white',
          moves: s.moves,
          moveCount: s.moveCount || s.length,
          insp: s.insp && s.insp !== "none" ? s.insp : (s.inspectionRot && s.inspectionRot !== "none" ? s.inspectionRot : "none"),
          crossPlus1: s.crossPlus1?.hasPair ? s.crossPlus1 : (s.crossPlusOne?.[0] ? { hasPair: true, description: `Cross+1: ${s.crossPlusOne[0].slot} (${s.crossPlusOne[0].description})` } : null),
          eoSummary: s.eoSummary || (res.eo ? { note: res.eo.badCrossEdgesCount === 0 ? 'EO: All 4 edges oriented' : `EO: ${res.eo.goodCrossEdgesCount}/4 cross edges oriented` } : null)
        }));
      } catch (e) {
        if (gen !== this._gen) return;
        this.inspectionSolutions = [];
      }
    } else {
      try {
        const faces = this.getLayerTargetFaces();
        const isFaceMode = this.currentTrackId === "face";
        const sols = isFaceMode
          ? await findFaceSolutionsAsync(this.inspectionScramble, faces, 4)
          : await findLayerSolutionsAsync(this.inspectionScramble, faces, 5);
        if (gen !== this._gen) return;
        this.inspectionSolutions = (sols || []).map(s => ({
          face: s.face || 'white',
          moves: s.moves,
          moveCount: s.moveCount,
          insp: s.inspection && s.inspection !== "none" ? s.inspection : "none",
          bottomPerm: s.bottomPerm || null,
          caseId: s.caseId || null,
          crossPlus1: null,
          eoSummary: null
        }));
      } catch (e) {
        if (gen !== this._gen) return;
        this.inspectionSolutions = [];
      }
    }

    this.render();
  }
}

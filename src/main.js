// Composition Root — wires centralized state, controllers, views, and keyboard routing
import './styles/index.css';

import { PUZZLES, onPreferredAlgChange } from './data/algRegistry.js';
import { createLazyViewProxy as lazyProxy } from './ui/lazyViewProxy.js';
import { mountOfflineStatus, showFeatureError } from './features/pwa/offlineStatus.js';
import { CUBE_COLORS, clearSvgCache, applyColorsTo3DCube } from './caseVisualizer.js';
import { smartCube } from './smartCube.js';
import { appStore, isTimerViewMode, isSimulateViewMode, ALL_BUILTIN_EVENT_IDS, isPuzzleEnabled, isTrackEnabled, isExperimentalEnabled, getFallbackTrackForPuzzle } from './state/appStore.js';
import { stopMetronome } from './services/audioService.js';
import { modalManager } from './ui/modalManager.js';
import { showToast } from './ui/toastService.js';
import { initSyncTracking } from './services/syncStorage.js';
import { GoogleDriveSyncService } from './services/googleDriveSync.js';
import { createCloudSyncController, formatMergeSummary } from './features/sync/cloudSyncController.js';
import { createPwaInstallController } from './features/pwa/pwaInstallController.js';
import { createKeyboardRouter } from './ui/keyboardRouter.js';
import {
  eventToKeyCombo,
  findActionForCombo,
  formatKeyCombo
} from './services/keyboardShortcuts.js';
import { createTooltipController } from './ui/tooltipController.js';
import { createQuickTogglesController } from './ui/quickTogglesController.js';
import { createCubeStageController } from './ui/cubeStageController.js';
import { createFreeMovesController } from './ui/freeMovesController.js';
import { createCasePickerController } from './ui/casePickerController.js';
import { createNavController } from './ui/navController.js';
import { createSolverWidgetsView } from './features/solve/solverWidgetsView.js';
import { createSolvePanelView } from './features/solve/solvePanelView.js';
import { createTimerController } from './features/solve/timerController.js';
import { createSessionLimitController } from './features/solve/sessionLimitController.js';
import { createDisconnectAlertView } from './features/bluetooth/disconnectAlertView.js';
import { createSmartCubeController } from './features/bluetooth/smartCubeController.js';
import { createGanTimerController } from './features/bluetooth/ganTimerController.js';
import { createStackmatTimerController } from './features/bluetooth/stackmatTimerController.js';
import { createStatsPanelController } from './features/stats/statsPanelController.js';
import { createSessionModalController } from './features/modals/sessionModal.js';

let studyView;
let notationView;
let practiceView;
let algDrillView;
let freeMovesCtrl;
let casePickerCtrl;
let navCtrl;
let solverWidgets;
let solvePanelView;
let timerCtrl;
let sessionLimitCtrl;
let disconnectAlertView;
let smartCubeCtrl;
let ganTimerCtrl;
let stackmatTimerCtrl;
let statsCtrl;
let simulatorCtrl;
let customLabelModal;
let sessionModal;
let solveDetailModal;
let quickSimModal;
let settingsModal;
let shortcutsModal;
let cloudSyncCtrl;
let onboardingWizard;

function createLazyViewProxy(options) {
  return lazyProxy({ ...options, onLoadError: showFeatureError });
}
let tooltipCtrl;
let quickTogglesCtrl;
let flashTimer = 0;

function flashCube(result) {
  const cubeCard = document.querySelector(".cube-card");
  if (!cubeCard) return;
  cubeCard.classList.remove("flash-correct", "flash-partial", "flash-incorrect");
  void cubeCard.offsetWidth;
  const cls = result === "correct" ? "flash-correct" : result === "partial" ? "flash-partial" : "flash-incorrect";
  cubeCard.classList.add(cls);
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    cubeCard.classList.remove("flash-correct", "flash-partial", "flash-incorrect");
  }, 700);
}

function getAlgCustomLabel(caseObj, algObj) {
  if (!caseObj || !algObj) return "";
  const cleanId = String(caseObj.id || "").replace(/^ortega-pbl-/, "");
  const pblCustom = appStore.state.pblSettings?.[caseObj.id]?.customLabels?.[algObj.id]
    || appStore.state.pblSettings?.[cleanId]?.customLabels?.[algObj.id];
  if (pblCustom) return pblCustom;
  const key = `${caseObj.id}:${algObj.id}`;
  if (appStore.state.customCllLabels?.[key]) return appStore.state.customCllLabels[key];
  if (caseObj.algs?.[0]?.id === algObj.id && appStore.state.customCllLabels?.[caseObj.id]) {
    return appStore.state.customCllLabels[caseObj.id];
  }
  return "";
}

function openAlgCustomLabelEditor(caseObj, algObj) {
  if (!caseObj || !algObj || !customLabelModal) return;
  const isPbl = String(caseObj.id || "").startsWith("ortega-pbl-");
  const cleanId = String(caseObj.id || "").replace(/^ortega-pbl-/, "");
  const key = `${caseObj.id}:${algObj.id}`;
  const isFirst = caseObj.algs?.[0]?.id === algObj.id;

  customLabelModal.open({
    id: caseObj.id,
    defaultLabel: algObj.note || algObj.label || "",
    rawAlg: algObj.alg || "",
    currentLabel: getAlgCustomLabel(caseObj, algObj) || algObj.note || "",
    onSave: (val) => {
      if (isPbl) {
        const entry = appStore.state.pblSettings[caseObj.id] || (appStore.state.pblSettings[caseObj.id] = {});
        if (!entry.customLabels) entry.customLabels = {};
        if (val) entry.customLabels[algObj.id] = val;
        else delete entry.customLabels[algObj.id];
        appStore.savePblSettings();
      } else {
        if (val) {
          appStore.state.customCllLabels[key] = val;
          if (isFirst) appStore.state.customCllLabels[caseObj.id] = val;
        } else {
          delete appStore.state.customCllLabels[key];
          if (isFirst) delete appStore.state.customCllLabels[caseObj.id];
        }
        appStore.saveCustomCllLabels();
      }
      studyView?.render();
    },
    onReset: () => {
      if (isPbl) {
        if (appStore.state.pblSettings?.[caseObj.id]?.customLabels) {
          delete appStore.state.pblSettings[caseObj.id].customLabels[algObj.id];
        }
        if (appStore.state.pblSettings?.[cleanId]?.customLabels) {
          delete appStore.state.pblSettings[cleanId].customLabels[algObj.id];
        }
        appStore.savePblSettings();
      } else {
        delete appStore.state.customCllLabels[key];
        if (isFirst) delete appStore.state.customCllLabels[caseObj.id];
        appStore.saveCustomCllLabels();
      }
      studyView?.render();
    }
  });
}

const cubeStage = createCubeStageController({
  appStore,
  displayContainer: document.getElementById("display-container"),
  resetOrientationBtn: document.getElementById("resetOrientationBtn"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  onScrambleApplied: (scr) => {
    freeMovesCtrl?.setBaseScramble(scr);
    if (isSimulateViewMode(appStore.state)) simulatorCtrl?.updateSimulateSolutions?.();
  },
  getStudyView: () => studyView
});

freeMovesCtrl = createFreeMovesController({
  appStore,
  cubeStage,
  panelEl: document.getElementById("freeMovesPanel"),
  onSimulateFreeTurn: (count) => simulatorCtrl?.notifyFreeTurnStatus?.(count),
  onResetSimulate: (kind) => simulatorCtrl?.handleFreeReset?.(kind),
  onUpdateSimulateSolutions: () => simulatorCtrl?.updateSimulateSolutions?.()
});

const openQuickSim = (payload) => quickSimModal?.open?.({
  ...payload,
  onOpenFullSim: payload?.onOpenFullSim === undefined
    ? ((seqPayload) => simulatorCtrl?.loadSolverSequence?.(seqPayload))
    : payload.onOpenFullSim
});

solverWidgets = createSolverWidgetsView({
  appStore,
  freeMovesCtrl,
  getPracticeView: () => practiceView,
  onSimulateSequence: (payload) => simulatorCtrl?.loadSolverSequence?.(payload),
  onQuickSimSolutions: openQuickSim
});

casePickerCtrl = createCasePickerController({
  appStore,
  casePickerEl: document.getElementById("casePicker"),
  selectionCountEl: document.getElementById("selectionCount"),
  casesPanelTitleEl: document.getElementById("casesPanelTitle"),
  settingsPanelEl: document.getElementById("settingsPanel"),
  settingsToggleEl: document.getElementById("settingsToggle"),
  caseTagModeBtn: document.getElementById("caseTagModeBtn"),
  addAllBtn: document.getElementById("addAllBtn"),
  clearAllBtn: document.getElementById("clearAllBtn"),
  cubeCardEl: document.querySelector(".cube-card"),
  emptyStateEl: document.getElementById("empty-state"),
  resetOrientationBtn: document.getElementById("resetOrientationBtn"),
  getStudyView: () => studyView,
  onSelectionApplied: () => {
    const s = appStore.state;
    if (s.mode === "practice" && s.trainSubMode === "alg-drill") algDrillView?.syncPoolFromSelection();
    else if (s.mode === "practice" && !isTimerViewMode(s)) practiceView?.setTrack(s.currentPuzzle, s.currentTrackId);
    else if (isTimerViewMode(s)) navCtrl?.regenerateScramble();
  },
  onTagChanged: () => statsCtrl?.updateStatsTable()
});

navCtrl = createNavController({
  appStore,
  cubeStage,
  freeMovesCtrl,
  casePickerCtrl,
  getStudyView: () => studyView,
  getNotationView: () => notationView,
  getPracticeView: () => practiceView,
  getAlgDrillView: () => algDrillView,
  getSolvePanelView: () => solvePanelView,
  getTimerCtrl: () => timerCtrl,
  getSolverWidgets: () => solverWidgets,
  getStatsCtrl: () => statsCtrl,
  getSmartCubeCtrl: () => smartCubeCtrl,
  getSimulatorCtrl: () => simulatorCtrl,
  getSessionModal: () => sessionModal,
  getQuickTogglesCtrl: () => quickTogglesCtrl
});

const solveReplayViewer = createLazyViewProxy({
  load: async () => {
    const [{ solveReplayViewer: realViewer }] = await Promise.all([
      import('./replayView.js'),
      import('./styles/features/replay.css')
    ]);
    realViewer.init({}, (scr) => solvePanelView.reattemptScramble(scr), modalManager, {
      getSimSpeed: () => appStore.state.simSpeed ?? 1,
      onSetSimSpeed: (spd) => appStore.setSimSpeed(spd),
      getShowReflection: () => Boolean(appStore.state.showReflection)
    });
    return realViewer;
  },
  passiveMethods: ["syncPlaybackSpeed", "close"],
  syncMethodFallbacks: { isOpen: () => false, handleKeyDown: () => false }
});

solvePanelView = createSolvePanelView({
  appStore,
  cubeStage,
  solverWidgets,
  solveReplayViewer,
  getSmartCubeUi: () => smartCubeCtrl,
  getNavCtrl: () => navCtrl,
  getTimerCtrl: () => timerCtrl,
  getSessionModal: () => sessionModal,
  getSolveDetailModal: () => solveDetailModal
});

disconnectAlertView = createDisconnectAlertView({
  appStore,
  getSmartCubeCtrl: () => smartCubeCtrl,
  getGanTimerCtrl: () => ganTimerCtrl
});

sessionLimitCtrl = createSessionLimitController({
  appStore,
  getTimerCtrl: () => timerCtrl
});

timerCtrl = createTimerController({
  appStore,
  solveReplayViewer,
  getSolvePanel: () => solvePanelView,
  getStatsCtrl: () => statsCtrl,
  getNavCtrl: () => navCtrl,
  getSmartCubeUi: () => smartCubeCtrl,
  getDisconnectAlertView: () => disconnectAlertView,
  getSessionLimitCtrl: () => sessionLimitCtrl
});

smartCubeCtrl = createSmartCubeController({
  appStore,
  modalManager,
  cubeStage,
  freeMovesCtrl,
  solveReplayViewer,
  getTimerCtrl: () => timerCtrl,
  getGanTimerCtrl: () => ganTimerCtrl,
  getStackmatTimerCtrl: () => stackmatTimerCtrl,
  getDisconnectAlertView: () => disconnectAlertView,
  getNavCtrl: () => navCtrl,
  getAlgDrillView: () => algDrillView,
  onOpenShortcuts: () => shortcutsModal?.open?.(),
  onOpenDevicesTab: () => settingsModal?.openTab?.("devices")
});

ganTimerCtrl = createGanTimerController({
  appStore,
  modalManager,
  getTimerCtrl: () => timerCtrl,
  getSmartCubeCtrl: () => smartCubeCtrl,
  getSolvePanel: () => solvePanelView,
  getDisconnectAlertView: () => disconnectAlertView
});

stackmatTimerCtrl = createStackmatTimerController({
  appStore,
  modalManager,
  getTimerCtrl: () => timerCtrl,
  getSmartCubeCtrl: () => smartCubeCtrl,
  getSolvePanel: () => solvePanelView,
  getDisconnectAlertView: () => disconnectAlertView
});

statsCtrl = createStatsPanelController({
  appStore,
  modalManager,
  solveReplayViewer,
  getSolveDetailModal: () => solveDetailModal,
  getSolvePanel: () => solvePanelView,
  getSessionModal: () => sessionModal,
  onStartAlgDrill: (opts) => navCtrl?.startAlgDrill?.(opts)
});

simulatorCtrl = createLazyViewProxy({
  load: async () => {
    const [{ createSimulatorController }] = await Promise.all([
      import('./features/simulator/simulatorController.js'),
      import('./styles/features/simulate.css')
    ]);
    return createSimulatorController({
      appStore,
      cubeStage,
      freeMovesCtrl,
      solverWidgets,
      getNavCtrl: () => navCtrl
    });
  },
  passiveMethods: [
    "simTeardown",
    "syncPlaybackSpeed",
    "populateSimCaseSelect",
    "updateSimulateSolutions",
    "notifyFreeTurnStatus",
    "handleFreeReset"
  ],
  syncMethodFallbacks: { onSimulateKeyDown: () => false }
});

quickSimModal = createLazyViewProxy({
  load: async () => {
    const [{ createQuickSimModal }] = await Promise.all([
      import('./features/modals/quickSimModal.js'),
      import('./styles/features/quickSim.css'),
      import('./styles/features/study.css')
    ]);
    return createQuickSimModal({ modalManager, appStore });
  },
  passiveMethods: ["syncPlaybackSpeed", "close"],
  syncMethodFallbacks: { isOpen: () => false, handleKeyDown: () => false }
});
customLabelModal = createLazyViewProxy({
  load: async () => {
    const { createCustomLabelModal } = await import('./features/modals/customLabelModal.js');
    return createCustomLabelModal({ modalManager });
  },
  passiveMethods: ["close"]
});
sessionModal = createSessionModalController({
  appStore,
  modalManager,
  getNavCtrl: () => navCtrl,
  getSolvePanel: () => solvePanelView,
  getStatsCtrl: () => statsCtrl
});
solveDetailModal = createLazyViewProxy({
  load: async () => {
    const [{ createSolveDetailModal }] = await Promise.all([
      import('./features/modals/solveDetailModal.js'),
      import('./styles/features/replay.css')
    ]);
    return createSolveDetailModal({
      appStore,
      modalManager,
      solveReplayViewer,
      getSolvePanel: () => solvePanelView,
      getNavCtrl: () => navCtrl,
      getSimulatorCtrl: () => simulatorCtrl,
      getStatsCtrl: () => statsCtrl,
      getSessionModal: () => sessionModal,
      onQuickSimSolutions: openQuickSim
    });
  },
  passiveMethods: ["close"]
});
shortcutsModal = createLazyViewProxy({
  load: async () => {
    const [{ createShortcutsModalController }] = await Promise.all([
      import('./features/modals/shortcutsModal.js'),
      import('./styles/features/settings.css')
    ]);
    return createShortcutsModalController({ appStore, modalManager });
  },
  passiveMethods: ["close"]
});
settingsModal = createLazyViewProxy({
  load: async () => {
    const [{ createSettingsModalController }] = await Promise.all([
      import('./features/modals/settingsModal.js'),
      import('./styles/features/settings.css'),
      import('./styles/features/study.css')
    ]);
    return createSettingsModalController({
      appStore,
      modalManager,
      cubeStage,
      solverWidgets,
      getStudyView: () => studyView,
      getPracticeView: () => practiceView,
      getNavCtrl: () => navCtrl,
      getSmartCubeCtrl: () => smartCubeCtrl,
      getCloudSyncCtrl: () => cloudSyncCtrl,
      getSessionModal: () => sessionModal,
      getSolvePanel: () => solvePanelView,
      getStatsCtrl: () => statsCtrl,
      onOpenWizard: () => onboardingWizard?.open?.(),
      onOpenShortcuts: () => shortcutsModal?.open?.(),
      onTooltipsChange: (enabled) => {
        if (!enabled) tooltipCtrl?.hide?.();
      },
      bindHeaderBtn: false
    });
  },
  passiveMethods: ["close", "renderToggles", "renderCustomEvents", "refreshActiveViews", "refreshStorageStatus"]
});
if (typeof document !== "undefined") {
  document.getElementById("settingsBtn")?.addEventListener("click", () => settingsModal.open());
}

onboardingWizard = createLazyViewProxy({
  load: async () => {
    const [{ createOnboardingWizard }] = await Promise.all([
      import('./features/onboarding/onboardingWizard.js'),
      import('./styles/features/onboarding.css')
    ]);
    return createOnboardingWizard({
      appStore,
      modalManager,
      navCtrl,
      casePickerCtrl,
      getStudyView: () => studyView,
      getPracticeView: () => practiceView,
      getSolvePanelView: () => solvePanelView,
      getStatsCtrl: () => statsCtrl
    });
  },
  passiveMethods: ["close"],
  syncMethodFallbacks: { shouldAutoOpen: () => false }
});

tooltipCtrl = createTooltipController({
  isEnabled: () => Boolean(appStore.state.showTooltips)
});

quickTogglesCtrl = createQuickTogglesController({
  appStore,
  solverWidgets,
  getStatsCtrl: () => statsCtrl,
  getTooltipCtrl: () => tooltipCtrl
});

const aboutModal = document.getElementById("aboutModal");

document.getElementById("firstSessionSetup")?.addEventListener("click", () => onboardingWizard.open());
const sessionActions = document.getElementById("sessionActions");
document.addEventListener("click", event => {
  if (sessionActions.open && !event.target.closest("#sessionActions summary")) sessionActions.open = false;
});
sessionActions.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  sessionActions.open = false;
  sessionActions.querySelector("summary").focus();
});
document.getElementById("onboardingBtn")?.addEventListener("click", () => {
  navCtrl?.setMode?.("notation");
});

document.getElementById("aboutModalBtn")?.addEventListener("click", () => {
  if (aboutModal) modalManager.open(aboutModal);
});
document.getElementById("aboutModalCloseBtn")?.addEventListener("click", () => aboutModal && modalManager.close(aboutModal));
document.getElementById("aboutModalDismissBtn")?.addEventListener("click", () => aboutModal && modalManager.close(aboutModal));

studyView = createLazyViewProxy({
  load: async () => {
    const [{ StudyView }] = await Promise.all([
      import('./studyView.js'),
      import('./styles/features/study.css'),
      import('./styles/features/firstLayerExplorer.css'),
      import('./styles/features/simulate.css')
    ]);
    return new StudyView({
      container: document.getElementById("studyViewContainer"),
      getSelectedCaseIds: () => appStore.state.selectedCases,
      getAlwaysWhiteBottom: () => appStore.state.alwaysWhiteBottom,
      getShowReflection: () => appStore.state.showReflection,
      getOhHand: () => appStore.state.ohHand || "left",
      onSetOhHand: (hand) => appStore.setOhHand(hand),
      getOhTableAbuse: () => appStore.state.ohTableAbuse !== false,
      onSetOhTableAbuse: (enabled) => appStore.setOhTableAbuse(enabled),
      getOhSettingsEnabled: () => appStore.isExperimentalEnabled("ohSettings"),
      getOllMode: () => appStore.state.ollMode || appStore.state.llAnalyticsMode || "full",
      onSetOllMode: (mode) => appStore.setOllMode(mode),
      getPllMode: () => appStore.state.pllMode || appStore.state.llAnalyticsMode || "full",
      onSetPllMode: (mode) => appStore.setPllMode(mode),
      getF2lMode: () => appStore.state.f2lMode || "basic",
      onSetF2lMode: (mode) => appStore.setF2lMode(mode),
      getSimSpeed: () => appStore.state.simSpeed ?? 1,
      onSetSimSpeed: (spd) => appStore.setSimSpeed(spd),
      getAlgCustomLabel,
      onEditLabel: openAlgCustomLabelEditor,
      onQuickSimSolutions: openQuickSim,
      onSimulateCase: (caseObj, algObj) => simulatorCtrl.loadStudyCase(caseObj, algObj),
      onStartAlgDrill: opts => navCtrl.startAlgDrill(opts)
    });
  },
  passiveMethods: ["deactivate", "applyReflection", "syncPlaybackSpeed"],
  syncFallbacks: { activeDisplay3d: null }
});

notationView = createLazyViewProxy({
  load: async () => {
    const [{ createNotationTutorialView }] = await Promise.all([
      import('./features/study/notationTutorialView.js'),
      import('./styles/features/firstLayerExplorer.css')
    ]);
    return createNotationTutorialView({
      container: document.getElementById("notationViewContainer"),
      getSimSpeed: () => appStore.state.simSpeed ?? 1,
      getShowReflection: () => appStore.state.showReflection,
      onQuickSimSolutions: openQuickSim,
      onSimulateCase: (caseObj, algObj) => simulatorCtrl.loadStudyCase(caseObj, algObj),
      onOpenWizard: () => onboardingWizard?.open?.()
    });
  },
  passiveMethods: ["teardown", "syncSpeed"]
});

practiceView = createLazyViewProxy({
  load: async () => {
    const [{ PracticeView }] = await Promise.all([
      import('./practiceView.js'),
      import('./styles/features/study.css')
    ]);
    return new PracticeView({
      container: document.getElementById("practiceViewContainer"),
      onGenerateScramble: (trackId) => navCtrl.generatePracticeScramble(trackId),
      onApplyScrambleToDisplay: (scramble) => {
        appStore.state.scrambleMoves = scramble || "";
        appStore.state.scramble = scramble || "";
        cubeStage.applyScrambleToDisplay(scramble || "");
      },
      onRecordRecognition: (caseId, isCorrect) => {
        const s = appStore.state;
        appStore.recordCaseStat(s.currentPuzzle, s.currentTrackId, caseId, isCorrect);
        statsCtrl.updateStatsTable();
      },
      onFlashCube: flashCube,
      onTwoSidedModeChange: (enabled) => cubeStage.setTwoSidedCameraLock(enabled),
      onQuickSimSolutions: openQuickSim,
      getCrossTargetFaces: () => appStore.state.crossTargetFaces,
      getLayerTargetFaces: () => appStore.state.layerTargetFaces,
      onSetLayerTargetFaces: (faces) => solverWidgets.setTargetFaces(faces),
      getTrainingBottomFaces: () => appStore.state.trainingBottomFaces,
      onSetTrainingBottomFaces: (faces) => appStore.setTrainingBottomFaces(faces),
      getOhHand: () => appStore.state.ohHand || "left",
      onSetOhHand: (hand) => appStore.setOhHand(hand),
      getOhTableAbuse: () => appStore.state.ohTableAbuse !== false,
      onSetOhTableAbuse: (enabled) => appStore.setOhTableAbuse(enabled),
      getOhSettingsEnabled: () => appStore.isExperimentalEnabled("ohSettings")
    });
  },
  passiveMethods: ["deactivate", "refreshBottomOrientation"],
  syncFallbacks: { sprintRunning: false, solutionRevealed: false },
  syncMethodFallbacks: { onKeyDown: () => false, isInspectionTrack: () => false }
});

algDrillView = createLazyViewProxy({
  load: async () => {
    const { AlgDrillView } = await import('./features/practice/algDrillView.js');
    return new AlgDrillView({
      container: document.getElementById("algDrillContainer"),
      appStore,
      onApplyScrambleToDisplay: (scramble) => {
        appStore.state.scrambleMoves = scramble || "";
        appStore.state.scramble = scramble || "";
        cubeStage.applyScrambleToDisplay(scramble || "");
      },
      onOpenCasePicker: () => {
        const panel = document.getElementById("settingsPanel");
        const wasCollapsed = Boolean(appStore.state.settingsCollapsed);
        if (wasCollapsed) {
          appStore.state.settingsCollapsed = false;
          casePickerCtrl.syncSettingsPanel();
          appStore.saveSettings();
        } else {
          casePickerCtrl.syncSettingsPanel();
        }
        if (panel) {
          panel.scrollIntoView?.({ behavior: "smooth", block: "start" });
          panel.classList.remove("panel-attention-pulse");
          void panel.offsetWidth;
          panel.classList.add("panel-attention-pulse");
          clearTimeout(panel._pulseTimer);
          panel._pulseTimer = setTimeout(() => panel.classList.remove("panel-attention-pulse"), 1200);
          const focusTarget = panel.querySelector(".case-chip, #settingsToggle");
          focusTarget?.focus?.({ preventScroll: true });
        }
      },
      onOpenBluetoothModal: () => smartCubeCtrl?.openBluetoothModal?.(),
      onSelectionChange: () => {
        casePickerCtrl.renderSelection();
      },
      onQuickSimSolutions: openQuickSim,
      isCubeConnected: () => Boolean(smartCube.getStatus().connected)
    });
  },
  passiveMethods: ["deactivate", "refreshOrientation", "syncPoolFromSelection"]
});

appStore.subscribe((evt, detail) => {
  if (evt === "trainingBottomFaces") {
    settingsModal?.renderToggles?.();
    if (appStore.state.mode === "practice" && appStore.state.trainSubMode === "alg-drill") {
      algDrillView?.refreshOrientation?.();
    } else if (appStore.state.mode === "practice" && !isTimerViewMode(appStore.state)) {
      practiceView?.refreshBottomOrientation?.();
    } else if (isTimerViewMode(appStore.state) && appStore.state.mode !== "solve") {
      navCtrl?.regenerateScramble?.();
    }
  } else if (evt === "ohHand" || evt === "ohTableAbuse") {
    simulatorCtrl?.populateSimCaseSelect?.();
    if (appStore.state.mode === "study") studyView?.render?.();
    else if (appStore.state.mode === "practice" && appStore.state.trainSubMode === "alg-drill") algDrillView?.setTrack?.(appStore.state.currentPuzzle, appStore.state.currentTrackId);
    else if (appStore.state.mode === "practice" && !isTimerViewMode(appStore.state)) practiceView?.render?.();
  } else if (evt === "simSpeed") {
    const spd = appStore.state.simSpeed ?? 1;
    simulatorCtrl?.syncPlaybackSpeed?.(spd);
    quickSimModal?.syncPlaybackSpeed?.(spd);
    solveReplayViewer?.syncPlaybackSpeed?.(spd);
    studyView?.syncPlaybackSpeed?.(spd);
    notationView?.syncSpeed?.(spd);
  } else if (evt === "advancedMode") {
    settingsModal?.renderToggles?.();
    solvePanelView?.renderSolvePanel?.();
    navCtrl?.renderStage?.();
    statsCtrl?.updateStatsTable?.();
  } else if (evt === "llAnalyticsMode") {
    settingsModal?.renderToggles?.();
    statsCtrl?.updateStatsTable?.();
    if (appStore.state.mode === "study") studyView?.render?.();
  } else if (evt === "f2lMode") {
    if (appStore.state.mode === "study") studyView?.render?.();
  } else if (evt === "twoByTwoMethod" || evt === "turnMetric") {
    settingsModal?.renderToggles?.();
    solvePanelView?.renderSolvePanel?.();
    statsCtrl?.updateStatsTable?.();
  } else if (evt === "layerSolutionStyle" || evt === "layerFMoveMode") {
    const scr = appStore.state.currentSolveScramble || appStore.state.scrambleMoves || appStore.state.scramble;
    if (scr && appStore.state.currentPuzzle === "222") {
      solverWidgets?.updateLayerSolutions?.(scr);
    }
  } else if (evt === "desktopMultiPane") {
    settingsModal?.renderToggles?.();
    navCtrl?.renderStage?.();
  } else if (evt === "trainSubMode") {
    navCtrl?.renderTrackBar?.();
    navCtrl?.renderStage?.();
  } else if (evt === "focusMode") {
    settingsModal?.renderToggles?.();
    solvePanelView?.renderSolvePanel?.();
    navCtrl?.renderStage?.();
  } else if (evt === "reflection") {
    cubeStage?.applyReflection?.();
    settingsModal?.renderToggles?.();
    quickTogglesCtrl?.render?.();
  } else if (evt === "widgetVisibility" || evt === "solveOptions") {
    settingsModal?.renderToggles?.();
    navCtrl?.renderStage?.();
    solvePanelView?.renderSolvePanel?.();
    if (evt === "widgetVisibility" && detail?.key === "showStatsPanel" && detail?.enabled) {
      statsCtrl?.updateStatsTable?.();
    }
  } else if (evt === "customEvents") {
    navCtrl?.renderPuzzleButtons?.();
    navCtrl?.renderStage?.();
    settingsModal?.renderCustomEvents?.();
  } else if (evt === "visibleEvents") {
    const s = appStore.state;
    const isBuiltIn = ALL_BUILTIN_EVENT_IDS.includes(s.currentPuzzle);
    if (isBuiltIn && Array.isArray(s.visibleEvents) && s.visibleEvents.length && !s.visibleEvents.includes(s.currentPuzzle)) {
      navCtrl?.setPuzzle?.(s.visibleEvents[0]);
    } else {
      navCtrl?.renderPuzzleButtons?.();
    }
    settingsModal?.renderToggles?.();
  } else if (evt === "storageError") {
    showToast("Browser storage is full or blocked — settings may not be saved. Export a backup and free space (Settings → Sync).", "error", 6000);
  } else if (evt === "hydrate" && detail?.source === "cross-tab") {
    refreshAllViewsAfterHydrate();
  } else if (evt === "betaFeatures") {
    const s = appStore.state;
    settingsModal?.renderToggles?.();
    simulatorCtrl?.populateSimCaseSelect?.();
    stackmatTimerCtrl?.syncBetaVisibility?.();
    smartCubeCtrl?.syncExperimentalDevicesUI?.();
    cloudSyncCtrl?.syncBetaVisibility?.();
    if (!isExperimentalEnabled(s, "metronome")) stopMetronome();
    if (!isPuzzleEnabled(s, s.currentPuzzle)) {
      navCtrl?.setPuzzle?.("333");
      return;
    }
    if (!isTrackEnabled(s, s.currentPuzzle, s.currentTrackId)) {
      navCtrl?.setTrack?.(getFallbackTrackForPuzzle(s.currentPuzzle));
    }
    if (!isTrackEnabled(s, s.currentPuzzle, s.solveTarget)) {
      navCtrl?.setSolveTarget?.(s.mode === "solve" ? "full" : getFallbackTrackForPuzzle(s.currentPuzzle));
    }
    if (s.currentPuzzle === "333oh") {
      if (s.mode === "study") studyView?.render?.();
      else if (s.mode === "practice" && !isTimerViewMode(s) && !isSimulateViewMode(s)) practiceView?.render?.();
    }
    navCtrl?.renderPuzzleButtons?.();
    navCtrl?.renderTrackBar?.();
    navCtrl?.renderStage?.();
  }
});

function handleCustomShortcutKeyDown(e) {
  const combo = eventToKeyCombo(e);
  if (!combo) return false;

  const s = appStore.state;
  const overrides = s.keyboardShortcuts || {};
  const scStatus = smartCube.getStatus();
  const isVirtualActive = Boolean(scStatus.connected && smartCube.isVirtual);
  const timerActive = isTimerViewMode(s);
  const solveRunning = timerActive && timerCtrl?.getSolveState?.() === "running";

  if (isVirtualActive) {
    // When Virtual Smart Cube is active, user-customized shortcuts take priority over KeyboardPuzzle defaults,
    // while uncustomized keys pass cleanly through to KeyboardPuzzle's layout (I/K/J/F/...).
    const customAction = findActionForCombo(overrides, combo);
    if (customAction && customAction.startsWith("move:")) {
      const move = customAction.slice(5);
      e.preventDefault();
      e.stopPropagation();
      smartCube.handleMove(move, performance.now());
      return true;
    }
    if (solveRunning) return false;
  } else if (solveRunning) {
    return false;
  }

  const effectiveMap = isVirtualActive ? overrides : appStore.getKeyboardShortcuts();
  const actionId = findActionForCombo(effectiveMap, combo);
  if (!actionId) return false;

  if (actionId.startsWith("move:")) {
    if (s.mode === "notation") return false;
    // Preserve Learn / Recognition Training behavior for uncustomized Free Turn defaults
    if ((s.mode === "study" || (s.mode === "practice" && !timerActive && !isSimulateViewMode(s))) && !(actionId in overrides)) {
      return false;
    }
    const move = actionId.slice(5);
    e.preventDefault();
    void freeMovesCtrl.applyFreeMove(move);
    return true;
  }

  if (actionId.startsWith("puzzle:")) {
    e.preventDefault();
    navCtrl.setPuzzle(actionId.slice(7));
    return true;
  }

  if (actionId.startsWith("mode:")) {
    e.preventDefault();
    navCtrl.setMode(actionId.slice(5));
    return true;
  }

  if (actionId.startsWith("target:")) {
    const tgt = actionId.slice(7);
    e.preventDefault();
    const pData = PUZZLES[s.currentPuzzle];
    if (tgt === "full" || tgt === "timer-drill" || timerActive) {
      if (!navCtrl.setSolveTarget(tgt)) {
        showToast(`"${tgt}" target is not available for ${pData?.shortName || s.currentPuzzle}.`, "warning", 2200);
      }
    } else if (pData?.tracks?.some(t => t.id === tgt)) {
      navCtrl.setTrack(tgt);
    } else {
      showToast(`"${tgt}" is not a track on ${pData?.shortName || s.currentPuzzle}.`, "warning", 2200);
    }
    return true;
  }

  switch (actionId) {
    case "action:newScramble":
      e.preventDefault();
      if (s.mode === "practice" && !timerActive && practiceView) {
        if (practiceView.sprintRunning) void practiceView.advanceSprintScramble();
        else if (practiceView.isInspectionTrack?.()) void practiceView.advanceInspectionScramble();
        else void practiceView.advanceCasualScramble();
      } else {
        navCtrl.regenerateScramble();
      }
      return true;
    case "action:toggleCube":
      if (!timerActive) return false;
      e.preventDefault();
      appStore.setSolveShowCube(!s.solveShowCube);
      return true;
    case "action:toggleInspection":
      if (!timerActive) return false;
      e.preventDefault();
      appStore.setSolveInspection(!s.solveInspection);
      return true;
    case "action:toggleAlwaysWhiteBottom":
      e.preventDefault();
      appStore.setAlwaysWhiteBottom(!s.alwaysWhiteBottom);
      settingsModal.renderToggles();
      navCtrl.regenerateScramble();
      settingsModal.refreshActiveViews();
      return true;
    case "action:toggleAllowAUF":
      e.preventDefault();
      s.allowAUF = !s.allowAUF;
      appStore.saveSettings();
      settingsModal.renderToggles();
      navCtrl.regenerateScramble();
      return true;
    case "action:toggleShowReflection":
      e.preventDefault();
      appStore.setShowReflection(!s.showReflection);
      return true;
    case "action:toggleOhHand":
      e.preventDefault();
      appStore.setOhHand((s.ohHand || "left") === "left" ? "right" : "left");
      return true;
    case "action:toggleDark":
      e.preventDefault();
      cubeStage.setDarkMode(!s.darkMode);
      return true;
    case "action:toggleAdvancedMode": {
      e.preventDefault();
      const curMode = s.statsDisplayMode || (s.showStatsPanel === false ? "none" : (s.advancedMode ? "advanced" : "basic"));
      const nextMode = curMode === "none" ? "basic" : curMode === "basic" ? "advanced" : "none";
      appStore.setStatsDisplayMode(nextMode);
      const label = nextMode === "none" ? "None" : nextMode === "basic" ? "Basic" : "Advanced";
      showToast(`Stats mode: ${label}`, "info", 1800);
      return true;
    }
    case "action:toggleFocusMode": {
      e.preventDefault();
      if (!s.focusMode && !timerActive) {
        navCtrl?.setMode?.("solve");
      }
      appStore.setFocusMode(!s.focusMode);
      const zenCombo = appStore.getKeyboardShortcuts()?.["action:toggleFocusMode"] || "";
      const zenKeyText = formatKeyCombo(zenCombo);
      showToast(
        appStore.state.focusMode
          ? (zenKeyText ? `Zen mode: On (${zenKeyText} to exit)` : "Zen mode: On")
          : "Zen mode: Off",
        "info",
        1800
      );
      return true;
    }
    case "action:openSettings":
      e.preventDefault();
      settingsModal.open();
      return true;
    case "action:openShortcuts":
      e.preventDefault();
      shortcutsModal.open();
      return true;
    case "action:resetAngle":
      e.preventDefault();
      cubeStage.resetCubeOrientation();
      return true;
    case "action:penaltyPlus2":
      if (!timerActive) return false;
      e.preventDefault();
      timerCtrl.toggleLastSolvePenalty("+2");
      return true;
    case "action:penaltyDnf":
      if (!timerActive) return false;
      e.preventDefault();
      timerCtrl.toggleLastSolvePenalty("DNF");
      return true;
    case "action:undoFreeMove":
      if ((s.mode === "study" || (s.mode === "practice" && !timerActive && !isSimulateViewMode(s))) && !(actionId in overrides)) return false;
      if (freeMovesCtrl.getUserMoves().length === 0) return false;
      e.preventDefault();
      freeMovesCtrl.undoLastFreeMove();
      return true;
    case "action:resetFreeMoves":
      e.preventDefault();
      freeMovesCtrl.resetFreeMovesToScramble();
      return true;
    case "action:resetFreeSolved":
      e.preventDefault();
      freeMovesCtrl.resetFreeMovesToSolved();
      return true;
    default:
      return false;
  }
}

createKeyboardRouter({
  modalManager,
  isTimerIdle: () => timerCtrl.getSolveState() === "idle",
  getMode: () => appStore.state.mode,
  isTimerActive: () => isTimerViewMode(appStore.state),
  isSimulateActive: () => isSimulateViewMode(appStore.state),
  isReplayOpen: () => solveReplayViewer.isOpen(),
  onReplayKey: (e) => solveReplayViewer.handleKeyDown(e),
  isQuickSimOpen: () => quickSimModal.isOpen(),
  onQuickSimKey: (e) => quickSimModal.handleKeyDown(e),
  onSolveKeyDown: (e) => timerCtrl.onSolveKeyDown(e),
  onSolveKeyUp: (e) => timerCtrl.onSolveKeyUp(e),
  onSimulateKeyDown: (e) => simulatorCtrl.onSimulateKeyDown(e),
  onPracticeKeyDown: (e) => {
    if (appStore.state.trainSubMode === "alg-drill") {
      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        algDrillView?.completeManualRep?.();
        return true;
      }
      return false;
    }
    return practiceView.onKeyDown(e);
  },
  onCustomShortcutKeyDown: handleCustomShortcutKeyDown,
  onFreeMoveKeyDown: () => false
}).mount();

// The persisted session may still be loading. Never replace it with a
// placeholder while normalizing the initial mode and track.
navCtrl.applyNavigation({ resolveSession: false });
cubeStage.applyTheme();
cubeStage.mountScrambleDisplay(appStore.state.currentPuzzle);
navCtrl.renderPuzzleButtons();
casePickerCtrl.syncSettingsPanel();
statsCtrl.syncStatsPanel();
sessionModal.populateSessionSelect();
casePickerCtrl.buildCasePicker();
freeMovesCtrl.updateUI();
navCtrl.updateSolveOrientationLabel();
navCtrl.renderTrackBar();
navCtrl.renderStage();
quickTogglesCtrl.render();
smartCubeCtrl.syncExperimentalDevicesUI();
smartCubeCtrl.updateBluetoothUI();
ganTimerCtrl.updateGanTimerUI();
stackmatTimerCtrl.syncBetaVisibility();
solvePanelView.renderSolvePanel();
statsCtrl.updateStatsTable();

if (appStore.state.mode === "study") {
  studyView.setTrack(appStore.state.currentPuzzle, appStore.state.currentTrackId);
} else if (isTimerViewMode(appStore.state)) {
  if (appStore.state.currentPuzzle === "222" && appStore.state.solveTarget === "face") {
    solverWidgets.setLayerSolutionMode("face");
  }
  navCtrl.regenerateScramble();
} else if (isSimulateViewMode(appStore.state)) {
  simulatorCtrl.simInit();
} else if (appStore.state.mode === "practice" && appStore.state.trainSubMode === "alg-drill") {
  algDrillView.setTrack(appStore.state.currentPuzzle, appStore.state.currentTrackId);
} else if (appStore.state.mode === "practice") {
  practiceView.setTrack(appStore.state.currentPuzzle, appStore.state.currentTrackId);
}

function refreshAllViewsAfterHydrate() {
  navCtrl.applyNavigation();
  const s = appStore.state;
  const prev = appStore.lastHydratePrev || {};
  const puzzleChanged = Boolean(prev.puzzle && prev.puzzle !== s.currentPuzzle);
  const trackChanged = Boolean(prev.trackId && prev.trackId !== s.currentTrackId);
  const modeChanged = Boolean(prev.mode && prev.mode !== s.mode);
  const subModeChanged = Boolean(prev.trainSubMode && prev.trainSubMode !== s.trainSubMode);
  const targetChanged = Boolean(prev.solveTarget && prev.solveTarget !== s.solveTarget);

  const visualsChanged =
    prev.darkMode !== Boolean(s.darkMode) ||
    prev.showReflection !== Boolean(s.showReflection) ||
    prev.themeColorsSig !== JSON.stringify(s.themeColors || {}) ||
    prev.cubeColorsSig !== JSON.stringify(CUBE_COLORS) ||
    puzzleChanged ||
    !cubeStage.getDisplay();

  const pickerNeedsRebuild =
    visualsChanged ||
    prev.alwaysWhiteBottom !== Boolean(s.alwaysWhiteBottom) ||
    trackChanged ||
    modeChanged;

  if (visualsChanged) {
    clearSvgCache();
    cubeStage.applyTheme();
    if (puzzleChanged || !cubeStage.getDisplay()) {
      cubeStage.mountScrambleDisplay(s.currentPuzzle);
    } else {
      cubeStage.applyReflection();
    }
    applyColorsTo3DCube(cubeStage.getDisplay());
    if (studyView?.activeDisplay3d) applyColorsTo3DCube(studyView.activeDisplay3d);
  }

  navCtrl?.renderPuzzleButtons?.();

  if (s.mode !== "study") studyView?.deactivate?.();
  if (s.mode !== "practice" || isTimerViewMode(s) || isSimulateViewMode(s) || s.trainSubMode === "alg-drill") {
    practiceView?.deactivate?.();
    cubeStage.setTwoSidedCameraLock(false);
  }
  if (s.mode !== "practice" || s.trainSubMode !== "alg-drill") {
    algDrillView?.deactivate?.();
  }
  if (!isSimulateViewMode(s)) simulatorCtrl?.simTeardown?.();

  settingsModal?.renderToggles?.();
  solverWidgets?.updateFaceChipsUI?.();
  solverWidgets?.updateCrossFacesUI?.();
  simulatorCtrl?.syncPlaybackSpeed?.(s.simSpeed ?? 1);
  simulatorCtrl?.populateSimCaseSelect?.();
  casePickerCtrl?.syncSettingsPanel?.();
  statsCtrl?.syncStatsPanel?.();
  sessionModal?.populateSessionSelect?.();
  if (pickerNeedsRebuild) {
    casePickerCtrl?.buildCasePicker?.();
  }
  casePickerCtrl?.renderSelection?.();
  freeMovesCtrl?.updateUI?.();
  navCtrl?.updateSolveOrientationLabel?.();
  navCtrl?.renderTrackBar?.();
  navCtrl?.renderStage?.();
  quickTogglesCtrl?.render?.();
  smartCubeCtrl?.syncExperimentalDevicesUI?.();
  smartCubeCtrl?.updateBluetoothUI?.();
  smartCube.dispatchEvent(new CustomEvent("savedcubeschange"));
  ganTimerCtrl?.updateGanTimerUI?.();
  stackmatTimerCtrl?.syncBetaVisibility?.();
  cloudSyncCtrl?.syncBetaVisibility?.();
  solvePanelView?.renderSolvePanel?.();
  statsCtrl?.updateStatsTable?.();
  if (!s.showTooltips) tooltipCtrl?.hide?.();

  if (modeChanged && s.mode !== "notation") {
    notationView?.teardown?.();
  }
  if (s.mode === "study") {
    if (modeChanged || puzzleChanged || trackChanged) {
      studyView?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else {
      studyView?.render?.();
    }
  } else if (isTimerViewMode(s)) {
    if (s.currentPuzzle === "222" && s.solveTarget === "face") {
      solverWidgets?.setLayerSolutionMode?.("face");
    }
    if ((!s.currentSolveScramble || modeChanged || puzzleChanged || targetChanged) && timerCtrl?.getSolveState?.() === "idle") {
      navCtrl?.regenerateScramble?.();
    }
  } else if (isSimulateViewMode(s)) {
    if (modeChanged || subModeChanged || puzzleChanged || trackChanged) {
      simulatorCtrl?.simInit?.();
    }
  } else if (s.mode === "practice" && s.trainSubMode === "alg-drill") {
    if (modeChanged || subModeChanged || puzzleChanged || trackChanged) {
      algDrillView?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else {
      algDrillView?.render?.();
    }
  } else if (s.mode === "practice") {
    if (modeChanged || subModeChanged || puzzleChanged || trackChanged) {
      practiceView?.setTrack?.(s.currentPuzzle, s.currentTrackId);
    } else {
      practiceView?.render?.();
    }
  }
}

initSyncTracking(appStore, { onPreferredAlgChange });

const googleDriveSync = new GoogleDriveSyncService({
  appStore,
  onDataHydrated: (summary, _merged, reason) => {
    refreshAllViewsAfterHydrate();
    if (reason === "startup" || reason === "visibility" || reason === "focus" || reason === "online") {
      const msg = formatMergeSummary(summary);
      if (msg && msg !== "Up to date") {
        showToast(`Synced from Google Drive · ${msg}`, "info", 3200);
      }
    }
  }
});

cloudSyncCtrl = createCloudSyncController({
  googleDriveSync,
  appStore,
  modalManager,
  onCloseSettingsModal: () => settingsModal?.close?.(),
  onBackupImported: () => {
    refreshAllViewsAfterHydrate();
    googleDriveSync.scheduleAutoSync();
  }
});

appStore.subscribe((evt) => {
  if (evt === "persist") {
    googleDriveSync.scheduleAutoSync();
  }
});

onPreferredAlgChange(() => {
  googleDriveSync.scheduleAutoSync();
});

smartCube.addEventListener("savedcubeschange", (e) => {
  if (e?.detail?.cubes !== undefined) {
    googleDriveSync.scheduleAutoSync();
  }
});

if (onboardingWizard.shouldAutoOpen()) {
  onboardingWizard.open();
}

mountOfflineStatus(() => timerCtrl.getSolveState() === "idle");

const pwaInstallCtrl = createPwaInstallController({
  onToast: (msg, type, ms) => showToast(msg, type, ms)
});
pwaInstallCtrl.init();

appStore.initCrossTabSync();
window.addEventListener("pagehide", () => appStore.savePendingAppends());

(async () => {
  try {
    const idbRes = await appStore.hydrateFromIndexedDb();
    await appStore.recoverPendingAppends();
    if (idbRes?.hydrated) {
      refreshAllViewsAfterHydrate();
    }
    if (idbRes?.migrated) {
      settingsModal?.refreshStorageStatus?.();
    }
  } catch (err) {
    console.warn("IndexedDB hydration failed:", err);
  }

  if (googleDriveSync.isSignedIn() && googleDriveSync.getEffectiveClientId()) {
    void googleDriveSync.preloadGis();
    if (googleDriveSync.meta.autoSync !== false) {
      void googleDriveSync.syncNow({ reason: "startup", interactive: false });
    }
  }
})();

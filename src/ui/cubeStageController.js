// Main 3D cube display lifecycle, scramble application, camera reset, theme, and reflection facelets

import { loadScrambleDisplay } from '../cube/scrambleDisplayLoader.js';
import { applyColorsTo3DCube } from '../caseVisualizer.js';
import { applyThemeColorsToCss } from '../services/themeColors.js';
import { smartCube } from '../smartCube.js';
import { PUZZLES } from '../data/algRegistry.js';
import { cameraFor } from '../cube/algPresentation.js';

export function createCubeStageController({
  appStore,
  displayContainer,
  resetOrientationBtn = null,
  themeToggleBtn = null,
  onScrambleApplied = null,
  getStudyView = () => null,
  loadDisplay = loadScrambleDisplay
} = {}) {
  let cachedEl = null;
  let el = null;
  let mountToken = 0;
  let pendingMountPuzzle = null;
  let currentBaseDisplayScramble = "";
  let twoSidedLocked = false;
  let lockBadgeEl = null;
  let stageView = null; // { hold, cameraLongitude } of the FTO case on the stage

  function applyCameraPreset(latitude, longitude, distance = 6) {
    if (!el || !el.player) return;
    el.player.experimentalCurrentThreeJSPuzzleObject?.().then(p => {
      if (p) {
        p.quaternion.set(0, 0, 0, 1);
        p.rotation.set(0, 0, 0);
        p.scheduleRenderCallback?.();
      }
    }).catch(() => {});

    try {
      el.player.cameraLatitude = latitude;
      el.player.cameraLongitude = longitude;
      el.player.cameraDistance = distance;
    } catch {}

    try {
      if (el.player.experimentalModel?.twistySceneModel?.orbitCoordinatesRequest) {
        el.player.experimentalModel.twistySceneModel.orbitCoordinatesRequest.set("auto");
      }
    } catch {}
  }

  /** The usual angle: a corner or an edge in front for an FTO, else the front and right faces. */
  function applyHomeCamera() {
    const { latitude, longitude } = cameraFor(el?.event, stageView);
    applyCameraPreset(latitude, longitude, 6);
  }

  function updateTwoSidedLockOverlay() {
    if (!displayContainer || typeof document === "undefined") return;
    displayContainer.classList.toggle("is-twosided-locked", twoSidedLocked);
    if (twoSidedLocked) {
      if (!lockBadgeEl) {
        lockBadgeEl = document.createElement("div");
        lockBadgeEl.className = "twosided-lock-badge";
        lockBadgeEl.textContent = "2-Sided View Locked";
      }
      if (lockBadgeEl.parentNode !== displayContainer) {
        displayContainer.appendChild(lockBadgeEl);
      }
    } else if (lockBadgeEl && lockBadgeEl.parentNode) {
      lockBadgeEl.remove();
    }
  }

  function setTwoSidedCameraLock(enabled) {
    const next = Boolean(enabled);
    const changed = next !== twoSidedLocked;
    twoSidedLocked = next;
    updateTwoSidedLockOverlay();
    if (twoSidedLocked) {
      applyCameraPreset(25, 35, 6);
    } else if (changed) {
      applyHomeCamera();
    }
  }

  function applyTheme(dark = appStore.state.darkMode) {
    if (typeof document === "undefined") return;
    if (dark) {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }

    applyThemeColorsToCss(appStore?.state?.themeColors, Boolean(dark));

    if (themeToggleBtn) {
      themeToggleBtn.setAttribute("aria-label", dark ? "Switch to Light Theme" : "Switch to Dark Theme");
      themeToggleBtn.setAttribute("data-tooltip", dark ? "Switch to Light Theme" : "Switch to Dark Theme");
      themeToggleBtn.removeAttribute("title");
    }
  }

  function setDarkMode(enabled) {
    appStore.state.darkMode = Boolean(enabled);
    applyTheme(appStore.state.darkMode);
    appStore.saveSettings();
    appStore.notify("theme", { darkMode: appStore.state.darkMode });
  }

  function applyReflection() {
    if (!el || !el.player) return;
    const showReflection = appStore.state.showReflection;
    try {
      el.player.hintFacelets = showReflection ? "floating" : "none";
      el.player.experimentalCurrentThreeJSPuzzleObject?.().then(p => {
        if (p && typeof p.updateMaterialArrays === "function") {
          p.updateMaterialArrays();
          p.scheduleRenderCallback?.();
        }
        applyColorsTo3DCube(el);
      }).catch(() => {});
    } catch (err) {
      console.warn("Could not update reflection facelets:", err);
    }
    getStudyView()?.applyReflection?.();
  }

  function configureDisplayElement(targetEl, targetEvent) {
    if (!targetEl || !displayContainer) return;
    const previousEvent = targetEl.event;
    if (previousEvent !== targetEvent) {
      targetEl.event = targetEvent;
    }
    targetEl.visualization = "3D";
    if (targetEl.player) {
      targetEl.player.hintFacelets = appStore.state.showReflection ? "floating" : "none";
    }
    if (targetEl.parentNode !== displayContainer) {
      displayContainer.innerHTML = "";
      displayContainer.appendChild(targetEl);
    } else if (displayContainer.firstChild !== targetEl || displayContainer.childNodes.length > (lockBadgeEl?.parentNode === displayContainer ? 2 : 1)) {
      Array.from(displayContainer.childNodes).forEach(child => {
        if (child !== targetEl && child !== lockBadgeEl) {
          child.remove?.();
        }
      });
    }
    if (currentBaseDisplayScramble) {
      targetEl.scramble = currentBaseDisplayScramble;
      if (targetEl.player) {
        try {
          targetEl.player.pause();
          if (targetEl.player.experimentalModel?.catchUpMove) {
            targetEl.player.experimentalModel.catchUpMove.set({ move: null, amount: 0 });
          }
          targetEl.player.jumpToEnd();
        } catch {}
      }
    }
    applyReflection();
    applyColorsTo3DCube(targetEl);
    updateTwoSidedLockOverlay();
    if (twoSidedLocked) {
      applyCameraPreset(25, 35, 6);
    } else if (previousEvent !== targetEvent && [previousEvent, targetEvent].includes("fto")) {
      applyHomeCamera();
    }
  }

  function mountScrambleDisplay(puzzleId = appStore.state.currentPuzzle) {
    if (!displayContainer) return null;
    const pDef = PUZZLES[puzzleId];
    if (pDef?.isCustomEvent && (!pDef.wcaEvent || pDef.wcaEvent === "none")) {
      mountToken++;
      pendingMountPuzzle = null;
      if (el && el.parentNode === displayContainer) {
        el.remove();
      }
      displayContainer.innerHTML = "";
      el = null;
      return null;
    }

    const rawEvent = pDef?.isCustomEvent ? pDef.wcaEvent : puzzleId;
    const targetEvent = rawEvent === "333oh" ? "333" : rawEvent;

    // Fast path: reuse existing ScrambleDisplay instance across puzzle switches instead of leaking a WebGL renderer
    if (cachedEl) {
      mountToken++;
      pendingMountPuzzle = null;
      el = cachedEl;
      configureDisplayElement(el, targetEvent);
      return el;
    }

    if (pendingMountPuzzle === puzzleId) {
      return null;
    }

    const myToken = ++mountToken;
    pendingMountPuzzle = puzzleId;
    void Promise.resolve(loadDisplay()).then(SD => {
      if (!SD || myToken !== mountToken || !displayContainer) {
        if (pendingMountPuzzle === puzzleId) pendingMountPuzzle = null;
        return;
      }
      pendingMountPuzzle = null;
      if (!cachedEl) {
        cachedEl = new SD();
      }
      el = cachedEl;
      displayContainer.innerHTML = "";
      configureDisplayElement(el, targetEvent);
    }).catch(() => {
      if (pendingMountPuzzle === puzzleId) pendingMountPuzzle = null;
    });
    return el;
  }

  async function resetCubeOrientation() {
    if (!el || !el.player) return;
    if (twoSidedLocked) {
      applyCameraPreset(25, 35, 6);
    } else {
      applyHomeCamera();
    }
  }

  function clearViewRotations() {
    return resetCubeOrientation();
  }

  function applyScrambleToDisplay(scrambleString, { view = null } = {}) {
    currentBaseDisplayScramble = scrambleString || "";
    const viewChanged = view?.hold !== stageView?.hold || view?.cameraLongitude !== stageView?.cameraLongitude;
    stageView = view;
    onScrambleApplied?.(currentBaseDisplayScramble);
    if (smartCube) {
      smartCube.setScramble(currentBaseDisplayScramble, appStore.state.currentPuzzle);
    }
    if (!el) return;
    el.scramble = currentBaseDisplayScramble;
    if (el.player) {
      try {
        el.player.pause();
        if (el.player.experimentalModel?.catchUpMove) {
          el.player.experimentalModel.catchUpMove.set({ move: null, amount: 0 });
        }
        el.player.jumpToEnd();
      } catch {}
    }
    applyColorsTo3DCube(el);
    if (viewChanged && el.event === "fto" && !twoSidedLocked) applyHomeCamera();
  }

  if (resetOrientationBtn) {
    resetOrientationBtn.addEventListener("click", resetCubeOrientation);
  }
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", () => {
      setDarkMode(!appStore.state.darkMode);
    });
  }

  return {
    getDisplay: () => el,
    getBaseDisplayScramble: () => currentBaseDisplayScramble,
    setBaseDisplayScramble: (s) => { currentBaseDisplayScramble = s || ""; },
    mountScrambleDisplay,
    applyScrambleToDisplay,
    resetCubeOrientation,
    clearViewRotations,
    setTwoSidedCameraLock,
    isTwoSidedLocked: () => twoSidedLocked,
    applyReflection,
    applyTheme,
    setDarkMode
  };
}

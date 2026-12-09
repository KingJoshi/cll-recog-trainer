// Settings Modal Color & Theme Tab Controller

import {
  DEFAULT_CUBE_COLORS,
  CUBE_COLORS,
  setCustomCubeColors,
  applyCubeColorsToCss
} from '../../caseVisualizer.js';
import { sanitizeHexColor } from '../../state/appStore.js';
import {
  DEFAULT_THEME_COLORS,
  THEME_COLOR_FIELDS,
  THEME_COLOR_PRESETS,
  sanitizeThemeHex,
  sanitizeThemeColors
} from '../../services/themeColors.js';
import { escapeHtml } from '../../services/htmlUtils.js';

export const COLOR_CONFIG = [
  { key: "yellow", label: "Yellow (Top)" },
  { key: "white",  label: "White (Bottom)" },
  { key: "green",  label: "Green (Front)" },
  { key: "blue",   label: "Blue (Back)" },
  { key: "red",    label: "Red (Right)" },
  { key: "orange", label: "Orange (Left)" },
  { key: "slate",  label: "Neutral Slate (OLL/Mask)" }
];

export const COLOR_PRESETS = {
  bright: { ...DEFAULT_CUBE_COLORS },
  fluro: {
    white:  "#ffffff",
    yellow: "#ffea00",
    green:  "#00ff66",
    blue:   "#0070f3",
    red:    "#ff1744",
    orange: "#ff6600",
    slate:  "#374151"
  },
  matte: {
    white:  "#ffffff",
    yellow: "#ffd500",
    green:  "#009b48",
    blue:   "#0046ad",
    red:    "#b71234",
    orange: "#ff5800",
    slate:  "#374151"
  }
};

export function createSettingsColorTab({
  appStore,
  cubeStage,
  isModalOpen,
  setPickingColor,
  scheduleSaveSettings,
  flushSaveSettings,
  refreshActiveViews,
  scheduleRefreshActiveViews,
  renderToggles,
  onDirtyChange
} = {}) {
  const colorPickerGrid = typeof document !== "undefined" ? document.getElementById("colorPickerGrid") : null;
  const lightThemeColorGrid = typeof document !== "undefined" ? document.getElementById("lightThemeColorGrid") : null;
  const darkThemeColorGrid = typeof document !== "undefined" ? document.getElementById("darkThemeColorGrid") : null;
  const bldColorGrid = typeof document !== "undefined" ? document.getElementById("bldColorGrid") : null;
  const resetColorsBtn = typeof document !== "undefined" ? document.getElementById("resetColorsBtn") : null;
  const resetLightThemeBtn = typeof document !== "undefined" ? document.getElementById("resetLightThemeBtn") : null;
  const resetDarkThemeBtn = typeof document !== "undefined" ? document.getElementById("resetDarkThemeBtn") : null;
  const resetBldColorsBtn = typeof document !== "undefined" ? document.getElementById("resetBldColorsBtn") : null;
  const previewLightThemeBtn = typeof document !== "undefined" ? document.getElementById("previewLightThemeBtn") : null;
  const previewDarkThemeBtn = typeof document !== "undefined" ? document.getElementById("previewDarkThemeBtn") : null;
  const colorSubtabBtns = typeof document !== "undefined" ? Array.from(document.querySelectorAll("[data-color-subtab]")) : [];
  const colorWidgets = typeof document !== "undefined" ? Array.from(document.querySelectorAll("[data-color-widget]")) : [];

  let activeColorSubtab = appStore?.state?.darkMode ? "dark" : "light";

  function setActiveColorSubtab(subtabId = "light") {
    const valid = ["light", "dark", "cube", "bld"];
    activeColorSubtab = valid.includes(subtabId) ? subtabId : "light";
    colorSubtabBtns.forEach(btn => {
      const active = btn.dataset.colorSubtab === activeColorSubtab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    colorWidgets.forEach(widget => {
      widget.hidden = widget.dataset.colorWidget !== activeColorSubtab;
    });
  }

  function getActiveColorSubtab() {
    return activeColorSubtab;
  }

  function syncThemePreviewButtons() {
    const isDark = Boolean(appStore?.state?.darkMode);
    if (previewLightThemeBtn) {
      previewLightThemeBtn.classList.toggle("is-active", !isDark);
      previewLightThemeBtn.setAttribute("aria-pressed", String(!isDark));
      previewLightThemeBtn.textContent = !isDark ? "Active Theme" : "Switch to Light";
    }
    if (previewDarkThemeBtn) {
      previewDarkThemeBtn.classList.toggle("is-active", isDark);
      previewDarkThemeBtn.setAttribute("aria-pressed", String(isDark));
      previewDarkThemeBtn.textContent = isDark ? "Active Theme" : "Switch to Dark";
    }
  }

  function paletteMatches(currentMap, targetMap) {
    if (!currentMap || !targetMap) return false;
    return Object.entries(targetMap).every(([k, v]) => sanitizeThemeHex(currentMap[k]) === sanitizeThemeHex(v));
  }

  function syncColorPresetStates({ force = false } = {}) {
    if (typeof document === "undefined") return;
    if (!force && !isModalOpen()) {
      onDirtyChange?.(true);
      return;
    }
    document.querySelectorAll("[data-preset]").forEach(btn => {
      const preset = COLOR_PRESETS[btn.dataset.preset];
      const match = paletteMatches(CUBE_COLORS, preset);
      btn.classList.toggle("active", match);
      btn.setAttribute("aria-pressed", String(match));
    });
    const currentTheme = sanitizeThemeColors(appStore?.state?.themeColors);
    document.querySelectorAll("[data-theme-preset]").forEach(btn => {
      const [section, presetKey] = String(btn.dataset.themePreset || "").split(":");
      const preset = THEME_COLOR_PRESETS[section]?.[presetKey];
      const match = paletteMatches(currentTheme[section], preset);
      btn.classList.toggle("active", match);
      btn.setAttribute("aria-pressed", String(match));
    });
  }

  function renderColorWidgetGrid(gridEl, fields, getHex, onLiveChange, { refreshViews = false } = {}) {
    if (!gridEl) return;
    gridEl.innerHTML = fields.map(item => {
      const val = sanitizeThemeHex(getHex(item.key)) || "#ffffff";
      return `
        <div class="color-picker-row" data-color-key="${item.key}">
          <span class="color-picker-swatch" style="background: ${val};" data-swatch="${item.key}"></span>
          <span class="color-picker-label">${escapeHtml(item.label)}</span>
          <input type="color" class="color-picker-input-native" value="${val}" data-native-key="${item.key}" aria-label="Pick ${escapeHtml(item.label)}">
          <input type="text" class="color-picker-input-hex" value="${val.toUpperCase()}" maxlength="7" data-hex-key="${item.key}" aria-label="Hex for ${escapeHtml(item.label)}">
        </div>
      `;
    }).join("");

    gridEl.querySelectorAll(".color-picker-row").forEach(row => {
      const key = row.dataset.colorKey;
      const nativeInput = row.querySelector(".color-picker-input-native");
      const hexInput = row.querySelector(".color-picker-input-hex");
      const swatch = row.querySelector(".color-picker-swatch");

      const applyColor = (rawHex, { commit = false } = {}) => {
        const clean = sanitizeThemeHex(rawHex);
        if (!clean) return false;
        onLiveChange(key, clean);
        if (swatch) swatch.style.background = clean;
        if (nativeInput) nativeInput.value = clean;
        if (hexInput && document.activeElement !== hexInput) {
          hexInput.value = clean.toUpperCase();
        }
        syncColorPresetStates();
        if (commit) {
          if (hexInput) hexInput.value = clean.toUpperCase();
          flushSaveSettings({ force: true });
          if (refreshViews) refreshActiveViews();
        } else {
          scheduleSaveSettings();
          if (refreshViews) scheduleRefreshActiveViews();
        }
        return true;
      };

      swatch?.addEventListener("click", () => {
        setPickingColor(true);
        if (typeof nativeInput?.showPicker === "function") {
          try { nativeInput.showPicker(); return; } catch {}
        }
        nativeInput?.click();
      });

      const scheduleBlurClose = () => {
        setTimeout(() => {
          const active = document.activeElement;
          if (active !== nativeInput && active !== hexInput) setPickingColor(false);
        }, 120);
      };

      if (nativeInput) {
        nativeInput.addEventListener("focus", () => setPickingColor(true));
        nativeInput.addEventListener("click", () => setPickingColor(true));
        nativeInput.addEventListener("input", (e) => { setPickingColor(true); applyColor(e.target.value, { commit: false }); });
        nativeInput.addEventListener("change", (e) => { applyColor(e.target.value, { commit: true }); setPickingColor(false); });
        nativeInput.addEventListener("cancel", () => setPickingColor(false));
        nativeInput.addEventListener("close", () => setPickingColor(false));
        nativeInput.addEventListener("blur", scheduleBlurClose);
      }

      if (hexInput) {
        hexInput.addEventListener("focus", () => { setPickingColor(true); hexInput.select(); });
        hexInput.addEventListener("input", (e) => {
          let val = e.target.value.trim();
          if (!val.startsWith("#") && /^[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?$/.test(val)) val = "#" + val;
          if (sanitizeThemeHex(val)) applyColor(val, { commit: false });
        });
        hexInput.addEventListener("change", (e) => {
          let val = e.target.value.trim();
          if (!val.startsWith("#")) val = "#" + val;
          if (!applyColor(val, { commit: true })) {
            const fallback = sanitizeThemeHex(getHex(key)) || "#ffffff";
            hexInput.value = fallback.toUpperCase();
          }
          setPickingColor(false);
        });
        hexInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === "Escape") hexInput.blur();
        });
        hexInput.addEventListener("blur", scheduleBlurClose);
      }
    });
  }

  function renderThemeSectionWidget(section, gridEl) {
    const fields = THEME_COLOR_FIELDS[section];
    if (!gridEl || !fields) return;
    renderColorWidgetGrid(
      gridEl,
      fields,
      (key) => appStore?.state?.themeColors?.[section]?.[key] || DEFAULT_THEME_COLORS[section][key],
      (key, clean) => appStore?.setThemeColors?.(section, { [key]: clean }, { save: false }),
      { refreshViews: false }
    );
  }

  function renderCubeColorsWidget() {
    renderColorWidgetGrid(
      colorPickerGrid,
      COLOR_CONFIG,
      (key) => sanitizeHexColor(CUBE_COLORS[key]) || DEFAULT_CUBE_COLORS[key] || "#ffffff",
      (key, clean) => {
        setCustomCubeColors({ [key]: clean });
        applyCubeColorsToCss(CUBE_COLORS);
      },
      { refreshViews: true }
    );
  }

  function renderColorPickers({ force = false } = {}) {
    if (!force && !isModalOpen()) {
      onDirtyChange?.(true);
      return;
    }
    onDirtyChange?.(false);
    renderThemeSectionWidget("light", lightThemeColorGrid);
    renderThemeSectionWidget("dark", darkThemeColorGrid);
    renderCubeColorsWidget();
    renderThemeSectionWidget("bld", bldColorGrid);
    syncThemePreviewButtons();
    syncColorPresetStates({ force: true });
  }

  if (typeof document !== "undefined") {
    const sectionGrids = {
      light: lightThemeColorGrid,
      dark: darkThemeColorGrid,
      bld: bldColorGrid
    };

    document.querySelectorAll(".settings-presets-row [data-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        setPickingColor(false);
        const preset = COLOR_PRESETS[btn.dataset.preset];
        if (preset) {
          setCustomCubeColors(preset);
          applyCubeColorsToCss(CUBE_COLORS);
          renderCubeColorsWidget();
          syncColorPresetStates();
          flushSaveSettings({ force: true });
          refreshActiveViews();
        }
      });
    });

    document.querySelectorAll(".settings-presets-row [data-theme-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        setPickingColor(false);
        const [section, presetKey] = String(btn.dataset.themePreset || "").split(":");
        const preset = THEME_COLOR_PRESETS[section]?.[presetKey];
        if (!preset) return;
        appStore?.setThemeColors?.(section, preset, { save: true });
        renderThemeSectionWidget(section, sectionGrids[section]);
        syncColorPresetStates();
      });
    });

    previewLightThemeBtn?.addEventListener("click", () => {
      cubeStage?.setDarkMode?.(false);
      renderToggles();
    });
    previewDarkThemeBtn?.addEventListener("click", () => {
      cubeStage?.setDarkMode?.(true);
      renderToggles();
    });
  }

  resetColorsBtn?.addEventListener("click", () => {
    setPickingColor(false);
    setCustomCubeColors(DEFAULT_CUBE_COLORS);
    applyCubeColorsToCss(DEFAULT_CUBE_COLORS);
    renderCubeColorsWidget();
    syncColorPresetStates();
    flushSaveSettings({ force: true });
    refreshActiveViews();
  });

  const bindSectionReset = (btn, section, gridEl) => {
    btn?.addEventListener("click", () => {
      setPickingColor(false);
      appStore?.resetThemeColors?.(section);
      renderThemeSectionWidget(section, gridEl);
      syncColorPresetStates();
    });
  };
  bindSectionReset(resetLightThemeBtn, "light", lightThemeColorGrid);
  bindSectionReset(resetDarkThemeBtn, "dark", darkThemeColorGrid);
  bindSectionReset(resetBldColorsBtn, "bld", bldColorGrid);

  colorSubtabBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const subtab = btn.dataset.colorSubtab;
      if (subtab) setActiveColorSubtab(subtab);
    });
  });

  return {
    setActiveColorSubtab,
    getActiveColorSubtab,
    syncThemePreviewButtons,
    syncColorPresetStates,
    renderColorPickers
  };
}

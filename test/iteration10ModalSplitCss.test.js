import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("main.js lazy-splits heavy modals, simulator, and replay viewer and vite configures PWA ignores", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const mainSrc = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  const viteCfgSrc = fs.readFileSync(path.join(root, "vite.config.js"), "utf8");

  for (const lazyTarget of [
    "./replayView.js",
    "./features/simulator/simulatorController.js",
    "./features/modals/settingsModal.js",
    "./features/modals/shortcutsModal.js",
    "./features/modals/solveDetailModal.js",
    "./features/modals/quickSimModal.js"
  ]) {
    assert.equal(
      new RegExp(`^import\\s+.*${lazyTarget.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m").test(mainSrc),
      false,
      `Expected no top-level static import for ${lazyTarget} in main.js`
    );
  }

  for (const expectedPattern of [
    "**/settingsModal-*.js",
    "**/shortcutsModal-*.js",
    "**/solveDetailModal-*.js",
    "**/quickSimModal-*.js",
    "**/simulatorController-*.js",
    "**/replayView-*.js",
    "**/solverWorker-*.js",
    "**/crossSolver-*.js",
    "**/layerSolver-*.js"
  ]) {
    assert.ok(viteCfgSrc.includes(expectedPattern), `Missing globIgnores pattern: ${expectedPattern}`);
  }
});

test("dead CSS selectors pruned stay absent across stylesheets", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const solveCss = fs.readFileSync(path.join(root, "src/styles/features/solve.css"), "utf8");
  const btCss = fs.readFileSync(path.join(root, "src/styles/features/bluetooth.css"), "utf8");
  const badgesCss = fs.readFileSync(path.join(root, "src/styles/components/badges.css"), "utf8");

  for (const deadSel of [
    ".solve-summary",
    ".last-solve-cfop-strip",
    ".log-page-size-select",
    ".solve-modal-cfop-table",
    ".cfop-step-recon-cell"
  ]) {
    assert.equal(solveCss.includes(deadSel), false, `Expected ${deadSel} pruned from solve.css`);
  }
  for (const deadSel of [".help-modal-body", ".bt-saved-cube-mac", ".about-links-row"]) {
    assert.equal(btCss.includes(deadSel), false, `Expected ${deadSel} pruned from bluetooth.css`);
  }
  for (const deadSel of [".ov-tag-badge", ".case-tag-select", ".btn-page-size-chip"]) {
    assert.equal(badgesCss.includes(deadSel), false, `Expected ${deadSel} pruned from badges.css`);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ensureQuickSimModalDom } from "../src/features/modals/quickSimModal.js";
import { ensureCustomLabelModalDom } from "../src/features/modals/customLabelModal.js";
import { ensureOnboardingModalDom } from "../src/features/onboarding/onboardingWizard.js";

const root = path.resolve(import.meta.dirname, "..");

function createFakeDom(idCheckMap) {
  const appended = [];
  const byId = new Map();
  return {
    appended,
    byId,
    doc: {
      body: {
        appendChild(node) {
          appended.push(node);
          const idMatch = String(node.innerHTML || "").match(/id="([^"]+)"/) || (node.id ? [null, node.id] : null);
          if (idMatch?.[1]) byId.set(idMatch[1], node);
          for (const expectedId of idCheckMap) {
            if (!byId.has(expectedId) && String(node.innerHTML || "").includes(`id="${expectedId}"`)) {
              byId.set(expectedId, { id: expectedId });
            }
          }
        }
      },
      createElement() {
        const el = {
          _html: "",
          firstElementChild: null
        };
        Object.defineProperty(el, "innerHTML", {
          get() { return this._html; },
          set(val) {
            this._html = val;
            const idMatch = val.match(/id="([^"]+)"/);
            el.firstElementChild = {
              id: idMatch?.[1] || "",
              innerHTML: val
            };
          }
        });
        return el;
      },
      getElementById(id) {
        return byId.get(id) || null;
      }
    }
  };
}

test("index.html no longer statically embeds #quickSimModal, #customLabelModal, or #onboardingModal", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.equal(html.includes('id="quickSimModal"'), false);
  assert.equal(html.includes('id="customLabelModal"'), false);
  assert.equal(html.includes('id="onboardingModal"'), false);
});

test("lazy modal DOM helpers are SSR-safe, mount expected child IDs, and are idempotent", () => {
  assert.equal(ensureQuickSimModalDom(null), null);
  assert.equal(ensureCustomLabelModalDom(null), null);
  assert.equal(ensureOnboardingModalDom(null), null);

  const quickFake = createFakeDom(["quickSimModal", "quickSim3dWrap", "quickSimBtnPlay"]);
  const q1 = ensureQuickSimModalDom(quickFake.doc);
  const q2 = ensureQuickSimModalDom(quickFake.doc);
  assert.ok(q1 && q1 === q2);
  assert.equal(quickFake.appended.length, 1);
  assert.ok(quickFake.byId.get("quickSim3dWrap"));
  assert.ok(quickFake.byId.get("quickSimBtnPlay"));

  const labelFake = createFakeDom(["customLabelModal", "customLabelInput", "customLabelSaveBtn"]);
  const l1 = ensureCustomLabelModalDom(labelFake.doc);
  const l2 = ensureCustomLabelModalDom(labelFake.doc);
  assert.ok(l1 && l1 === l2);
  assert.equal(labelFake.appended.length, 1);
  assert.ok(labelFake.byId.get("customLabelInput"));

  const onboardFake = createFakeDom(["onboardingModal", "onboardingBody", "onboardingNextBtn"]);
  const o1 = ensureOnboardingModalDom(onboardFake.doc);
  const o2 = ensureOnboardingModalDom(onboardFake.doc);
  assert.ok(o1 && o1 === o2);
  assert.equal(onboardFake.appended.length, 1);
  assert.ok(onboardFake.byId.get("onboardingBody"));
});

test("feature stylesheets are split out of index.css and dynamically loaded by main.js lazy proxies", () => {
  const indexCss = fs.readFileSync(path.join(root, "src/styles/index.css"), "utf8");
  const mainSrc = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  const viteCfg = fs.readFileSync(path.join(root, "vite.config.js"), "utf8");

  assert.match(indexCss, /@layer reset, tokens, base, layout, components, features, utilities;/);
  assert.ok(indexCss.includes("@import './features/quickToggles.css';"));

  const splitSheets = [
    "firstLayerExplorer.css",
    "settings.css",
    "simulate.css",
    "replay.css",
    "quickSim.css",
    "onboarding.css"
  ];
  for (const sheet of splitSheets) {
    assert.equal(indexCss.includes(sheet), false, `${sheet} must not be imported eagerly in index.css`);
    assert.ok(mainSrc.includes(`./styles/features/${sheet}`), `${sheet} must be dynamically imported in main.js`);
    const baseName = sheet.replace(/\.css$/, "");
    assert.ok(viteCfg.includes(`**/${baseName}-*.css`), `vite.config.js should exclude lazy ${sheet} from precache`);
  }

  assert.match(viteCfg, /urlPattern:\s*\/\\\/assets\\\/\.\*\\\.\(\?:js\|css\)\$\//);
});

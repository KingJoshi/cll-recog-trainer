import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { SolveReplayViewer, ensureReplayModalDom } from "../src/replayView.js";

test("index.html no longer statically embeds #solveReplayModal and replayView mounts it lazily", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const mainSrc = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  const viteCfgSrc = fs.readFileSync(path.join(root, "vite.config.js"), "utf8");

  assert.equal(html.includes('id="solveReplayModal"'), false, "#solveReplayModal must be lazy-mounted by replayView.js");
  assert.equal(/^import\s+.*customLabelModal\.js/m.test(mainSrc), false, "customLabelModal must be lazy-loaded in main.js");
  assert.ok(!viteCfgSrc.includes("**/customLabelModal-*.js"));

  // Simulate lazy DOM injection via ensureReplayModalDom + SolveReplayViewer.init
  const appended = [];
  const byId = new Map();
  const fakeModalNode = { id: "solveReplayModal", hidden: true, addEventListener() {} };
  const fakeDoc = {
    body: {
      appendChild(n) {
        appended.push(n);
        if (n?.id) byId.set(n.id, n);
      }
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
    createElement() {
      let markup = "";
      return {
        get innerHTML() { return markup; },
        set innerHTML(v) { markup = String(v); },
        get firstElementChild() {
          if (markup.includes('id="solveReplayModal"')) return fakeModalNode;
          return null;
        }
      };
    },
    querySelectorAll: () => []
  };

  const mounted = ensureReplayModalDom(fakeDoc);
  assert.equal(mounted, fakeModalNode);
  assert.equal(appended.length, 1);

  // Calling again does not append a duplicate modal
  ensureReplayModalDom(fakeDoc);
  assert.equal(appended.length, 1);

  const prevDoc = globalThis.document;
  globalThis.document = fakeDoc;
  try {
    const viewer = new SolveReplayViewer();
    viewer.init({}, () => {}, null, {});
    assert.equal(viewer.modal, fakeModalNode);
  } finally {
    globalThis.document = prevDoc;
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createLazyViewProxy } from "../src/ui/lazyViewProxy.js";

test("passive methods and sync fallbacks never trigger lazy load when unloaded", async () => {
  let loadCalls = 0;
  const proxy = createLazyViewProxy({
    load: async () => {
      loadCalls += 1;
      return {};
    },
    passiveMethods: ["deactivate", "applyReflection"],
    syncFallbacks: { activeDisplay3d: null, sprintRunning: false },
    syncMethodFallbacks: { onKeyDown: () => false, shouldAutoOpen: () => false }
  });

  assert.equal(proxy.__isLazyLoaded, false);
  assert.equal(proxy.deactivate(), undefined);
  assert.equal(proxy.applyReflection(), undefined);
  assert.equal(proxy.activeDisplay3d, null);
  assert.equal(proxy.sprintRunning, false);
  assert.equal(proxy.onKeyDown({ code: "Space" }), false);
  assert.equal(proxy.shouldAutoOpen(), false);
  assert.equal(await Promise.resolve(proxy), proxy);
  assert.equal(loadCalls, 0);
});

test("concurrent queued calls load once, apply pending props, and execute in FIFO order", async () => {
  let loadCalls = 0;
  const log = [];
  let releaseLoad;
  const loadBarrier = new Promise((r) => { releaseLoad = r; });

  const realObj = {
    currentView: "grid",
    activeDisplay3d: { id: "cube3d" },
    setTrack(puzzle, track) {
      log.push(`setTrack:${puzzle}:${track}:${this.currentView}`);
      return `${puzzle}/${track}`;
    },
    render() {
      log.push(`render:${this.currentView}`);
      return "rendered";
    },
    onKeyDown(e) {
      log.push(`key:${e.code}`);
      return true;
    },
    deactivate() {
      log.push("deactivate");
    }
  };

  const proxy = createLazyViewProxy({
    load: async () => {
      loadCalls += 1;
      await loadBarrier;
      return realObj;
    },
    passiveMethods: ["deactivate"],
    syncFallbacks: { activeDisplay3d: null },
    syncMethodFallbacks: { onKeyDown: () => false }
  });

  proxy.currentView = "hybrid";
  assert.equal(proxy.currentView, "hybrid");

  const p1 = proxy.setTrack("222", "cll");
  const p2 = proxy.render();
  // Calling passive deactivate while load is in-flight queues it behind active calls
  proxy.deactivate();

  assert.equal(loadCalls, 1);
  assert.equal(proxy.__isLazyLoaded, false);

  releaseLoad();
  const [r1, r2] = await Promise.all([p1, p2]);

  assert.equal(loadCalls, 1);
  assert.equal(proxy.__isLazyLoaded, true);
  assert.equal(r1, "222/cll");
  assert.equal(r2, "rendered");
  assert.deepEqual(log, ["setTrack:222:cll:hybrid", "render:hybrid", "deactivate"]);

  // After load, reads and sync methods delegate directly to live instance
  assert.deepEqual(proxy.activeDisplay3d, { id: "cube3d" });
  assert.equal(proxy.onKeyDown({ code: "Enter" }), true);
  assert.deepEqual(log, ["setTrack:222:cll:hybrid", "render:hybrid", "deactivate", "key:Enter"]);
});

test("failed lazy load rejects pending callers cleanly and allows retry", async () => {
  let attempt = 0;
  const proxy = createLazyViewProxy({
    load: async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("network flake");
      return { ping: () => "pong" };
    }
  });

  await assert.rejects(() => proxy.ping(), /network flake/);
  assert.equal(proxy.__isLazyLoaded, false);
  const res = await proxy.ping();
  assert.equal(res, "pong");
  assert.equal(proxy.__isLazyLoaded, true);
});

test("entry modules stay free of eager imports for split chunks and vite configures PWA ignores + runtime cache", async () => {
  const root = path.resolve(import.meta.dirname, "..");
  const mainSrc = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
  const smartCubeSrc = fs.readFileSync(path.join(root, "src/smartCube.js"), "utf8");
  const cloudSyncSrc = fs.readFileSync(path.join(root, "src/features/sync/cloudSyncController.js"), "utf8");
  const viteCfgSrc = fs.readFileSync(path.join(root, "vite.config.js"), "utf8");

  const cloudSyncHeader = cloudSyncSrc.slice(0, cloudSyncSrc.indexOf("export function"));
  assert.doesNotMatch(smartCubeSrc, /^import\s+.*from\s+['"]cubing\/bluetooth['"]/m);
  assert.equal(cloudSyncHeader.includes("cstimerImport.js"), false);
  assert.equal(cloudSyncHeader.includes("cubeastImport.js"), false);
  for (const eagerTarget of [
    "./studyView.js",
    "./practiceView.js",
    "./features/practice/algDrillView.js",
    "./features/onboarding/onboardingWizard.js",
    "./features/study/notationTutorialView.js"
  ]) {
    assert.equal(
      new RegExp(`^import\\s+.*${eagerTarget.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m").test(mainSrc),
      false,
      `Expected no top-level static import for ${eagerTarget} in main.js`
    );
  }

  for (const expectedPattern of [
    "**/twips*.js",
    "**/studyView-*.js",
    "**/practiceView-*.js",
    "**/algDrillView-*.js",
    "**/cubing-bluetooth-*.js",
    "**/smartcube-bluetooth-*.js",
    "**/cstimerImport-*.js",
    "**/cubeastImport-*.js"
  ]) {
    assert.ok(viteCfgSrc.includes(expectedPattern), `Missing globIgnores pattern: ${expectedPattern}`);
  }
  assert.ok(viteCfgSrc.includes("runtimeCaching"));
  assert.ok(viteCfgSrc.includes("CacheFirst"));
});

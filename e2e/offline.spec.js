import { test as base, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { disableInspection, start, storedSolves } from "./helpers.js";

const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };

// Give every release different HTML and a matching Workbox cache revision.
// A controller change alone doesn't prove the user got the new page.
async function serveReleases() {
  const root = resolve("dist");
  let version = 1;
  let download, stale, silent;
  const page = async release => (await readFile(resolve(root, "index.html"), "utf8")).replace("<html ", `<html data-release="${release}" `);
  const server = createServer(async (req, res) => {
    try {
      // A release can be published while this answer is being prepared.
      const release = version;
      const path = new URL(req.url, "http://localhost").pathname;
      if (path === "/index.html" && download) await download;
      if (path === "/sw.js" && silent) return;
      const file = resolve(root, path === "/" ? "index.html" : path.slice(1));
      if (!file.startsWith(root + sep)) throw new Error("invalid path");
      let data = await readFile(file);
      if (path === "/" || path === "/index.html") {
        data = await page(stale ? release - 1 : release);
      }
      if (path === "/sw.js") {
        const hash = createHash("sha256").update(await page(release)).digest("base64");
        data = data.toString().replace(/"index.html",revision:"(\w+)",integrity:"[^"]+"/,
          `"index.html",revision:"v${release}-$1",integrity:"sha256-${hash}"`);
      }
      res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  const listen = port => new Promise(done => server.listen(port, "127.0.0.1", done));
  const stop = () => new Promise(done => {
    server.close(done);
    server.closeAllConnections();
  });
  await listen(0);
  const port = server.address().port;
  return {
    url: "http://127.0.0.1:" + port,
    // stale: the page is still the old one, as in the middle of a deployment.
    // silent: a check for updates gets no answer.
    publish: async (options = {}) => {
      ({ delay: download, stale, silent } = options);
      version++;
      if (!server.listening) await listen(port);
    },
    settle: () => { stale = silent = false; },
    stop: () => server.listening && stop()
  };
}

const test = base.extend({
  releases: async ({ page }, use) => {
    const releases = await serveReleases();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    try {
      await page.goto(releases.url);
      await expect(page.locator("#offlineReady")).toContainText("Ready offline");
      await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
      await expect(page.locator("#appUpdateBanner")).toBeHidden();
      await use(releases);
      expect(errors).toEqual([]);
    } finally {
      await releases.stop();
    }
  }
});

const online = page => page.evaluate(() => window.dispatchEvent(new Event("online")));
const expectRelease = (page, version) => expect(page.locator("html")).toHaveAttribute("data-release", String(version));

// Browser offline emulation can leave the service worker online. Close the
// origin completely, with no HTTP cache available to mask a missing asset.
test("first install and worker update both support cold offline routes and exact times", async ({ page, releases }) => {
  test.setTimeout(60000);
  for (let version = 1; version <= 2; version++) {
    if (version === 2) {
      await releases.publish();
      await online(page);
      await page.click("#applyAppUpdate");
      await expectRelease(page, 2);
      await expect(page.locator("#offlineReady")).toContainText("Ready offline");
      await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
    }
    await releases.stop();
    await page.reload();
    await expectRelease(page, version);
    await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
    await expect(page.locator("#display-container scramble-display")).toBeVisible();
    await page.click("#settingsBtn");
    await page.click('[data-settings-tab="sync"]');
    await expect(page.locator("#offlineReady")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.click('[data-mode="study"]');
    await page.selectOption("#puzzleSelect", "222");
    await expect(page.locator("#studyViewContainer")).not.toBeEmpty();
    await page.click('[data-mode="practice"]');
    await expect(page.locator("#practiceViewContainer")).not.toBeEmpty();
    await page.click('[data-train-submode="alg-drill"]');
    await expect(page.locator("#algDrillContainer")).not.toBeEmpty();
    await page.click('[data-train-submode="recog"]');
    await page.click('[data-mode="solve"]');
    await page.selectOption("#puzzleSelect", "333");
    await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
    await disableInspection(page);
    await start(page);
    await page.keyboard.press("Space");
    await expect.poll(async () => (await storedSolves(page)).length).toBe(version);
    const result = (await storedSolves(page)).at(-1);
    await page.reload();
    await expect(page.locator("#solveSessionSelect option:checked")).toContainText("(" + version + ")");
    await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
    expect((await storedSolves(page)).at(-1)).toMatchObject({ ms: result.ms, uid: result.uid });
  }
});

test("a fresh visit or refresh automatically picks up a release once", async ({ page, releases }) => {
  await releases.publish();
  await page.reload();
  await expectRelease(page, 2);
  await expect(page.getByText("Cubing.cc updated", { exact: true })).toBeVisible();
  await expect(page.locator("#appUpdateBanner")).toBeHidden();
  await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);

  await releases.publish();
  await page.goto(releases.url);
  await expectRelease(page, 3);
  await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
  await expect(page.locator("#offlineReady")).toContainText("Ready offline");
  await expect(page.locator("#appUpdateBanner")).toBeHidden();
});

test("an older installation can refresh into the updater and later releases wait for consent", async ({ page, releases }) => {
  await page.evaluate(async () => {
    const name = (await caches.keys()).find(key => key.startsWith("workbox-precache"));
    const cache = await caches.open(name);
    await cache.put("/registerSW.js?__WB_REVISION__=old", new Response("legacy registration"));
  });
  await releases.publish();
  await online(page);
  await expect(page.locator("#applyAppUpdate")).toHaveText("Reload now");
  await expectRelease(page, 1);
  await page.reload();
  await expectRelease(page, 2);
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  expect(await page.evaluate(async () => !!await caches.match("/registerSW.js", { ignoreSearch: true }))).toBe(false);
  await releases.publish();
  await online(page);
  await expect(page.locator("#applyAppUpdate")).toBeVisible();
  await expect(page.locator("#applyAppUpdate")).toHaveText("Update now");
  await expectRelease(page, 2);
});

test("using the app during a slow startup check cancels automatic restart until refresh", async ({ page, releases }) => {
  const download = Promise.withResolvers();
  try {
    await releases.publish({ delay: download.promise });
    await page.reload();
    await expect(page.locator("#appUpdateStatus")).toContainText("Downloading");
    await page.click("#themeToggleBtn");
  } finally {
    download.resolve();
  }
  await expect(page.locator("#applyAppUpdate")).toBeVisible();
  await expectRelease(page, 1);
  await page.click("#deferAppUpdate");
  await page.reload();
  await expectRelease(page, 2);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("a solve starting during activation cancels the requested reload", async ({ page, releases }) => {
  await disableInspection(page);
  await releases.publish();
  await online(page);
  await expect(page.locator("#applyAppUpdate")).toBeVisible();
  // Hold the activation message so the race is repeatable even on fast devices.
  await page.evaluate(() => {
    const send = ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage = function (data, ...args) {
      if (data?.type !== "SKIP_WAITING") return send.call(this, data, ...args);
      window.activateUpdate = () => send.call(this, data, ...args);
    };
  });
  await page.click("#applyAppUpdate");
  await page.waitForFunction(() => !!window.activateUpdate);
  await start(page);
  await page.evaluate(() => window.activateUpdate());
  await expect(page.locator("#applyAppUpdate")).toHaveText("Reload now");
  await expectRelease(page, 1);
  await expect(page.locator("#solveOverlay")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.locator("#applyAppUpdate")).toBeVisible();
  await page.click("#applyAppUpdate");
  await expectRelease(page, 2);
  await expect(page.locator("#solveSessionSelect option:checked")).toContainText("(1)");
});

test("About shows the running version offline and checks for a new release on open", async ({ page, releases }) => {
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  await page.click("#settingsBtn");
  const about = page.locator('[data-settings-tab="about"]');
  await expect(page.locator(".settings-nav [role=tab]").last()).toHaveText(/About/);
  await about.click();
  await expect(page.locator("#appVersion")).toBeVisible();
  await expect(page.locator("#appVersion")).toHaveText(pkg.version);
  await expect(page.locator("#appBuild")).toHaveText(/^([0-9a-f]{7}|local)$/);
  await expect(page.locator("#appUpdateStatus")).toHaveText("Cubing.cc is up to date.");
  await expect(page.locator("#appLastChecked")).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.locator("#appUpdateStatus")).toContainText("Go online");
  await expect(page.locator("#appLastChecked")).toBeHidden();
  await expect(page.locator("#checkAppUpdate")).toBeDisabled();
  await expect(page.locator("#appVersion")).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  await page.evaluate(() => {
    const update = ServiceWorkerRegistration.prototype.update;
    ServiceWorkerRegistration.prototype.update = async function () {
      ServiceWorkerRegistration.prototype.update = update;
      throw new Error("Server unreachable");
    };
  });
  await page.click("#checkAppUpdate");
  await expect(page.locator("#appUpdateStatus")).toContainText("Couldn’t check");
  await expect(page.locator("#appLastChecked")).toBeHidden();
  await expect(page.locator("#checkAppUpdate")).toBeEnabled();
  await page.click('[data-settings-tab="experimental"]');
  await releases.publish();
  await about.click();
  await expect(page.locator("#appUpdateStatus")).toHaveText("Update available");
  await expect(page.locator("#checkAppUpdate")).toHaveText("Update now");
  await expectRelease(page, 1);
});

test("a manual check in About waits for an in-progress import before updating", async ({ page, releases }) => {
  await page.click("#settingsBtn");
  await page.click('[data-settings-tab="about"]');
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  await releases.publish();
  await page.click("#checkAppUpdate");
  await expect(page.locator("#checkAppUpdate")).toHaveText("Update now");
  await expect(page.locator("#appUpdateBanner")).toBeHidden();
  await page.evaluate(() => {
    File.prototype.text = () => new Promise(resolve => {
      window.finishReading = () => resolve("{}");
    });
  });
  await page.setInputFiles("#cloudSyncImportInput", { name: "test.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.locator("#checkAppUpdate")).toBeDisabled();
  await expect(page.locator("#appUpdateStatus")).toContainText("import");
  await page.evaluate(() => window.finishReading());
  await expect(page.locator("#checkAppUpdate")).toBeEnabled();
  await page.click("#checkAppUpdate");
  await expectRelease(page, 2);
});

test("another tab can update without interrupting a solve or losing its time", async ({ page, releases }) => {
  const peer = await page.context().newPage();
  await peer.goto(releases.url);
  await expect(peer.locator("#appUpdateStatus")).toContainText("up to date");
  await disableInspection(page);
  await start(page);
  await releases.publish();
  await online(peer);
  await expect(peer.locator("#appUpdateMessage")).toHaveText("Update available");
  await peer.click("#applyAppUpdate");
  await expectRelease(peer, 2);
  await expectRelease(page, 1);
  await expect(page.locator("#solveOverlay")).toBeVisible();
  await expect(page.locator("#appUpdateBanner")).toBeHidden();
  await page.keyboard.press("Space");
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  const solve = (await storedSolves(page))[0];
  await expect(page.locator("#applyAppUpdate")).toHaveText("Reload now");
  await page.click("#applyAppUpdate");
  await expectRelease(page, 2);
  await expect(page.locator("#solveSessionSelect option:checked")).toContainText("(1)");
  expect((await storedSolves(page))[0]).toMatchObject({ uid: solve.uid, ms: solve.ms });
});

test("mobile drills defer the prompt and Later keeps the update in Settings", async ({ page, releases }, info) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.selectOption("#puzzleSelect", "222");
  await page.click('[data-mode="practice"]');
  await page.click('[data-train-submode="alg-drill"]');
  await page.click("#algDrillManualBtn");
  await expect(page.locator("#algDrillManualBtn")).toHaveText("Finish rep");
  await releases.publish();
  await online(page);
  await expect(page.locator("#appUpdateStatus")).toContainText("Finish training");
  await expect(page.locator("#appUpdateBanner")).toBeHidden();
  await page.click("#algDrillManualBtn");
  await expect(page.locator("#applyAppUpdate")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("update-prompt.png") });
  await page.click("#deferAppUpdate");
  await expect(page.locator("#appUpdateBanner")).toBeHidden();
  await page.click("#settingsBtn");
  await expect(page.locator("#settingsCategory option").last()).toHaveText("About");
  await page.selectOption("#settingsCategory", "about");
  await expect(page.locator("#appVersion")).toBeInViewport();
  await expect(page.locator("#checkAppUpdate")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#checkAppUpdate")).toHaveText("Update now");
  await page.click("#checkAppUpdate");
  await expectRelease(page, 2);
});

test("a mix of old and new files is not installed and the next check recovers", async ({ page, releases }) => {
  await releases.publish({ stale: true });
  await online(page);
  await expect(page.locator("#appUpdateStatus")).toHaveText("Update download failed. Try again.");
  await expect(page.locator("#appUpdateBanner")).toBeHidden();
  await page.reload();
  await expectRelease(page, 1);
  await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
  await expect(page.locator("#appUpdateStatus")).toHaveText("Update download failed. Try again.");
  releases.settle();
  await online(page);
  await page.click("#applyAppUpdate");
  await expectRelease(page, 2);
});

test("a check without an answer ends and can be repeated", async ({ page, releases }) => {
  test.setTimeout(60000);
  await releases.publish({ silent: true });
  await online(page);
  await expect(page.locator("#appUpdateStatus")).toHaveText("Checking for updates…");
  await expect(page.locator("#appUpdateStatus")).toContainText("Couldn’t check", { timeout: 20000 });
  await expect(page.locator("#checkAppUpdate")).toBeEnabled();
  releases.settle();
  // The unanswered request is only given up when its connection ends.
  await releases.stop();
  await releases.publish();
  await expect(async () => {
    await online(page);
    await expect(page.locator("#applyAppUpdate")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await page.click("#applyAppUpdate");
  await expectRelease(page, 3);
});

test("an answer after the time limit still announces a later version", async ({ page, releases }) => {
  test.setTimeout(60000);
  const peer = await page.context().newPage();
  await peer.goto(releases.url);
  await expect(peer.locator("#appUpdateStatus")).toContainText("up to date");
  await page.addInitScript(() => {
    const get = ServiceWorkerContainer.prototype.getRegistration;
    const late = new Promise(done => { window.answerLate = done; });
    ServiceWorkerContainer.prototype.getRegistration = async function () {
      await late;
      return get.call(this);
    };
  });
  await page.reload();
  await expect(page.locator("#appUpdateStatus")).toContainText("Couldn’t check", { timeout: 20000 });
  await page.evaluate(() => window.answerLate());
  await releases.publish();
  await online(peer);
  await expect(page.locator("#appUpdateMessage")).toHaveText("Update available");
  await page.click("#applyAppUpdate");
  await expectRelease(page, 2);
});

test("leaving the page ends a pending Reload", async ({ page, releases }) => {
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  await featureError(page);
  await page.evaluate(() => {
    window.checks = 0;
    ServiceWorkerRegistration.prototype.update = async () => { window.checks++; };
    const get = ServiceWorkerContainer.prototype.getRegistration;
    const late = new Promise(done => { window.answerLate = done; });
    ServiceWorkerContainer.prototype.getRegistration = async function () {
      await late;
      return get.call(this);
    };
  });
  await page.click("#retryFeatureLoad");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
    window.answerLate();
  });
  await expect(page.locator("#featureLoadError span")).toContainText("Not reloaded");
  expect(await page.evaluate(() => window.checks)).toBe(0);
  await expect(page.locator("#retryFeatureLoad")).toBeEnabled();
  // Back restores the page, and checks work again.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await online(page);
  await expect.poll(() => page.evaluate(() => window.checks)).toBe(1);
});

test("Back does not go on with a Reload that waited for a save", async ({ page, releases }) => {
  await disableInspection(page);
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  await page.evaluate(() => {
    window.checks = 0;
    ServiceWorkerRegistration.prototype.update = async () => { window.checks++; };
  });
  // Hold the database, so that the solve cannot be saved yet.
  await page.evaluate(() => new Promise(held => {
    indexedDB.open("cubing_cc_db").onsuccess = event => {
      const store = event.target.result.transaction("kv", "readwrite").objectStore("kv");
      const hold = () => {
        held();
        if (!window.release) store.get("none").onsuccess = hold;
      };
      hold();
    };
  }));
  await start(page);
  await page.keyboard.press("Space");
  await expect(page.locator("#solveOverlay")).toBeHidden();
  await featureError(page);
  await page.click("#retryFeatureLoad");
  await expect(page.locator("#featureLoadError span")).toHaveText("Reloading…");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    window.release = true;
  });
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.checks)).toBe(0);
  await expect(page.locator("#featureLoadError span")).toContainText("Couldn’t open");
  await expect(page.locator("#retryFeatureLoad")).toBeEnabled();
});

test("a Reload that was given up does not end the next one", async ({ page, releases }) => {
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  await featureError(page);
  await page.evaluate(() => {
    window.checks = 0;
    window.answers = [];
    ServiceWorkerRegistration.prototype.update = async () => { window.checks++; };
    const get = ServiceWorkerContainer.prototype.getRegistration;
    ServiceWorkerContainer.prototype.getRegistration = async function () {
      await new Promise(done => window.answers.push(done));
      return get.call(this);
    };
  });
  await page.click("#retryFeatureLoad");
  await page.waitForFunction(() => window.answers.length === 1);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await page.click("#retryFeatureLoad");
  await page.waitForFunction(() => window.answers.length === 2);
  const state = await page.evaluate(async () => {
    window.answers[0]();
    await new Promise(done => setTimeout(done, 300));
    window.dispatchEvent(new Event("online"));
    await new Promise(done => setTimeout(done, 100));
    const retry = document.getElementById("retryFeatureLoad");
    return [window.checks, retry.disabled, document.querySelector("#featureLoadError span").textContent];
  });
  expect(state).toEqual([0, true, "Reloading…"]);
  await page.evaluate(() => { window.answers[1](); });
  await page.waitForFunction(() => !window.answers);
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
});

test("a first installation that failed can be repeated", async ({ browser, releases }) => {
  await releases.publish({ stale: true });
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(releases.url);
    await expect(page.locator("#appUpdateStatus")).toHaveText("Update download failed. Try again.");
    releases.settle();
    await page.click("#settingsBtn");
    await page.click('[data-settings-tab="about"]');
    await page.click("#checkAppUpdate");
    await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
    await expect(page.locator("#offlineReady")).toContainText("Ready offline");
  } finally {
    await context.close();
  }
});

test("no check starts while the page is being left", async ({ page, releases }) => {
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  const checks = await page.evaluate(async () => {
    let count = 0;
    ServiceWorkerRegistration.prototype.update = async () => { count++; };
    const fire = async type => {
      window.dispatchEvent(new Event(type));
      await new Promise(done => setTimeout(done, 100));
      return count;
    };
    return [await fire("pagehide"), await fire("online"), await fire("pageshow"), await fire("online")];
  });
  expect(checks).toEqual([0, 0, 0, 1]);
});

// The feature error is shown directly, as only its button matters here.
const featureError = page => page.evaluate(() => { document.getElementById("featureLoadError").hidden = false; });

test("Reload after a missing feature opens the new version at once", async ({ page, releases }) => {
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
    sessionStorage.setItem("opened", (sessionStorage.getItem("opened") || "") + document.documentElement.dataset.release);
  }));
  // The first version is already waiting, the second has not been found yet.
  await releases.publish();
  await online(page);
  await expect(page.locator("#applyAppUpdate")).toBeVisible();
  await featureError(page);
  await page.click("#retryFeatureLoad");
  await expectRelease(page, 2);
  await expect(page.getByText("Cubing.cc updated", { exact: true })).toBeVisible();
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  await releases.publish();
  await featureError(page);
  await page.click("#retryFeatureLoad");
  await expectRelease(page, 3);
  expect(await page.evaluate(() => sessionStorage.getItem("opened"))).toBe("23");
  // Offline there is nothing newer, and the stored version opens again.
  await expect(page.locator("#appUpdateStatus")).toContainText("up to date");
  await releases.stop();
  await featureError(page);
  await page.click("#retryFeatureLoad");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("opened")).catch(() => "")).toBe("233");
});

test("a solve started while Reload gets the new version is not interrupted", async ({ page, releases }) => {
  const download = Promise.withResolvers();
  await disableInspection(page);
  try {
    await releases.publish({ delay: download.promise });
    await featureError(page);
    await page.click("#retryFeatureLoad");
    await expect(page.locator("#featureLoadError span")).toHaveText("Reloading…");
    await start(page);
  } finally {
    download.resolve();
  }
  await expect(page.locator("#featureLoadError span")).toContainText("Not reloaded");
  await expectRelease(page, 1);
  await expect(page.locator("#solveOverlay")).toBeVisible();
  await page.keyboard.press("Space");
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  await page.click("#retryFeatureLoad");
  await expectRelease(page, 2);
  await expect(page.locator("#solveSessionSelect option:checked")).toContainText("(1)");
});

test("a missing lazy chunk explains how to recover", async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    await page.route("**/assets/settingsModal-*.js", route => route.abort());
    await page.goto("/");
    await page.click("#settingsBtn");
    await expect(page.locator("#featureLoadError")).toBeVisible();
    await page.unrouteAll();
    await page.click("#retryFeatureLoad");
    await page.click("#settingsBtn");
    await expect(page.locator("#settingsModal")).toBeVisible();
  } finally {
    await context.close();
  }
});

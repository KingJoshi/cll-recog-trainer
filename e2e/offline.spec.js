import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { disableInspection, start, storedSolves } from "./helpers.js";

const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" };

// Browser offline emulation can leave the service worker online. Close the
// origin completely, with no HTTP cache available to mask a missing asset.
test("first install and worker update both support cold offline routes and exact times", async ({ page }) => {
  test.setTimeout(60000);
  const root = resolve("dist");
  let version = 1;
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      const file = resolve(root, path === "/" ? "index.html" : path.slice(1));
      if (!file.startsWith(root + sep)) throw new Error("invalid path");
      const data = await readFile(file);
      res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(path === "/sw.js" ? data + "\n// update " + version : data);
    } catch {
      res.writeHead(404).end();
    }
  });
  const listen = port => new Promise(done => server.listen(port, "127.0.0.1", done));
  const stop = () => new Promise(done => {
    server.close(done);
    server.closeAllConnections();
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await listen(0);
    const port = server.address().port;
    await page.goto("http://127.0.0.1:" + port);
    await expect(page.locator("#offlineReady")).toContainText("Ready offline");
    for (version = 1; version <= 2; version++) {
      if (version === 2) {
        await listen(port);
        await page.evaluate(async () => {
          const registration = await navigator.serviceWorker.ready;
          const changed = new Promise(done => navigator.serviceWorker.addEventListener("controllerchange", () => done(), { once: true }));
          await registration.update();
          await changed;
        });
      }
      await stop();
      await page.reload();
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
      expect((await storedSolves(page)).at(-1)).toMatchObject({ ms: result.ms, uid: result.uid });
    }
    expect(errors).toEqual([]);
  } finally {
    if (server.listening) await stop();
  }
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

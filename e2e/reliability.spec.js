import { test, expect } from "@playwright/test";

import { boot, disableInspection, start, storedSolves } from "./helpers.js";

test("concurrent same-session solves survive a delayed cross-tab notification", async ({ context }) => {
  // Model tabs which commit before either receives the other tab’s broadcast.
  await context.addInitScript(() => {
    const post = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (data) {
      if (data.type !== "sessions_updated") post.call(this, data);
    };
  });
  const a = await context.newPage();
  await boot(a);
  await disableInspection(a);
  const b = await context.newPage();
  await boot(b);
  await disableInspection(b);
  await start(a);
  await start(b);
  await Promise.all([a.keyboard.press("Space"), b.keyboard.press("Space")]);
  await expect.poll(async () => (await storedSolves(a)).length, { timeout: 4000 }).toBe(2);
  const solves = await storedSolves(a);
  expect(new Set(solves.map(s => s.uid)).size).toBe(2);
  const fresh = await context.newPage();
  await boot(fresh);
  await expect(fresh.locator("#solveSessionSelect option:checked")).toContainText("(2)");
});

test("manual timed drill without a smart cube records timer time", async ({ page }) => {
  await boot(page);
  await page.click('[data-puzzle="222"]');
  await page.click('[data-mode="practice"]');
  await page.click('[data-train-submode="timed-drill"]');
  await disableInspection(page);
  await start(page);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  expect((await storedSolves(page))[0].timingMode).toBe("timer");
  await expect(page.locator("#solveSessionTimingBadge")).toHaveAttribute("data-timing-mode", "timer");
});

test("keyboard focus takes priority while the timer is idle", async ({ page }) => {
  await boot(page);
  await page.focus("#settingsBtn");
  await page.keyboard.press("Space");
  await expect(page.locator("#solveOverlay")).toBeHidden();
  await expect(page.locator("#settingsModal")).toBeVisible();
});

test("last solve deletion can be cancelled", async ({ page }) => {
  await boot(page);
  await disableInspection(page);
  await start(page);
  await page.keyboard.press("Space");
  await page.click("#solveDeleteLastBtn");
  const confirm = page.getByRole("dialog", { name: /Delete Solve/i });
  await expect(confirm).toBeVisible({timeout: 2500});
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  await page.click("#solveDeleteLastBtn");
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(async () => (await storedSolves(page)).length).toBe(0);
});

test("a reload recovers a solve if its write transaction was interrupted", async ({ page }) => {
  await boot(page);
  await disableInspection(page);
  await start(page);
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (store, mode, ...args) {
      const tx = transaction.call(this, store, mode, ...args);
      if (mode === "readwrite") tx.abort();
      return tx;
    };
  });
  await page.keyboard.press("Space");
  await expect(page.locator("#solveSessionSelect option:checked")).toContainText("(1)");
  await page.reload();
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  await page.reload();
  await expect(page.locator("#solveSessionSelect option:checked")).toContainText("(1)");
});

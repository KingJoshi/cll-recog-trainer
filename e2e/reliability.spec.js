import { test, expect } from "@playwright/test";

import { boot, disableInspection, start, storedSolves } from "./helpers.js";

async function delayNotifications(context) {
  // Model tabs which commit before either receives the other tab’s broadcast.
  await context.addInitScript(() => {
    const post = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (data) {
      if (data.type !== "sessions_updated") post.call(this, data);
    };
  });
}

test("concurrent same-session solves survive a delayed cross-tab notification", async ({ context }) => {
  await delayNotifications(context);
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
  await page.selectOption("#puzzleSelect", "222");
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

for (const edit of ["penalty", "delete"]) {
  test("a concurrent append preserves a " + edit + " from another tab", async ({ context }) => {
    await delayNotifications(context);
    const original = await context.newPage();
    await boot(original);
    await disableInspection(original);
    await start(original);
    await original.keyboard.press("Space");
    await expect.poll(async () => (await storedSolves(original)).length).toBe(1);
    const first = (await storedSolves(original))[0];
    const other = await context.newPage();
    await boot(other);
    await expect(other.locator("#solveSessionSelect option:checked")).toContainText("(1)");
    await disableInspection(other);
    await start(other);
    if (edit === "delete") {
      await original.click("#solveDeleteLastBtn");
      await original.getByRole("button", { name: "Delete", exact: true }).click();
      await expect.poll(async () => (await storedSolves(original)).length).toBe(0);
    } else {
      await original.click("#solvePenaltyPlus2Btn");
      await expect.poll(async () => (await storedSolves(original))[0]?.penalty).toBe("+2");
    }
    await other.keyboard.press("Space");
    await expect.poll(async () => (await storedSolves(other)).some(s => s.uid !== first.uid)).toBe(true);
    const fresh = await context.newPage();
    await boot(fresh);
    const solves = await storedSolves(fresh);
    expect(solves.length).toBe(edit === "delete" ? 1 : 2);
    expect(solves.find(s => s.uid === first.uid)?.penalty).toBe(edit === "delete" ? undefined : "+2");
  });
}

test("Quick Setup is optional and session editing stays separate from solve deletion", async ({ page }) => {
  await boot(page);
  await page.click("#firstSessionSetup");
  await expect(page.locator("#onboardingModal")).toBeVisible();
  await page.click("#onboardingCloseBtn");
  await page.click("#sessionActions summary");
  await page.click("#renameSessionBtn");
  await expect(page.locator("#sessionModal")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#sessionModal")).toBeHidden();
});

test("startup makes no separate Drive, Bluetooth or log script requests", async ({ page }) => {
  const loaded = () => page.evaluate(() => performance.getEntriesByType("resource")
    .map(entry => entry.name.split("/").at(-1)).filter(name => name.endsWith(".js")));
  await boot(page);
  await expect(page.locator("#display-container scramble-display")).toBeVisible();
  expect((await loaded()).filter(name => /bluetooth-|driveTransport-|driveShardStore-|sessionLogView-/.test(name))).toEqual([]);
  await page.click("#bluetoothBtn");
  await expect(page.locator("#btConnectBtn")).toBeVisible();
  await expect.poll(async () => (await loaded()).some(name => name.startsWith("smartcube-bluetooth-"))).toBe(true);
});

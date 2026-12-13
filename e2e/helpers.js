import { expect } from "@playwright/test";

export async function boot(page) {
  await page.goto("/");
  await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
  await expect(page.locator("#solveSessionSelect option:checked")).toHaveCount(1);
}

export async function openQuickSettings(page) {
  const trigger = page.locator("#quickTogglesCollapseBtn");
  if (await trigger.getAttribute("aria-expanded") === "false") await trigger.click();
  await expect(page.locator("#quickTogglesList")).toBeVisible();
}

export async function disableInspection(page) {
  const btn = page.locator("#quickToggleInspectionBtn");
  if (await btn.getAttribute("aria-pressed") === "true") {
    await openQuickSettings(page);
    await btn.click();
  }
  await expect(btn).toHaveAttribute("aria-pressed", "false");
}

export async function storedSolves(page) {
  return page.evaluate(async () => {
    const id = document.getElementById("solveSessionSelect").value;
    const open = indexedDB.open("cubing_cc_db");
    const db = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const req = db.transaction("kv").objectStore("kv").get("cllTrainerSession:" + id);
    db.close();
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result?.solves || []);
      req.onerror = () => reject(req.error);
    });
  });
}

export async function start(page) {
  await page.keyboard.press("Space");
  await expect(page.locator("#solveOverlay")).toBeVisible();
}

import { test, expect } from "@playwright/test";
import { session } from "../worker/google.mjs";
import { GOOGLE_SCOPES } from "../src/services/googleClient.js";
import { boot, disableInspection, start, storedSolves } from "./helpers.js";

test("only Dev uses the blue cube for installation and in the app", async ({ page }) => {
  const dev = (process.env.WORKERS_CI_BRANCH ?? process.env.GITHUB_REF_NAME) === "dev";
  const name = dev ? "Cubing Dev" : "Cubing.cc";
  const dir = dev ? "dev-icons/" : "";
  await page.goto("/");
  const manifestURL = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await page.request.get(manifestURL)).json();
  expect(manifest).toMatchObject({ name, short_name: name, start_url: "/", scope: "/" });
  for (const size of [192, 512]) {
    const src = dir + `pwa-${size}x${size}.png`;
    expect(manifest.icons).toContainEqual({ src, sizes: `${size}x${size}`, type: "image/png" });
    const image = await (await page.request.get("/" + src)).body();
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([size, size]);
  }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", `/${dir}apple-touch-icon.png`);
  if (dev) await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", name);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", dev ? "/dev-icons/cube.svg" : "/favicon.ico");
  const marks = page.locator(".brand-mark");
  await expect(marks).toHaveCount(2);
  for (const mark of await marks.all()) {
    await expect(mark).toHaveAttribute("src", dev ? "/dev-icons/cube.svg" : "/pwa-192x192.png");
    await mark.evaluate(img => img.decode());
  }
});

test("solve and open settings after reload", async ({ page }) => {
  await boot(page);
  await disableInspection(page);
  await start(page);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  await page.reload();
  await expect(page.locator("#solveSessionSelect option:checked")).toContainText("(1)");
  await page.click("#settingsBtn");
  await expect(page.locator("#settingsModal")).toBeVisible();
});

test("session setup separates cube and timer, saves a keyboard solve and keeps it after reload", async ({ page }) => {
  await boot(page);
  await disableInspection(page);
  await page.click("#sessionActions summary");
  await page.click("#newSessionBtn");
  await page.fill("#sessionNameInput", "Desk cube");
  const choice = name => page.locator("#sessionInputs").getByRole("radio", { name });
  await expect(choice("Plain cube")).toBeChecked();
  await expect(choice("Space bar")).toBeChecked();
  await expect(choice("No timer")).toBeDisabled();
  await choice("Smart cube").check();
  await choice("No timer").check();
  await choice("Plain cube").check();
  await expect(choice("No timer")).toBeDisabled();
  await expect(choice("Space bar")).toBeChecked();
  await page.click("#sessionModalSaveBtn");
  await expect(page.locator("#sessionModal")).toBeHidden();
  await page.reload();
  await expect(page.locator("#solveSessionSelect option:checked")).toHaveText("Desk cube (0)");
  await expect(page.locator("#solveSessionTimingBadge")).toHaveText("Plain cube · Space bar");
  await start(page);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  expect((await storedSolves(page))[0]).toMatchObject({ timingMode: "timer", inputSource: "Spacebar", moves: null });
  await page.reload();
  await expect(page.locator("#solveSessionSelect option:checked")).toHaveText("Desk cube (1)");
  await expect(page.locator("#solveSessionTimingBadge")).toHaveText("Plain cube · Space bar");
  await page.click("#settingsBtn");
  await page.click('[data-settings-tab="sessions"]');
  await page.click(".settings-session-item.active [data-session-edit-id]");
  const settings = name => page.locator("#settingsSessionInputs").getByRole("radio", { name });
  await expect(settings("Space bar")).toBeChecked();
  await settings("Smart cube").check();
  await expect(settings("No timer")).toBeDisabled();
  await settings("Smart timer").check();
  await page.click("#settingsSessionSaveBtn");
  await expect(page.locator("#settingsSessionEditor")).toBeHidden();
  await page.click("#settingsDoneBtn");
  await expect(page.locator("#solveSessionTimingBadge")).toHaveText("Smart cube · Smart timer");
  await expect(page.locator("#useManualTimerBtn")).toBeVisible();
  // Closing Settings returns keyboard focus to the trigger.
  await page.locator("#settingsBtn").blur();
  await page.keyboard.press("Space");
  await expect(page.locator("#solveOverlay")).toBeHidden();
  await page.click("#useManualTimerBtn");
  await expect(page.locator("#solveSessionTimingBadge")).toHaveText("Plain cube · Space bar");
  await expect(page.locator("#solveSessionSelect option:checked")).not.toContainText("Desk cube");
});

test("light stays selected on a dark device after another tab saves settings and the page reloads", async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await boot(page);
  const theme = page.locator("#themeToggleBtn");
  await expect(theme).toHaveAttribute("aria-label", "Switch to Dark Theme");
  await theme.click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  const peer = await context.newPage();
  await boot(peer);
  await expect(peer.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.click("#settingsBtn");
  await page.locator("#settingsDarkTheme").uncheck();
  await expect(peer.locator("#themeToggleBtn")).toHaveAttribute("aria-label", "Switch to Dark Theme");
  await disableInspection(peer);
  await page.reload();
  await expect(theme).toHaveAttribute("aria-label", "Switch to Dark Theme");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(244, 246, 250)");
  await page.click("#settingsBtn");
  await expect(page.locator("#settingsDarkTheme")).not.toBeChecked();
});

test("Cloud Sync initializes Google sign-in on demand without manual setup", async ({ page }) => {
  await page.addInitScript(() => {
    const initTokenClient = ({ client_id }) => {
      window.initializedGoogleClientId = client_id;
      return {};
    };
    window.google = { accounts: { oauth2: { initTokenClient } } };
  });
  await boot(page);
  const clientId = () => page.evaluate(() => window.initializedGoogleClientId);
  expect(await clientId()).toBeUndefined();
  await page.click("#cloudSyncBtn");
  await expect(page.locator("#cloudSyncSignInBtn")).toBeEnabled();
  await expect(page.locator("#cloudSyncSetupDetails, #cloudSyncClientIdInput")).toHaveCount(0);
  await expect(page.locator("#cloudSyncModal")).not.toContainText(/OAuth|Client ID|Google Cloud Console/i);
  await expect(page.locator("#cloudSyncExportBtn")).toBeVisible();
  await expect(page.locator("#cloudSyncImportBtn")).toBeVisible();
  await expect.poll(clientId).toBeTruthy();
});

test("Solve layout preserves the session, supports Zen and remembers Stats", async ({ page }) => {
  await boot(page);
  const layout = page.getByLabel("Solve layout", { exact: true });
  const session = page.locator("#solveSessionSelect");
  const originalSession = await session.inputValue();
  const scramble = await page.locator("#solveScrambleText").textContent();
  await expect(layout).toHaveValue("balanced");
  await expect(page.locator("#sessionMetrics strong").first()).toHaveText("0");
  await layout.selectOption({ label: "Stats" });
  await layout.selectOption("zen");
  await expect(page.locator(".app-header")).toBeHidden();
  await expect(page.locator(".cube-card")).toBeHidden();
  await expect(page.locator("#solveTimerPad")).toBeInViewport();
  await page.keyboard.press("Shift+z");
  await expect(layout).toHaveValue("performance");
  await expect(page.locator(".app-header")).toBeVisible();
  await expect(session).toHaveValue(originalSession);
  await expect(page.locator("#solveScrambleText")).toHaveText(scramble);
  await page.reload();
  await expect(layout).toHaveValue("performance");
  await expect(layout.locator("option:checked")).toHaveText("Stats");
  await layout.selectOption("balanced");
  await expect(page.locator(".stage")).toHaveAttribute("data-layout", "balanced");
});

test("the wide screen cube can be moved below the timer", async ({ page }) => {
  await boot(page);
  const cube = page.locator(".cube-card");
  const timer = page.locator("#solveSurface");
  const timerBox = await timer.boundingBox();
  expect((await cube.boundingBox()).x).toBeGreaterThanOrEqual(timerBox.x + timerBox.width);
  await page.click("#settingsBtn");
  await page.uncheck("#settingsDesktopMultiPane");
  await page.click("#settingsModalCloseBtn");
  const stackedTimer = await timer.boundingBox();
  expect((await cube.boundingBox()).y).toBeGreaterThanOrEqual(stackedTimer.y + stackedTimer.height);
});

test("the header remembers the event and the side panel stays clear of the cube", async ({ page }) => {
  await boot(page);
  const picker = page.getByRole("banner").getByRole("combobox", { name: "Puzzle or event" });
  await picker.selectOption("222");
  await expect(page.locator(".stage")).toHaveAttribute("data-puzzle", "222");
  await page.reload();
  await expect(picker).toHaveValue("222");
  const panel = page.locator("#quickTogglesDock");
  await expect(panel).toBeVisible();
  const cube = await page.locator(".cube-card").boundingBox();
  expect((await panel.boundingBox()).x).toBeGreaterThanOrEqual(cube.x + cube.width);
  await expect(page.locator("#quickToggleSolutionsBtn")).toHaveText(/1st (Face|Layer) Solutions/);
});

test.describe("phone training", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test("Simulate centers the cube and reset control on phones and tablets", async ({ page }) => {
    await boot(page);
    await page.selectOption("#puzzleSelect", "222");
    await page.tap('.mode-btn[data-mode="practice"]');
    await page.tap('[data-train-submode="simulate"]');
    const card = page.locator(".mode-simulate .cube-card");
    const cube = card.locator("#display-container scramble-display");
    const reset = card.locator("#resetOrientationBtn");
    const centerX = async locator => {
      const box = await locator.boundingBox();
      return box.x + box.width / 2;
    };
    await expect(cube).toBeVisible();
    await expect(reset).toBeVisible();
    for (const [width, height] of [[360, 740], [450, 878], [768, 1024]]) {
      await page.setViewportSize({ width, height });
      for (const element of [cube, reset]) {
        await expect.poll(async () => Math.abs(await centerX(element) - await centerX(card))).toBeLessThan(1);
      }
    }
  });

  test("the last OLL answer stays in view through verification", async ({ page }) => {
    await boot(page);
    await page.tap('.mode-btn[data-mode="practice"]');
    await page.selectOption("#trainTrackSelect", "oll");
    const key = page.locator('#recognitionKeypad [data-case="oll-57"]');
    await key.scrollIntoViewIfNeeded();
    await key.tap();
    await expect(key).toHaveAttribute("aria-pressed", "true");
    await expect(key).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#verifyRecognitionBtn")).toBeInViewport({ ratio: 1 });
    await page.tap("#verifyRecognitionBtn");
    await expect(key).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#recognitionFeedback")).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.tap("#nextRecognitionScrambleBtn");
    await expect(page.locator('#recognitionKeypad [data-case="oll-01"]')).toBeInViewport({ ratio: 1 });
  });

  test("the track picker and active cases work across recognition and timed drills", async ({ page }) => {
    await boot(page);
    await page.selectOption("#puzzleSelect", "222");
    await page.tap('.mode-btn[data-mode="practice"]');
    const track = page.locator("#trainTrackSelect");
    await expect(track).toBeVisible();
    await track.selectOption("cll");
    await expect(page.locator("#recognitionKeypad")).toBeVisible();
    const cases = page.locator("#settingsToggle");
    const pickerBox = await track.boundingBox();
    expect(pickerBox.height).toBeGreaterThanOrEqual(44);
    expect((await cases.boundingBox()).y).toBeCloseTo(pickerBox.y, 0);
    await cases.tap();
    await expect(page.locator("#casePicker")).toBeVisible();
    await cases.tap();
    await track.selectOption("eg1");
    await expect(cases).toHaveAccessibleName(/EG-1/);
    await page.tap('[data-train-submode="timed-drill"]');
    await expect(track).toHaveValue("eg1");
    await track.selectOption("layer");
    await expect(cases).toBeHidden();
    await expect(page.locator("#solveTimerPad")).toBeInViewport();
    await track.selectOption("cll");
    await expect(cases).toHaveAccessibleName(/CLL/);
    await page.tap('[data-train-submode="simulate"]');
    await expect(track).toBeHidden();
    await page.tap('.mode-btn[data-mode="study"]');
    await expect(page.locator('#trackBar [data-track="cll"]')).toBeVisible();
  });
});

test.describe("mobile Solve controls", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("side panel explains its controls and dismisses after use", async ({ page }) => {
    await boot(page);
    const trigger = page.locator("#quickTogglesCollapseBtn");
    const panel = page.locator("#quickTogglesList");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    const header = await page.locator(".app-header").boundingBox();
    const opener = await trigger.boundingBox();
    expect(opener.y + opener.height).toBeLessThanOrEqual(header.y + header.height);
    expect(opener.width).toBeGreaterThanOrEqual(44);
    await trigger.tap();
    await expect(panel.getByText("Stats & History")).toBeVisible();
    await panel.getByText("Hidden faces").tap();
    await expect(page.locator("#quickToggleReflectionBtn")).toHaveAttribute("aria-pressed", "false");
    await expect(panel).toBeHidden();
    await trigger.tap();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.tap();
    await page.locator(".header-brand").tap();
    await expect(panel).toBeHidden();
  });

  test("puzzle, layout and session selectors have full-height tap targets", async ({ page }) => {
    await boot(page);
    for (const id of ["puzzleSelect", "solveLayout", "solveSessionSelect"]) {
      const select = page.locator("#" + id);
      await expect(select).toBeInViewport({ ratio: 1 });
      expect((await select.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await page.locator("#solveLayout").selectOption({ label: "Stats" });
    await expect(page.locator(".stage")).toHaveAttribute("data-layout", "performance");
  });
});

test.describe("hosted Drive", () => {
  test.use({ serviceWorkers: "block" });

  test("renews on reload, recovers from a revoked grant and signs out locally", async ({ page, browserName }) => {
    // Use a trusted HTTPS origin but serve every byte from the local test build.
    const origin = "https://cubing.kiranjoshi.dev";
    const env = { APP_ORIGINS: origin, GOOGLE_CLIENT_SECRET: "fake" };
    const ops = [];
    let revoked = false;
    const google = async (url, init) => {
      if (url.endsWith("/userinfo")) return Response.json({ sub: "123456", email: "cuber@example.com", email_verified: true });
      const renewing = init.body.get("grant_type") === "refresh_token";
      if (revoked && renewing) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return Response.json({ access_token: renewing ? "renewed" : "initial", refresh_token: "test-refresh", scope: GOOGLE_SCOPES, expires_in: 3600 });
    };
    await page.route(origin + "/**", async route => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (path !== "/api/google") {
        // Handle the route immediately. A reload can cancel the original
        // request while a second HTTP request to the preview server is pending.
        return route.fulfill({ path: path === "/" ? "dist/index.html" : "dist" + path });
      }
      ops.push(req.postDataJSON().op);
      const request = new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() });
      // WebKit intercepts before attaching cookies and skips Set-Cookie on
      // fulfilled responses, so shuttle them through its isolated cookie jar.
      if (browserName === "webkit") {
        const jar = await page.context().cookies(origin);
        request.headers.set("Cookie", jar.map(c => c.name + "=" + c.value).join("; "));
      }
      const result = await session(request, env, google);
      const cookie = result.headers.get("set-cookie");
      if (browserName === "webkit" && cookie) {
        const [pair] = cookie.split(";");
        const name = pair.slice(0, pair.indexOf("="));
        const value = pair.slice(pair.indexOf("=") + 1);
        if (value) await page.context().addCookies([{
          name, value, url: origin + "/", secure: true, httpOnly: true, sameSite: "Strict",
          expires: Math.floor(Date.now() / 1000) + 3600
        }]);
        else await page.context().clearCookies({ name });
        result.headers.delete("set-cookie");
      }
      await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
    });

    await page.addInitScript(() => {
      // An old per-browser override must not bypass the hosted session or its renewal.
      localStorage.setItem("cll_gdrive_client_id", JSON.stringify("old.apps.googleusercontent.com"));
      window.google = { accounts: { oauth2: {
        initTokenClient() { throw new Error("Unexpected token client"); },
        initCodeClient: config => ({ requestCode: () => config.callback({ code: "test-code" }) })
      } } };
      const original = window.fetch;
      window.driveUploads = [];
      window.fetch = async (url, options) => {
        if (!String(url).startsWith("https://www.googleapis.com/")) return original(url, options);
        if (options.method === "GET") return Response.json({ files: [] });
        const body = new TextDecoder().decode(options.body);
        const name = JSON.parse(body.split("\r\n")[3]).name;
        window.driveUploads.push([name, options.headers.Authorization]);
        return Response.json({ id: "id-" + window.driveUploads.length, modifiedTime: new Date().toISOString() });
      };
    });
    await page.goto(origin);
    await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
    await disableInspection(page);
    await start(page);
    await page.keyboard.press("Space");
    await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
    const [solve] = await storedSolves(page);
    await page.click("#cloudSyncBtn");
    await expect(page.locator("#cloudSyncSpace")).toContainText("Dev uses separate Drive files");
    await expect(page.locator("#cloudSyncErrorText")).toContainText("cubing-dev");
    env.CUBING_SESSION_KEY = "ab".repeat(32);
    await page.getByRole("button", { name: "Retry Google connection" }).click();
    await expect(page.locator("#cloudSyncErrorBanner")).toBeHidden();
    // An open tab can outlive its release. Simulate a deployment removing
    // its hashed scripts before this tab has ever needed to upload a solve.
    const removedScripts = origin + "/assets/*.js";
    await page.route(removedScripts, route => route.fulfill({ status: 404, body: "" }));
    await page.getByRole("button", { name: "Sign in with Google", exact: true }).click();
    const sync = page.locator("#cloudSyncNowBtn");
    await expect(sync).toBeVisible();
    await expect(sync).toHaveText("Sync Now");
    await expect(page.locator("#cloudSyncErrorBanner")).toBeHidden();
    await expect(page.locator("#cloudSyncLastSynced")).toBeVisible();
    await expect(sync).toBeDisabled();
    expect(ops).toEqual(["status", "status", "exchange", "verify"]);
    const uploads = () => page.evaluate(() => window.driveUploads);
    expect(await uploads()).toContainEqual([expect.stringMatching(/^dev-cubing-sync-session-/), "Bearer initial"]);
    expect(await uploads()).toContainEqual(["dev-cubing-sync-manifest.json", "Bearer initial"]);
    expect((await uploads()).every(([name]) => name.startsWith("dev-"))).toBeTruthy();
    await page.unroute(removedScripts);
    await page.reload();
    await expect.poll(uploads).toContainEqual(["dev-cubing-sync-manifest.json", "Bearer renewed"]);
    expect(await storedSolves(page)).toMatchObject([{ uid: solve.uid, ms: solve.ms }]);
    expect(ops).toEqual(["status", "status", "exchange", "verify", "renew"]);
    revoked = true;
    await page.reload();
    await page.click("#cloudSyncBtn");
    await expect(sync).toHaveText("Reconnect & Sync");
    await expect(page.locator("#cloudSyncCardDesc")).toContainText("Reconnect Google");
    await sync.click();
    await expect(sync).toHaveText("Sync Now");
    await expect(page.locator("#cloudSyncSummaryBadge")).toBeVisible();
    await expect(sync).toBeDisabled();
    await page.locator("#cloudSyncAutoToggle").uncheck();
    await expect(sync).toBeDisabled();
    await page.click("#cloudSyncModalCloseBtn");
    await page.click("#themeToggleBtn");
    await page.click("#cloudSyncBtn");
    await expect(sync).toBeEnabled();
    await sync.click();
    await expect(page.locator("#cloudSyncSummaryBadge")).toBeVisible();
    await expect(sync).toBeDisabled();
    await page.locator("#cloudSyncSignOutBtn").click();
    await expect(page.locator("#cloudSyncSignInBtn")).toBeEnabled();
    await expect(page.locator("#cloudSyncSignInBtn")).toBeVisible();
    await page.reload();
    await page.click("#cloudSyncBtn");
    await expect(page.locator("#cloudSyncCardTitle")).toHaveText("Not signed in");
    expect(ops.filter(op => op === "renew")).toHaveLength(2);
    await page.unrouteAll({ behavior: "wait" });
  });
});

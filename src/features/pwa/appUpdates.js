import { waitForSessionWrites } from "../../state/sessionStore.js";
import { showToast } from "../../ui/toastService.js";

const RESTART_KEY = "cubing:update-restart";
const CURRENT = "Cubing.cc is up to date.";
const CHECK_TIMEOUT = 15000;

// WebKit can stop answering every service worker call for a while if a check
// starts while the page is being left. No check starts while one of these is set.
// reloading is an object of its own for each attempt, so that one that has been
// given up cannot end the next.
let leaving = false, reloading = null;

const pause = ms => new Promise(done => setTimeout(done, ms));
// Read the state instead of waiting for an event that may have been missed.
async function until(isDone, ms) {
  for (const end = Date.now() + ms; !isDone() && Date.now() < end;) await pause(100);
}

async function activateNewest(isSafe) {
  const registration = await Promise.race([navigator.serviceWorker?.getRegistration(), pause(5000)]);
  if (!registration?.active || !await isSafe()) return false;
  if (!registration.waiting && !registration.installing && navigator.onLine !== false) {
    await Promise.race([registration.update().catch(() => {}), pause(5000)]);
  }
  const coming = registration.installing;
  if (coming) await until(() => coming.state !== "installing", 30000);
  const next = registration.waiting;
  if (!next || !await isSafe()) return false;
  next.postMessage({ type: "SKIP_WAITING" });
  await until(() => next.state === "activated" || next.state === "redundant", 15000);
  return next.state === "activated";
}

// A plain reload brings the old version back while a new one waits, without
// the files that the server has since removed. Let the new one take over first,
// and reload in any case. False if isSafe says that the page is in use by then,
// or has been left.
export async function reloadNewest(isSafe) {
  if (reloading) return true;
  const attempt = reloading = {};
  const updated = await activateNewest(isSafe).catch(() => false);
  if (!await isSafe()) {
    if (reloading === attempt) reloading = null;
    return false;
  }
  if (updated) try { sessionStorage.setItem(RESTART_KEY, "1"); } catch {}
  location.reload();
  return true;
}

// Only a fresh, untouched page can restart automatically. Later checks and
// updates activated by another tab always leave the decision to this tab.
export function mountAppUpdates({ isTraining, getBlocker, getModal }) {
  const service = navigator.serviceWorker;
  if (!service) return;

  const banner = document.getElementById("appUpdateBanner");
  const message = document.getElementById("appUpdateMessage");
  const applyBtn = document.getElementById("applyAppUpdate");
  const later = document.getElementById("deferAppUpdate");
  const action = document.getElementById("checkAppUpdate");
  const status = document.getElementById("appUpdateStatus");
  const lastChecked = document.getElementById("appLastChecked");
  action.hidden = false;

  let registration, controller = service.controller;
  let checking = false, checkedAt = 0, result = "";
  let reloadNeeded = false, dismissed = false, auto = false;
  let request, activationTimeout, safetyTimer;
  const available = () => reloadNeeded || !!(registration?.active && registration.waiting);

  function interrupt() {
    if (request) request.cancelled = true;
    auto = false;
  }
  try {
    const restarted = sessionStorage.getItem(RESTART_KEY);
    sessionStorage.removeItem(RESTART_KEY);
    const type = performance.getEntriesByType("navigation")[0]?.type;
    auto = !restarted && !document.hidden && (type === "navigate" || type === "reload");
    if (restarted) showToast("Cubing.cc updated", "success");
  } catch { /* Without a restart marker, require a manual update. */ }
  setTimeout(() => { if (auto) interrupt(); }, 20000);
  for (const type of ["pointerdown", "keydown", "input", "wheel", "touchmove"]) {
    window.addEventListener(type, interrupt, { capture: true, passive: true });
  }

  function render() {
    const applying = !!request;
    const ready = available();
    const busy = checking || !!registration?.installing;
    const training = ready && isTraining();
    const reason = ready && (training ? "Finish training before updating." : getBlocker());
    const offline = navigator.onLine === false;
    // Re-evaluate timer, sync and save state only while an update is pending.
    clearTimeout(safetyTimer);
    if (ready && !applying && !document.hidden && (!dismissed || reason || getModal())) {
      safetyTimer = setTimeout(render, 500);
    }
    if (auto && ready && !busy && !applying && !reason && !getModal() && !document.hidden) {
      return void apply();
    }
    const label = applying ? "Updating…" : reloadNeeded ? "Reload now" : "Update now";
    let note = result || "Check for updates to see if you have the latest version.";
    if (applying) note = "Updating Cubing.cc…";
    else if (registration?.installing) note = "Downloading offline files…";
    else if (checking) note = "Checking for updates…";
    else if (ready) note = reason || result || (reloadNeeded ? "Reload to use the new version" : "Update available");
    else if (offline) note = "Go online to check for updates.";
    banner.hidden = !!reloading || dismissed || training || !!getModal() || (!applying && (!ready || busy));
    later.disabled = applying;
    applyBtn.disabled = applying || !!reason;
    action.disabled = applying || busy || (ready ? !!reason : offline);
    const settingsLabel = applying || ready ? label : "Check for updates";
    if (action.textContent !== settingsLabel) action.textContent = settingsLabel;
    if (applyBtn.textContent !== label) applyBtn.textContent = label;
    if (message.textContent !== note) message.textContent = note;
    if (status.textContent !== note) status.textContent = note;
    status.classList.toggle("is-current", note === CURRENT);
    lastChecked.hidden = note !== CURRENT;
  }

  function confirmCurrent() {
    result = CURRENT;
    lastChecked.textContent = "Last checked at " + new Date().toLocaleTimeString();
  }

  function interrupted(reason = "Update interrupted. Try again.") {
    clearTimeout(activationTimeout);
    request = null;
    auto = false;
    result = reason;
    render();
  }

  // Check again after both asynchronous boundaries. A solve, dialog or save
  // can start between the button press, worker activation and the reload.
  async function advance() {
    if (!await waitForSessionWrites()) return interrupted("Save failed. Export a backup before reloading.");
    if (request.cancelled || document.hidden || isTraining() || getBlocker() || getModal() !== request.modal) {
      return interrupted("");
    }
    if (reloadNeeded) {
      try { sessionStorage.setItem(RESTART_KEY, "1"); } catch {}
      location.reload();
      return;
    }
    request.activating = true;
    activationTimeout = setTimeout(interrupted, 15000);
    try {
      registration.waiting.postMessage({ type: "SKIP_WAITING" });
    } catch {
      interrupted();
    }
  }

  function apply() {
    if (request || checking || registration?.installing || !available()) return;
    const modal = getModal();
    if (document.hidden || (modal && modal.id !== "settingsModal") || isTraining() || getBlocker()) return render();
    request = { modal, cancelled: false, activating: false };
    render();
    void advance();
  }

  function changed() {
    const next = service.controller;
    if (!next || controller === next) return;
    // The very first install also claims the open page.
    reloadNeeded = !!controller || !!request;
    controller = next;
    if (!request) auto = false;
    dismissed = false;
    result = "";
    if (!reloadNeeded && next.state === "activated") confirmCurrent();
    if (!request?.activating) return render();
    // On WebKit the new worker can still be updating its caches when control
    // transfers. Wait for activation and recheck this tab before navigating.
    function activated() {
      if (!request?.activating || next !== controller) return;
      clearTimeout(activationTimeout);
      if (next.state !== "activated") return interrupted();
      request.activating = false;
      void advance();
    }
    if (next.state === "activating") next.addEventListener("statechange", activated, { once: true });
    else activated();
  }

  function watchInstall() {
    const worker = registration.installing;
    if (!worker) return;
    dismissed = false;
    result = "";
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated" && !reloadNeeded) confirmCurrent();
      if (worker.state === "redundant" && !registration.waiting) {
        auto = false;
        result = "Update download failed. Try again.";
      }
      render();
    });
    render();
  }

  function adopt(found) {
    registration = found;
    controller ||= registration.active;
    registration.addEventListener("updatefound", watchInstall);
    watchInstall();
    if (available()) result = "";
    render();
  }

  async function connect() {
    let found = await service.getRegistration();
    if (!found) {
      if (leaving || reloading) return;
      found = await service.register("/sw.js", { updateViaCache: "none" });
      auto = false;
    }
    adopt(found);
  }

  async function check() {
    if (leaving || reloading || checking || request || registration?.installing || reloadNeeded) return render();
    checkedAt = Date.now();
    checking = true;
    result = "";
    render();
    // The browser drops a registration whose first installation has failed.
    if (!registration?.active && !registration?.waiting) registration = null;
    // The browser may never answer, or only after this check has ended. A late
    // answer is still used, so that a version found by then is announced.
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(reject, CHECK_TIMEOUT); });
    const answer = promise => Promise.race([promise, timeout]);
    try {
      if (!registration) await answer(connect());
      if (registration && !leaving && !reloading && navigator.onLine !== false && !registration.installing && registration.active) {
        await answer(registration.update());
        if (!registration.installing && !available()) confirmCurrent();
      }
    } catch {
      if (!registration?.active) registration = null;
      if (!available()) result = "Couldn’t check for updates. Try again.";
    } finally {
      clearTimeout(timer);
      checking = false;
      if (!registration?.installing && !available()) auto = false;
      render();
    }
  }

  function resume() {
    if (document.hidden) return interrupt();
    changed();
    if (Date.now() - checkedAt >= 60000) void check();
    else render();
  }

  later.onclick = () => { auto = false; dismissed = true; render(); };
  applyBtn.onclick = apply;
  action.onclick = () => available() ? apply() : check();
  service.addEventListener("controllerchange", changed);
  window.addEventListener("online", check);
  window.addEventListener("offline", render);
  window.addEventListener("pagehide", () => { leaving = true; });
  window.addEventListener("pageshow", event => {
    leaving = false;
    if (event.persisted) reloading = null;
    resume();
  });
  window.addEventListener("focus", resume);
  document.addEventListener("visibilitychange", resume);
  setInterval(resume, 30 * 60 * 1000);
  void check();
  // Opening About should keep an already downloaded update ready to apply.
  return () => available() ? render() : check();
}

import { waitForSessionWrites } from "../../state/sessionStore.js";
import { reloadNewest } from "./appUpdates.js";

export function showFeatureError() {
  document.getElementById("featureLoadError").hidden = false;
}

// Workbox activates only after all precache requests succeeded. Check the
// current entry hash as well, since the previous worker can still be active.
export function mountOfflineStatus(isIdle) {
  const status = document.getElementById("offlineReady");
  const banner = document.getElementById("featureLoadError");
  const message = banner.querySelector("span");
  const explanation = message.textContent;
  const retry = document.getElementById("retryFeatureLoad");
  document.getElementById("dismissFeatureError").onclick = () => { banner.hidden = true; };
  let current = null;
  retry.onclick = async () => {
    const attempt = current = {};
    // Saving and getting the new version take time. The app can be used again by
    // then, or left, and Back can restore it later. Do not reload it then.
    let used = false;
    const use = () => { used = true; };
    const isFree = () => !used && !banner.hidden && isIdle();
    const isSafe = async () => isFree() && await waitForSessionWrites() && isFree();
    window.addEventListener("input", use, true);
    window.addEventListener("pagehide", use);
    retry.disabled = true;
    message.textContent = "Reloading…";
    const done = await isSafe() && await reloadNewest(isSafe);
    if (!done && current === attempt) {
      message.textContent = banner.hidden ? explanation : "Not reloaded. Finish what you are doing and make sure it has saved, then reload.";
      retry.disabled = false;
    }
    window.removeEventListener("input", use, true);
    window.removeEventListener("pagehide", use);
  };
  // Back can restore this page as it was left during a reload.
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    current = null;
    retry.disabled = false;
    message.textContent = explanation;
  });
  const sw = navigator.serviceWorker;
  const entry = document.querySelector('script[type="module"][src]')?.src;
  const unavailable = () => { status.textContent = "Offline files unavailable. Reconnect and reload to try again."; };
  if (!sw || !entry || !window.caches || !import.meta.env.PROD) return unavailable();

  const timeout = setTimeout(unavailable, 30000);
  async function verify(worker) {
    try {
      if (!worker || worker.state === "redundant") return;
      // A reload can start after controllerchange but before activation finishes.
      if (worker.state !== "activated") {
        worker.addEventListener("statechange", () => verify(worker), { once: true });
        return;
      }
      const cached = await window.caches.match(entry, { ignoreSearch: true });
      if (!cached) return unavailable();
      clearTimeout(timeout);
      status.textContent = "Ready offline · Solve, Learn, Train, Settings and backups";
    } catch {
      unavailable();
    }
  }
  // A hard refresh can bypass the controller even when the cached app is ready.
  sw.ready.then(reg => verify(sw.controller || reg.active), unavailable);
  sw.addEventListener("controllerchange", () => verify(sw.controller));
}

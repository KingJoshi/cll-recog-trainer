import { waitForSessionWrites } from "../../state/sessionStore.js";

export function showFeatureError() {
  document.getElementById("featureLoadError").hidden = false;
}

// Workbox activates only after all precache requests succeeded. Check the
// current entry hash as well, since the previous worker can still be active.
export function mountOfflineStatus(isIdle) {
  const status = document.getElementById("offlineReady");
  const banner = document.getElementById("featureLoadError");
  document.getElementById("dismissFeatureError").onclick = () => { banner.hidden = true; };
  document.getElementById("retryFeatureLoad").onclick = async () => {
    if (!isIdle() || !await waitForSessionWrites() || !isIdle()) {
      banner.querySelector("span").textContent = "Finish your solve and make sure it has saved before reloading.";
      return;
    }
    location.reload();
  };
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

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

  let timeout = setTimeout(unavailable, 30000);
  async function verify() {
    try {
      if (!sw.controller || sw.controller.state !== "activated") return;
      const cached = await window.caches.match(entry, { ignoreSearch: true });
      if (!cached) return unavailable();
      clearTimeout(timeout);
      status.textContent = "Ready offline · Solve, Learn, Train, Settings and backups";
    } catch {
      unavailable();
    }
  }
  sw.ready.then(verify, unavailable);
  sw.addEventListener("controllerchange", () => {
    if (sw.controller?.state === "activated") void verify();
    else sw.controller?.addEventListener("statechange", verify);
  });
}

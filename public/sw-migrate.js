// Builds from before the update prompt precached Vite's registerSW.js.
// They cannot ask a waiting worker to activate, even on a normal refresh.
// Keep their old activation behavior once, without reloading any open tab.
// Workbox removes the obsolete entry on activation, so later updates wait.
self.addEventListener("install", event => {
  if (!self.registration.active) return;
  event.waitUntil(caches.match("/registerSW.js", { ignoreSearch: true }).then(legacy => {
    if (legacy) return self.skipWaiting();
  }));
});

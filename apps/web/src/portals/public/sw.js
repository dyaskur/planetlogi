// The old combined site saved itself in the browser on this address. Browsers update that copy
// from /sw.js, so this file replaces it, clears its caches, removes itself and reloads the tabs.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))).catch(() => {});
      const tabs = await self.clients.matchAll({ type: "window" });
      await self.registration.unregister();
      // Safari before 16 cannot navigate a tab from here; it moves on its next load.
      await Promise.allSettled(tabs.map(async (tab) => tab.navigate(tab.url)));
    })()
  );
});

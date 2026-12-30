// The old combined site saved itself in the browser on this address. Browsers update that copy
// from /sw.js, so this file replaces it, clears its caches, removes itself and reloads the tabs.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) await caches.delete(key);
      const tabs = await self.clients.matchAll({ type: "window" });
      await self.registration.unregister();
      for (const tab of tabs) void tab.navigate(tab.url);
    })()
  );
});

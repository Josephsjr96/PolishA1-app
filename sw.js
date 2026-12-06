/* Cache this app's complete local shell; online AI remains an optional network feature. */
const CACHE_NAME = "polish-a1-voice-polish-v4";
const SHELL = ["./", "index.html", "app-nav.js", "polish-engine.js", "polish-db.js", "easy-mode.js", "polish-db-additions.js", "voice-input.js?v=voice-pl-20261206-1", "native-guidance.js?v=voice-pl-20261206-1", "speaker-profile.js?v=voice-pl-20261206-1", "NATIVE_SPEAKERS.md", "ai-helper.js?v=voice-pl-20261206-1", "ai-agent.js?v=voice-pl-20261206-1", "manifest.json", "icon-192.png", "icon-512.png", "icon-192-maskable.png", "icon-512-maskable.png"];
const assetURLs = new Set(SHELL.map((path) => new URL(path, self.registration.scope).href));
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll([...assetURLs])).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("polish-a1-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(async (response) => {
      if (response.ok) { const cache = await caches.open(CACHE_NAME); await cache.put(new URL("index.html", self.registration.scope), response.clone()); }
      return response;
    }).catch(async () => (await caches.match(new URL("index.html", self.registration.scope))) || Response.error()));
    return;
  }
  if (!assetURLs.has(url.href)) return;
  const network = fetch(request).then(async (response) => {
    if (response.ok) { const cache = await caches.open(CACHE_NAME); await cache.put(request, response.clone()); }
    return response;
  });
  event.waitUntil(network.catch(() => {}));
  event.respondWith(caches.match(request).then((cached) => cached || network).catch(() => Response.error()));
});

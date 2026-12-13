const scope = self.registration.scope;
const prefix = "atlas-shell:" + scope + ":";
const cacheName = prefix + "__REVISION__";
const files = __PRECACHE__;
const appURL = new URL("index.html", scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(
        files.map(
          (file) => new Request(new URL(file, scope), { cache: "reload" }),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== cacheName)
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(scope)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(
        request.mode === "navigate" ? appURL : request,
      );
      return cached || fetch(request);
    })(),
  );
});

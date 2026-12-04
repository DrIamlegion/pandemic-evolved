/* The offline shell for "Add to Home Screen".
 *
 * The build names every file by its hash, so a list of them written here would be a second copy of
 * `dist/` that could drift from it. Instead the shell caches what the app actually fetches: the
 * navigation answer, the hashed scripts and stylesheets, the icons and the news stills. A navigation
 * is network-first so a redeployed build is never served an older page; everything else is
 * cache-first and refreshed into the same versioned cache.
 *
 * `CACHE` carries the app's version: bump it with a release and `activate` drops every older
 * cache, so a phone cannot keep serving v1.2's files under v1.3's page.
 */
const CACHE = "pandemic-evolved-v1.3.0";
const SHELL = ["", "manifest.webmanifest", "favicon.svg", "icons/icon-192.png", "icons/apple-touch-icon.png"];

// Every file the shell names lives under the app's scope: the same `dist/` is served from a
// domain root and from a GitHub Pages project subpath, so the scope — not a leading slash — is
// what makes these URLs correct at both addresses.
const scoped = (path) => new URL(path, self.registration.scope).href;

// The clips are 700 KB each and there are more than thirty of them: an offline run replays the
// simulation's own bulletins, so the video is not what "launches cleanly" needs cached.
//
// Only same-origin http(s) GETs are ours. Everything else is left to the browser: a `blob:` or
// `data:` URL is MapLibre's parse worker (or an inline image) and has no HTTP headers to re-issue,
// and a cross-origin request — the S3 elevation tiles, a remote tile host — is not ours to cache
// or replay. Answering those from here is what raised the CORS errors in iOS Safari's console.
const cacheable = (request) => {
  if (request.method !== "GET") return false;
  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.includes("/api/")) return false;
  if (url.pathname.endsWith(".mp4")) return false;
  return true;
};

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // One missing icon must not fail the whole install: each file is added on its own.
      await Promise.all(
        SHELL.map((path) =>
          cache.add(scoped(path)).catch(() => undefined),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("pandemic-evolved-") && name !== CACHE)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  // A worker script must never be answered by the cache layer: MapLibre creates its parser from a
  // blob URL, and intercepting it is both pointless and a cross-origin check the engine fails.
  if (request.destination === "worker" || request.destination === "sharedworker") return;
  if (!cacheable(request)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            const cache = await caches.open(CACHE);
            // The shell is one document: the entry page is what an offline launch opens, even
            // when the last address carried a `?seed=…` fixture.
            void cache.put(scoped(""), response.clone());
          }
          return response;
        } catch (error) {
          const cache = await caches.open(CACHE);
          const shell = await cache.match(scoped(""));
          if (shell) return shell;
          throw error;
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) void cache.put(request, response.clone());
      return response;
    })(),
  );
});

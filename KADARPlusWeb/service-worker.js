// KADAR+ offline shell.
//
// BUMP `VERSION` WHENEVER ANY FILE IN `appShell` CHANGES.
// A service worker only reinstalls when its own bytes change, so if this
// constant does not move, the old cache is kept and stale files are served.
const VERSION = "15";
const cacheName = `kadar-plus-shell-v${VERSION}`;

// How long to wait for the network before falling back to the cache.
// Short enough to stay usable on a bad mountain signal, long enough that a
// normal connection always wins.
const networkTimeoutMs = 3000;

const appShell = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./core.js",
  "./engine.js",
  "./storage.js",
  "./recreate.js",
  "./review.js",
  "./escape.js",
  "./gear.js",
  "./catalog.js",
  "./photo-math.js",
  "./manifest.webmanifest",
  "./icon-192.svg",
  "./icon-512.svg",
  "./apple-touch-icon.png"
];

// Code and markup: always try the network first, so a bad build is one reload
// away from being replaced instead of being pinned forever.
const alwaysRevalidate = /\.(?:js|css|html|webmanifest)$/;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // Add entries individually: one 404 must not abort the whole install and
    // leave the app with no offline copy at all.
    await Promise.all(appShell.map(async (url) => {
      try {
        await cache.add(new Request(url, { cache: "reload" }));
      } catch (error) {
        console.warn("[sw] could not pre-cache", url, error);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== cacheName).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Lets the page force an update without the user having to clear site data by
// hand, which was the only recovery route the previous version left.
self.addEventListener("message", (event) => {
  if (event.data === "kadar-plus:reset") {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.registration.unregister();
    })());
  }
});

function fromNetworkWithTimeout(request) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("network timeout")), networkTimeoutMs);
    fetch(request).then(
      (response) => { clearTimeout(timer); resolve(response); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isAppCode = request.mode === "navigate" || alwaysRevalidate.test(url.pathname);

  if (isAppCode) {
    // Network first, cache as backup.
    event.respondWith((async () => {
      try {
        const response = await fromNetworkWithTimeout(request);
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(cacheName).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      } catch {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const shell = await caches.match("./index.html");
          if (shell) return shell;
        }
        return new Response("Offline and nothing cached yet.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
    })());
    return;
  }

  // Everything else (icons, images): cache first, refresh in the background.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(cacheName).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    } catch {
      return new Response("", { status: 504 });
    }
  })());
});

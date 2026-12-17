/* Serves the pinned, gzip-compressed LibreOffice runtime to the WASM loader.
 * Documents never pass through this worker: it only handles four static engine assets.
 */
"use strict";

const VERSION = "0.2.0";
const CACHE_NAME = "doc-to-pdf-engine-" + VERSION;
const ASSETS = {
  "soffice.js": "text/javascript",
  "soffice.wasm": "application/wasm",
  "soffice.data": "application/octet-stream",
  "soffice.data.js.metadata": "application/json"
};

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith("doc-to-pdf-engine-") && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const prefix = new URL("./bin/", self.registration.scope).pathname;
  if (!url.pathname.startsWith(prefix)) return;

  const file = url.pathname.slice(prefix.length);
  const contentType = ASSETS[file];
  if (!contentType) return;

  event.respondWith(serveAsset(event, file, contentType));
});

async function serveAsset(event, file, contentType) {
  const cache = await caches.open(CACHE_NAME);
  const key = new Request(new URL("./bin/" + file + ".gz", self.registration.scope));
  let compressed = await cache.match(key);

  if (!compressed) {
    const response = await fetch(key, { cache: "force-cache" });
    if (!response.ok) {
      return new Response("Could not fetch the local conversion engine asset.", {
        status: 502,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }
    const [forBrowserCache, forWorker] = response.body.tee();
    compressed = new Response(forWorker, {
      status: 200,
      headers: {
        "Content-Type": "application/gzip",
        "Cache-Control": "public, max-age=31536000, immutable"
      }
    });
    event.waitUntil(cache.put(key, compressed));
    compressed = new Response(forBrowserCache, { status: 200, headers: { "Content-Type": "application/gzip" } });
  }

  if (typeof DecompressionStream !== "function") {
    return new Response("This browser cannot decompress the local conversion engine.", { status: 501 });
  }

  const headers = new Headers({
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff"
  });
  const body = compressed.body.pipeThrough(new DecompressionStream("gzip"));
  return new Response(body, { status: 200, headers });
}

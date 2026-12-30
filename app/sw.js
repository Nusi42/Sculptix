// Shows the kept page at once and fetches the newest behind it, for the next visit. A slow or
// stalled connection never holds up a page that is already here. It replaces the kit's
// kit/build/sw.js, which asks the network first and answers only when all of it is stored.
// The cache is only this program's: others share the address, so no other cache is touched.
const CACHE = "Sculptix";
/** Files below this folder never change: a new one has a new name. */
const LASTING = "/ai/";
const PAGE = "./";

/** The newest from the server, past the browser's own copy. */
const newest = (what) => new Request(what, { cache: "no-cache" });

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll([PAGE, "./manifest.webmanifest", "./icon.svg"].map(newest))),
  );
  void self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(self.clients.claim());
});

/** A lasting file is called `name.version.z`: the older versions of this one go. */
const dropOlder = async (cache, url) => {
  const from = url.lastIndexOf(LASTING);
  if (from === -1) return;
  const name = url.slice(0, url.indexOf(".", from) + 1);
  for (const old of await cache.keys())
    if (old.url.startsWith(name) && old.url !== url) await cache.delete(old);
};

/** Keeps an answer. One that breaks off, or a full disk, leaves what was kept before. */
const keep = async (key, answer) => {
  const cache = await caches.open(CACHE);
  await cache.put(key, answer);
  await dropOlder(cache, new URL(key, location.href).href);
};

self.addEventListener("fetch", (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  // However the page was asked for, it is the same one.
  const key = request.mode === "navigate" ? PAGE : request.url;
  const kept = caches.open(CACHE).then((c) => c.match(key));
  const fetched = kept.then((copy) => {
    if (copy && url.pathname.includes(LASTING)) return undefined;
    return fetch(copy ? newest(request.url) : request);
  });
  e.waitUntil(
    fetched
      .then((answer) => (answer?.ok ? keep(key, answer.clone()) : undefined))
      .catch(() => undefined),
  );
  e.respondWith(kept.then(async (copy) => copy ?? (await fetched) ?? Response.error()));
});

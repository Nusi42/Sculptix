// Shows the kept page at once and fetches the newest behind it, for the next visit: a slow
// or stalled connection never holds up a page that is here already.
// oneFile() in one-file.ts fills in the two names. The cache is only this program's:
// others share the address, so no other cache is touched.
const CACHE = "{{name}}";
/** Files below this folder never change: a new one has a new name. Empty for none. */
const LASTING = "{{lasting}}";

const lasts = (url) => LASTING !== "" && url.includes(LASTING);
/** What the server has now, past the browser's own copy. */
const newest = (what) => new Request(what, { cache: "no-cache" });

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(["./", "./manifest.webmanifest", "./icon.svg"].map(newest))),
  );
  void self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(self.clients.claim());
});

/** A lasting file is called `name.version.z`: the older versions of this one go. */
const dropOlder = async (cache, url) => {
  const name = url.slice(0, url.indexOf(".", url.lastIndexOf(LASTING)) + 1);
  for (const old of await cache.keys())
    if (old.url.startsWith(name) && old.url !== url) await cache.delete(old);
};

/** Keeps an answer. `had` is whether there is an older copy of it. */
const keep = async (key, answer, had) => {
  // One that was redirected cannot be shown as a page later, and a part is not the file.
  if (answer.status !== 200 || answer.redirected) return;
  const again = answer.clone();
  // If the connection breaks off, this fails, and the older copy stays.
  if (had) await answer.clone().arrayBuffer();
  const cache = await caches.open(CACHE);
  if (lasts(key)) await dropOlder(cache, key);
  try {
    await cache.put(key, answer);
  } catch (error) {
    if (!had) throw error;
    // The disk is full. The older copy goes, or it would be shown for ever.
    await cache.delete(key);
    await cache.put(key, again);
  }
};

self.addEventListener("fetch", (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  // A page is the same one whatever stands behind its address.
  const key = request.mode === "navigate" ? url.origin + url.pathname : request.url;
  const kept = caches
    .open(CACHE)
    .then((c) => c.match(key))
    .catch(() => undefined);
  const fetched = kept.then((copy) => {
    if (copy && lasts(url.pathname)) return undefined;
    return fetch(copy ? newest(request.url) : request);
  });
  // Cloned here, before the browser reads it.
  const copied = fetched.then((answer) => answer?.clone());
  e.waitUntil(
    Promise.all([kept, copied])
      .then(([copy, answer]) => answer && keep(key, answer, copy !== undefined))
      .catch(() => undefined),
  );
  e.respondWith(
    kept.then(
      (copy) =>
        copy ??
        fetched.catch(
          async () => (await caches.match(request, { ignoreSearch: true })) ?? Response.error(),
        ),
    ),
  );
});

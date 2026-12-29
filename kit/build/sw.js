// Keeps the last page for visits without a network. With one, the newest page is used.
// oneFile() in one-file.ts fills in the two names. The cache is only this program's:
// others share the address, so no other cache is touched.
const CACHE = "{{name}}";
/** Files below this folder never change: a new one has a new name. Empty for none. */
const LASTING = "{{lasting}}";

const keep = async (request, answer) => (await caches.open(CACHE)).put(request, answer);

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(["./", "./manifest.webmanifest", "./icon.svg"])),
  );
  void self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(self.clients.claim());
});

/** A lasting file is called `name.version.z`: the older versions of this one go. */
const dropOlder = async (url) => {
  const from = LASTING === "" ? -1 : url.lastIndexOf(LASTING);
  if (from === -1) return;
  const name = url.slice(0, url.indexOf(".", from) + 1);
  const cache = await caches.open(CACHE);
  for (const old of await cache.keys())
    if (old.url.startsWith(name) && old.url !== url) await cache.delete(old);
};

const fetched = (request) =>
  fetch(request).then(async (answer) => {
    // Where the copy cannot be kept, as with a full disk, the answer still counts.
    if (answer.ok) {
      await dropOlder(request.url).catch(() => undefined);
      await keep(request, answer.clone()).catch(() => undefined);
    }
    return answer;
  });

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (LASTING !== "" && url.pathname.includes(LASTING)) {
    e.respondWith(caches.match(e.request).then((kept) => kept ?? fetched(e.request)));
    return;
  }
  e.respondWith(
    fetched(e.request).catch(
      async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error(),
    ),
  );
});

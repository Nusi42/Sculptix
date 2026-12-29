// Keeps the last page for visits without a network. With one, the newest page is used.
const CACHE = "Sculptix";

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

/** An AI file is called `name.version.z`: the older versions of this one go. */
const dropOlder = async (url) => {
  const name = /^.*\/ai\/[^./]+\./.exec(url)?.[0];
  if (name === undefined) return;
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
  // The AI's files are large, and a new one has a new name: once is enough.
  if (url.pathname.includes("/ai/")) {
    e.respondWith(caches.match(e.request).then((kept) => kept ?? fetched(e.request)));
    return;
  }
  e.respondWith(
    fetched(e.request).catch(
      async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error(),
    ),
  );
});

// Keeps the last page for visits without a network. With one, the newest is used.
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
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(async (answer) => {
        // Where the copy cannot be kept, as with a full disk, the answer still counts.
        if (answer.ok) await keep(e.request, answer.clone()).catch(() => undefined);
        return answer;
      })
      .catch(
        async () => (await caches.match(e.request, { ignoreSearch: true })) ?? Response.error(),
      ),
  );
});

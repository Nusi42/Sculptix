// The service worker of the website, run with a cache made up for it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const SITE = "https://example.org/app";

test("a new version of an AI file takes the place of the old one", async () => {
  const kept = new Map<string, Response>(
    ["ai/depth.1.z", "ai/decoder.1.z", ""].map((f) => [`${SITE}/${f}`, new Response(f)] as const),
  );
  const cache = {
    keys: () => Promise.resolve([...kept.keys()].map((url) => ({ url }))),
    delete: ({ url }: { url: string }) => Promise.resolve(kept.delete(url)),
    put: ({ url }: { url: string }, answer: Response) => Promise.resolve(kept.set(url, answer)),
  };
  let onFetch: (e: object) => void = () => undefined;
  const self = {
    addEventListener: (name: string, f: typeof onFetch) => {
      if (name === "fetch") onFetch = f;
    },
  };
  runInNewContext(readFileSync(new URL("../app/public/sw.js", import.meta.url), "utf8"), {
    self,
    URL,
    Response,
    location: { origin: "https://example.org" },
    caches: { open: () => Promise.resolve(cache), match: () => Promise.resolve(undefined) },
    fetch: () => Promise.resolve(new Response("new")),
  });
  let answer: Promise<Response> | undefined;
  onFetch({
    request: { method: "GET", url: `${SITE}/ai/depth.2.z` },
    respondWith: (a: Promise<Response>) => (answer = a),
  });
  assert.equal(await (await answer)?.text(), "new");
  assert.deepEqual(
    [...kept.keys()].map((url) => url.slice(SITE.length)),
    ["/ai/decoder.1.z", "/", "/ai/depth.2.z"],
  );
});

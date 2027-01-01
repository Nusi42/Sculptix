// The website as tests need it: served from disk, and gone, slow or broken when they say so.
// It tests `sw.js`, which keeps a copy of the page in the browser.
import type { BrowserContext, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

export interface Site {
  url: string;
  /** How the page itself is answered: not at all when "silent", half of it when "broken". */
  how: "well" | "silent" | "broken";
  /** Changes a file on its way, by its name such as "index.html". */
  change: ((name: string, content: string) => string) | undefined;
  stop: () => void;
}

/** Serves what was built into this folder. */
export async function serveSite(folder: string): Promise<Site> {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const name = path === "/" ? "index.html" : path.slice(1);
    let bytes: Buffer;
    try {
      // `URL` has taken out every "..".
      bytes = readFileSync(`${folder}/${name}`);
    } catch {
      response.writeHead(404).end();
      return;
    }
    const isText = extname(name) in TYPES;
    if (isText && site.change) bytes = Buffer.from(site.change(name, bytes.toString("utf8")));
    const isPage = name === "index.html";
    if (isPage && site.how === "silent") return;
    response.writeHead(200, {
      "content-type": TYPES[extname(name)] ?? "application/octet-stream",
      "content-length": bytes.length,
    });
    if (isPage && site.how === "broken") {
      response.write(bytes.subarray(0, bytes.length / 2));
      setTimeout(() => response.destroy(), 100);
    } else response.end(bytes);
  });
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done);
  });
  const site: Site = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    how: "well",
    change: undefined,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
  return site;
}

/**
 * Whether the website opens at once from its copy, however bad the connection is, shows a newer
 * version one visit later, and never stays an old one where no copy can be kept. `before` runs on
 * every page that is opened, as `asUsual` does, and `ready` waits until the page works. A line for each fault, to be compared with an empty list.
 */
export async function copyFaults(
  context: BrowserContext,
  o: {
    folder: string;
    before: (page: Page) => Promise<unknown>;
    ready: (page: Page) => Promise<unknown>;
  },
): Promise<string[]> {
  const faults: string[] = [];
  const site = await serveSite(o.folder);
  let version = "first";
  const marked = (name: string, content: string) =>
    name === "index.html" ? content.replace("<html ", `<html data-copy="${version}" `) : content;
  site.change = marked;
  /** Which version is shown; none when the page does not open. */
  const visit = async (query = "", works = false): Promise<string> => {
    const page = await context.newPage();
    try {
      await o.before(page);
      await page.goto(site.url + query, {
        waitUntil: works ? "load" : "commit",
        timeout: works ? 30_000 : 5_000,
      });
      if (works) await o.ready(page);
      // Its copy is made after the first visit has begun.
      const copies = await page.evaluate(() =>
        Promise.race([
          navigator.serviceWorker.ready.then(() => true),
          new Promise<boolean>((done) => {
            setTimeout(done, 10_000, false);
          }),
        ]),
      );
      if (!copies) return "a page without a copy";
      return await page.evaluate(() => document.documentElement.dataset.copy ?? "no version");
    } catch (e) {
      return `nothing (${e instanceof Error ? (e.message.split("\n")[0] ?? "") : String(e)})`;
    } finally {
      await page.close();
    }
  };
  const expect = (what: string, is: string, should: string) => {
    if (is !== should) faults.push(`${what}: ${is} in place of ${should}`);
  };
  /** The copy is renewed behind the page, so this may take some visits. */
  const comes = async (what: string, should: string) => {
    let is = "";
    for (let i = 0; i < 20 && is !== should; i++) {
      is = await visit();
      if (is !== should) await pause(100);
    }
    expect(what, is, should);
  };
  try {
    expect("the first visit", await visit("", true), "first");
    // All others would fail for the same reason.
    if (faults.length > 0) return faults;
    for (site.how of ["silent", "broken"] as const)
      expect(`a ${site.how} connection`, await visit("?a"), "first");
    await context.setOffline(true);
    expect("no connection", await visit("", true), "first");
    await context.setOffline(false);
    [site.how, version] = ["well", "second"];
    expect("the visit after a new version came out", await visit(), "first");
    await comes("the visits after that", "second");
    // Another address is another site, without a copy.
    site.url = site.url.replace("127.0.0.1", "localhost");
    site.change = (name, content) =>
      name === "sw.js"
        ? `Cache.prototype.put = () => Promise.reject(new Error("full"));${content}`
        : marked(name, content);
    expect("the first visit with a full disk", await visit(), "second");
    version = "third";
    await comes("the visits with a full disk", "third");
  } finally {
    await context.setOffline(false);
    site.stop();
  }
  return faults;
}

/**
 * Whether the page also starts as `npm run dev` shows it: unbundled, where something used before
 * it is there is an error that the build may hide. `before` and `ready` are as in `copyFaults`.
 */
export async function devFaults(
  page: Page,
  o: {
    before: (page: Page) => Promise<unknown>;
    ready: (page: Page) => Promise<unknown>;
  },
): Promise<string[]> {
  const faults: string[] = [];
  page.on("pageerror", (e) => faults.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) faults.push(`${new URL(r.url()).pathname} is not there: ${r.status()}`);
  });
  // The page deals with a worker that ends, and may get ready all the same.
  page.on("console", (m) => {
    if (m.type() === "error" && m.text().startsWith("worker: ")) faults.push(m.text());
  });
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(...given: ConstructorParameters<typeof Worker>) {
        super(...given);
        this.addEventListener("error", (e) => {
          console.error(`worker: ${e.message || "does not start"}`);
        });
      }
    };
  });
  const vite = await import("vite");
  const server = await vite.createServer({
    // Its own, as somebody may be working with the other one.
    cacheDir: resolve("node_modules/.vite-test"),
    // What is installed may lie elsewhere, behind a link.
    server: { host: "127.0.0.1", port: 0, fs: { strict: false } },
    logLevel: "error",
    // Else it gives the page for whatever is missing.
    appType: "mpa",
  });
  try {
    await server.listen();
    await o.before(page);
    const url = server.resolvedUrls?.local[0];
    if (url === undefined) return ["the server did not start"];
    const answer = await page.goto(url);
    if (!answer?.ok()) return [`the server has no page: ${answer?.status() ?? "no answer"}`];
    await o.ready(page).catch(() => faults.push("the page does not get ready"));
  } finally {
    await page.close();
    await server.close();
  }
  return faults;
}

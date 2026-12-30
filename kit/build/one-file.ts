// Builds a program that is one HTML file.
import { readFileSync } from "node:fs";
import type { Plugin, UserConfig } from "vite";

/**
 * Puts the scripts and styles into index.html. That one file is the whole
 * program, opened from disk or served by any web server. Beside it lies the
 * service worker that keeps the page, to show it at once and without a network; `lasting` is a
 * folder of files that never change and are loaded once, "/ai/", or "" for none.
 */
export function oneFile({ lasting }: { lasting: string }): Plugin {
  return {
    name: "one-file",
    enforce: "post",
    apply: "build",
    generateBundle(_, bundle) {
      const { name } = JSON.parse(readFileSync("kit.config.json", "utf8")) as { name: string };
      const worker = readFileSync(new URL("sw.js", import.meta.url), "utf8");
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: worker
          .replace('"{{name}}"', () => JSON.stringify(name))
          .replace('"{{lasting}}"', () => JSON.stringify(lasting)),
      });
      const page = bundle["index.html"];
      if (page?.type !== "asset") throw new Error("the build made no index.html");
      let html = String(page.source);
      const put = (tag: RegExp, text: string, name: string) => {
        if (!tag.test(html)) throw new Error(`index.html does not load ${name}`);
        // A function, because `$&` in the text would mean something.
        html = html.replace(tag, () => text);
        delete bundle[name];
      };
      for (const [asset, file] of Object.entries(bundle)) {
        const at = asset.replaceAll(".", "\\.");
        if (file.type === "chunk" && file.isEntry) {
          const code = file.code.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--");
          put(
            new RegExp(`<script[^>]*src="[^"]*${at}"[^>]*></script>`),
            `<script type="module">${code}</script>`,
            asset,
          );
        } else if (asset.endsWith(".css") && file.type === "asset") {
          put(
            new RegExp(`<link[^>]*href="[^"]*${at}"[^>]*>`),
            `<style>${String(file.source)}</style>`,
            asset,
          );
        }
      }
      // The icon is inside too: beside a file on the disk there is none.
      page.source = html.replace(
        "</head>",
        `<link rel="icon" href="data:image/svg+xml;base64,${readFileSync("app/public/icon.svg").toString("base64")}" /><link rel="manifest" href="./manifest.webmanifest" /></head>`,
      );
    },
  };
}

/**
 * What the Vite settings of every such program share: the page lives in app/, its
 * build in dist/, and `VERSION` is the one of package.json.
 */
export function pageBuild(define: Record<string, string> = {}, limit = 4000): UserConfig {
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  return {
    root: "app",
    base: "./",
    clearScreen: false,
    define: { VERSION: JSON.stringify(version), ...define },
    worker: { format: "iife" },
    build: {
      outDir: "../dist",
      emptyOutDir: true,
      target: "es2022",
      // Everything goes into the page, a geometry library too.
      assetsInlineLimit: () => true,
      modulePreload: false,
      chunkSizeWarningLimit: limit,
      rolldownOptions: { output: { codeSplitting: false } },
    },
  };
}

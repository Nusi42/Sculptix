import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

/**
 * Puts the scripts and styles into index.html. That one file is the whole
 * program, opened from disk or served by any web server.
 */
function oneFile(): Plugin {
  return {
    name: "one-file",
    enforce: "post",
    apply: "build",
    generateBundle(_, bundle) {
      const page = bundle["index.html"];
      if (page?.type !== "asset") throw new Error("the build made no index.html");
      let html = String(page.source);
      const put = (tag: RegExp, text: string, name: string) => {
        if (!tag.test(html)) throw new Error(`index.html does not load ${name}`);
        // A function, because `$&` in the text would mean something.
        html = html.replace(tag, () => text);
        delete bundle[name];
      };
      for (const [name, file] of Object.entries(bundle)) {
        const at = name.replaceAll(".", "\\.");
        if (file.type === "chunk" && file.isEntry) {
          const code = file.code.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--");
          put(
            new RegExp(`<script[^>]*src="[^"]*${at}"[^>]*></script>`),
            `<script type="module">${code}</script>`,
            name,
          );
        } else if (name.endsWith(".css") && file.type === "asset") {
          put(
            new RegExp(`<link[^>]*href="[^"]*${at}"[^>]*>`),
            `<style>${String(file.source)}</style>`,
            name,
          );
        }
      }
      page.source = html.replace(
        "</head>",
        `<link rel="icon" href="./icon.svg" /><link rel="manifest" href="./manifest.webmanifest" /></head>`,
      );
    },
  };
}

// The page lives in app/, its build in dist/.
export default defineConfig({
  root: "app",
  base: "./",
  clearScreen: false,
  define: { VERSION: JSON.stringify(version) },
  plugins: [oneFile()],
  worker: { format: "iife" },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
    // Everything goes into the page, the geometry library too.
    assetsInlineLimit: () => true,
    modulePreload: false,
    chunkSizeWarningLimit: 4000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});

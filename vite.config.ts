import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { defineConfig, type Plugin } from "vite";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const models = JSON.parse(readFileSync("scripts/models.json", "utf8")) as Record<
  string,
  { file: string; sha256: string }
>;
const runtime = JSON.parse(readFileSync("node_modules/onnxruntime-web/package.json", "utf8")) as {
  version: string;
};

/** What the AI needs: packed files whose names change with their content, so they can be kept. */
const AI = [
  ...Object.entries(models).map(([key, { file, sha256 }]) => ({
    key,
    from: `models/${file}`,
    name: `${key}.${sha256.slice(0, 8)}.z`,
  })),
  {
    key: "runtime",
    from: "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
    name: `runtime.${runtime.version}.z`,
  },
];
const packed = (from: string): Buffer => {
  try {
    return deflateRawSync(readFileSync(from));
  } catch {
    throw new Error(`${from} is missing: run "npm run models" first`);
  }
};

/** Puts the scripts and styles into index.html. */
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
        `<link rel="icon" href="data:image/svg+xml;base64,${readFileSync("app/public/icon.svg").toString("base64")}" /><link rel="manifest" href="./manifest.webmanifest" /></head>`,
      );
    },
  };
}

/**
 * The AI's files. The website keeps them beside the page and loads them when
 * they are needed (dist/site/). The program for the disk holds them itself
 * (dist/index.html), after everything else, so that the page shows at once.
 */
function withAi(): Plugin {
  return {
    name: "with-ai",
    configureServer(server) {
      server.middlewares.use("/ai/", (request, response, next) => {
        const found = AI.find((a) => request.url?.slice(1) === a.name);
        if (!found) return next();
        response.end(packed(found.from));
      });
    },
    writeBundle() {
      const html = readFileSync("dist/index.html", "utf8");
      mkdirSync("dist/site/ai", { recursive: true });
      cpSync("app/public", "dist/site", { recursive: true });
      writeFileSync("dist/site/index.html", html);
      const inside = AI.map(({ from, name }) => {
        const bytes = packed(from);
        writeFileSync(`dist/site/ai/${name}`, bytes);
        return `<script type="text/plain" data-ai="${name}">${bytes.toString("base64")}</script>`;
      });
      writeFileSync(
        "dist/index.html",
        html.replace("</body>", () => `${inside.join("\n")}\n</body>`),
      );
    },
  };
}

/** The AI's runtime gets its WebAssembly from us, so the build does not put in a second one. */
function withoutRuntime(): Plugin {
  return {
    name: "without-runtime",
    enforce: "pre",
    transform(code, id) {
      if (!/onnxruntime-web.*\.mjs/.test(id)) return undefined;
      return {
        code: code.replace(
          /new URL\("[^"]*\.wasm",\s*import\.meta\.url\)/g,
          'new URL("about:blank")',
        ),
        map: null,
      };
    },
  };
}

// The page lives in app/, its build in dist/.
export default defineConfig({
  root: "app",
  base: "./",
  clearScreen: false,
  define: {
    VERSION: JSON.stringify(version),
    AI_FILES: JSON.stringify(Object.fromEntries(AI.map((a) => [a.key, a.name]))),
  },
  plugins: [oneFile(), withAi()],
  worker: { format: "iife", plugins: () => [withoutRuntime()] },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
    // Everything goes into the page, the geometry library too.
    assetsInlineLimit: () => true,
    modulePreload: false,
    chunkSizeWarningLimit: 6000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});

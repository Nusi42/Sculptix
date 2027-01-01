// The picture in the about box: solids of the program, drawn by the 3D view of every program.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import type { Page } from "@playwright/test";
import { createServer } from "vite";
import type { Shown } from "../view/solids.ts";

/** A solid in one colour, where it stands in the picture. */
export type Posed = Pick<Shown, "positions" | "triangles" | "ups" | "edges"> & { colour: string };

/**
 * Writes the picture to `to`, from the top folder of the program. `zoom` is how large the solids
 * are drawn: try it until they fill the picture.
 */
export async function recordAbout(
  page: Page,
  solids: readonly Posed[],
  { zoom, to = "docs/media/about.png" }: { zoom: number; to?: string },
): Promise<void> {
  // Only plain lists get through to the page.
  const plain = solids.map(({ colour, positions, triangles, ups, edges }) => ({
    ...{ colour, positions: [...positions], triangles: [...triangles] },
    ...{ ups: [...ups], edges: [...edges] },
  }));
  const server = await createServer({ configFile: false, root: ".", logLevel: "error" });
  try {
    await server.listen();
    const here = relative(".", import.meta.dirname).replaceAll("\\", "/");
    await page.setViewportSize({ width: 920, height: 560 });
    await page.goto(`${server.resolvedUrls?.local[0] ?? ""}${here}/about.html`);
    await page.waitForFunction(() => "showScene" in globalThis);
    const picture = await page.evaluate(
      async ({ all, zoom }) => {
        const { showScene } = globalThis as unknown as {
          showScene: (solids: object[], zoom: number) => void;
        };
        showScene(
          all.map((p) => ({
            ...p,
            positions: new Float32Array(p.positions),
            triangles: new Uint32Array(p.triangles),
            ups: new Int16Array(p.ups),
            edges: new Float32Array(p.edges),
          })),
          zoom,
        );
        // The canvas is read in the frame it is drawn in.
        return new Promise<string>((done) => {
          requestAnimationFrame(() => {
            done(document.querySelector("canvas")?.toDataURL("image/png") ?? "");
          });
        });
      },
      { all: plain, zoom },
    );
    const bytes = Buffer.from(picture.split(",")[1] ?? "", "base64");
    if (bytes.length < 5000) throw new Error("the picture is empty");
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, bytes);
    console.log(`${to}: ${Math.round(bytes.length / 1024)} KiB`);
  } finally {
    await server.close();
  }
}

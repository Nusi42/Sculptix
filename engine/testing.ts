// What several tests need.
import { readFileSync } from "node:fs";
import { build, settled, type Built, type PartMesh, type Share } from "./build.ts";
import { DEFAULTS, type Design } from "./design.ts";
import { adjusted, paintOf, type Paint } from "./paint.ts";
import { brightness, grid, type Grid } from "./raster.ts";
import { gainOf, plainLayer, shapeOf } from "./relief.ts";

export const wasm = new Uint8Array(
  readFileSync(new URL("../node_modules/manifold-3d/manifold.wasm", import.meta.url)),
);

/** A red ball before a blue wall that gets lighter upwards; the ball is layer 1. */
export function ball(width = 80, height = 60) {
  const data = new Uint8ClampedArray(width * height * 4);
  const depth = grid(width, height);
  const labels = new Uint8Array(width * height);
  for (let i = 0; i < labels.length; i++) {
    const [x, y] = [i % width, Math.floor(i / width)];
    const r = Math.hypot(x - width / 2, y - height / 2) / (height / 3);
    const within = r < 1;
    labels[i] = within ? 1 : 0;
    depth.at[i] = within ? 0.5 + 0.5 * Math.sqrt(1 - r * r) : 0.1;
    const v = 200 - (140 * y) / height;
    data.set(within ? [200, 40, 30, 255] : [v * 0.4, v * 0.6, v, 255], i * 4);
  }
  return { picture: { width, height, data }, depth, labels };
}

export const design = (part: Partial<Design> = {}): Design => ({
  ...DEFAULTS,
  layers: [plainLayer("Background"), plainLayer("Ball")],
  width: 80,
  fineness: 1,
  ...part,
});

export interface Made {
  s: Design;
  paint: Paint;
  heights: Grid;
  built: Built;
}

/** The ball as a print. */
export async function made(part: Partial<Design> = {}, share?: Share): Promise<Made> {
  const { picture, depth, labels } = ball();
  const s = design(part);
  const own = settled(s).design;
  const seen = adjusted(picture, own);
  const light = brightness(seen);
  const relief = shapeOf({ light, gain: gainOf(brightness(picture)), depth, labels }, own);
  const { paint, heights } = paintOf(seen, light, relief, own, labels);
  return {
    s,
    paint,
    heights,
    built: await build(wasm, { design: own, heights, paint, light, labels }, share),
  };
}

/** The volume a mesh encloses; every edge has to be there once in each direction. */
export function volumeOf(mesh: Pick<PartMesh, "positions" | "triangles">): number {
  const { positions: p, triangles: t } = mesh;
  const edges = new Map<string, number>();
  let six = 0;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i] * 3, t[i + 1] * 3, t[i + 2] * 3];
    six +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    for (const [u, v] of [
      [t[i], t[i + 1]],
      [t[i + 1], t[i + 2]],
      [t[i + 2], t[i]],
    ]) {
      const [key, way] = u < v ? [`${u} ${v}`, 1] : [`${v} ${u}`, -1];
      edges.set(key, (edges.get(key) ?? 0) + way);
    }
  }
  if ([...edges.values()].some((n) => n !== 0)) throw new Error("the mesh is open");
  return six / 6;
}

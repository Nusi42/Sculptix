// Selections: masks of 0 and 1, one for each point of the picture.
import { oklab, squared, type Lab } from "./colour.ts";
import {
  blur,
  evened,
  grid,
  guided,
  resize,
  withoutSpecks,
  type Grid,
  type Pixels,
} from "./raster.ts";
import { under } from "./sculpt.ts";

export type How = "new" | "add" | "remove";

/** `mask` with `more` put to it or taken from it. */
export function combined(mask: Uint8Array | undefined, more: Uint8Array, how: How): Uint8Array {
  if (!mask || how === "new") return how === "remove" ? new Uint8Array(more.length) : more;
  return mask.map((v, i) => (more[i] ? (how === "add" ? 1 : 0) : v));
}

/** What looks like the point clicked on and hangs together with it. */
export function wand(p: Pixels, x: number, y: number, tolerance: number): Uint8Array {
  const { width, height, data } = p;
  const lab = (i: number): Lab => oklab([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
  const start = y * width + x;
  const first = lab(start);
  const most = (0.01 + tolerance * 0.35) ** 2;
  const out = new Uint8Array(width * height);
  const open = [start];
  out[start] = 1;
  for (let i = open.pop(); i !== undefined; i = open.pop()) {
    const u = i % width;
    for (const j of [u > 0 ? i - 1 : -1, u < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= out.length || out[j] || squared(lab(j), first) > most) continue;
      out[j] = 1;
      open.push(j);
    }
  }
  return evened(out, width, 1);
}

/** Everything at least as near as the point clicked on, that hangs together with it. */
export function nearer(depth: Grid, x: number, y: number, tolerance: number): Uint8Array {
  const { width, at } = depth;
  const start = y * width + x;
  const least = at[start] - 0.02 - tolerance * 0.3;
  const out = new Uint8Array(at.length);
  const open = [start];
  out[start] = 1;
  for (let i = open.pop(); i !== undefined; i = open.pop()) {
    const u = i % width;
    for (const j of [u > 0 ? i - 1 : -1, u < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= at.length || out[j] || at[j] < least) continue;
      out[j] = 1;
      open.push(j);
    }
  }
  return out;
}

export function dabMask(
  mask: Uint8Array,
  width: number,
  x: number,
  y: number,
  r: number,
  on: boolean,
): void {
  const box = under(width, mask.length / width, x, y, r);
  for (let v = box.y0; v <= box.y1; v++)
    for (let u = box.x0; u <= box.x1; u++)
      if (Math.hypot(u - x, v - y) <= r) mask[v * width + u] = on ? 1 : 0;
}

/** From the AI's small, soft mask to a sharp one that follows the picture's edges. */
export function sharpMask(soft: Grid, light: Grid): Uint8Array {
  const { width, height } = light;
  const large = resize(soft, width, height);
  const near = grid(
    width,
    height,
    large.at.map((v) => 1 / (1 + Math.exp(-v))),
  );
  const r = Math.max(2, Math.round(Math.max(width, height) / 200));
  const snapped = blur(guided(near, light, r, 0.0005), 0.8);
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = snapped.at[i] > 0.5 ? 1 : 0;
  return withoutSpecks(mask, width, Math.round((width * height) / 3000));
}

/** A selection made `by` points larger, or smaller with a negative number. */
export function grown(mask: Uint8Array, width: number, by: number): Uint8Array {
  if (by === 0) return mask;
  const soft = blur(grid(width, mask.length / width, Float32Array.from(mask)), Math.abs(by));
  const from = by > 0 ? 0.16 : 0.84;
  return Uint8Array.from(soft.at, (v) => (v > from ? 1 : 0));
}

/** The heights where a depth map falls apart best, for `count` layers (k-means on one axis). */
export function depthSteps(depth: Grid, count: number): number[] {
  const step = Math.max(1, Math.floor(depth.at.length / 20_000));
  const values = depth.at.filter((_, i) => i % step === 0).sort();
  let centres = Array.from(
    { length: count },
    (_, k) => values[Math.floor(((k + 0.5) / count) * values.length)],
  );
  for (let round = 0; round < 25; round++) {
    const sum = new Array<number>(count).fill(0);
    const n = new Array<number>(count).fill(0);
    for (const v of values) {
      let best = 0;
      for (let k = 1; k < count; k++)
        if (Math.abs(v - centres[k]) < Math.abs(v - centres[best])) best = k;
      sum[best] += v;
      n[best]++;
    }
    centres = centres.map((c, k) => (n[k] ? sum[k] / n[k] : c));
  }
  centres.sort((a, b) => a - b);
  return centres.slice(1).map((c, k) => (c + centres[k]) / 2);
}

/** Every point's layer when the depth is cut at `steps`, small bits joined to what is around them. */
export function byDepth(depth: Grid, steps: readonly number[]): Uint8Array {
  const labels = Uint8Array.from(depth.at, (v) => steps.filter((s) => v > s).length);
  const least = Math.round(depth.at.length / 400);
  return withoutSpecks(evened(labels, depth.width, 2), depth.width, least);
}

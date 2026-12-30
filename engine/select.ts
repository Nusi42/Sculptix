// Selections: masks of 0 and 1, one for each point of the picture.
import { oklab, squared, type Lab } from "../kit/print/colour.ts";
import { blur, grid, guided, resize, type Grid, type Pixels } from "./raster.ts";
import { evened, withoutSpecks } from "../kit/print/labels.ts";
import { under } from "./sculpt.ts";

export type How = "new" | "add" | "remove" | "cross";

/** `mask` with `more` put to it, taken from it, or only what is in both. */
export function combined(mask: Uint8Array | undefined, more: Uint8Array, how: How): Uint8Array {
  if (!mask || how === "new")
    return how === "remove" || how === "cross" ? new Uint8Array(more.length) : more;
  if (how === "cross") return mask.map((v, i) => (more[i] ? v : 0));
  return mask.map((v, i) => (more[i] ? (how === "add" ? 1 : 0) : v));
}

/** What lies between two corners, or in the ellipse that fits there. */
export function boxMask(
  width: number,
  height: number,
  [x0, y0]: readonly [number, number],
  [x1, y1]: readonly [number, number],
  round = false,
): Uint8Array {
  const out = new Uint8Array(width * height);
  const [left, right] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [top, low] = [Math.min(y0, y1), Math.max(y0, y1)];
  const [cx, cy] = [(left + right) / 2, (top + low) / 2];
  const [rx, ry] = [Math.max(0.5, (right - left) / 2), Math.max(0.5, (low - top) / 2)];
  for (let y = Math.max(0, Math.ceil(top)); y <= Math.min(height - 1, low); y++)
    for (let x = Math.max(0, Math.ceil(left)); x <= Math.min(width - 1, right); x++)
      if (!round || ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) out[y * width + x] = 1;
  return out;
}

/** What a closed line goes around. */
export function lassoMask(
  width: number,
  height: number,
  line: readonly (readonly [number, number])[],
): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const at: number[] = [];
    line.forEach(([ax, ay], i) => {
      const [bx, by] = line[(i + 1) % line.length];
      if (ay > y !== by > y) at.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
    });
    at.sort((a, b) => a - b);
    for (let i = 0; i + 1 < at.length; i += 2)
      for (let x = Math.max(0, Math.ceil(at[i])); x <= Math.min(width - 1, at[i + 1]); x++)
        out[y * width + x] = 1;
  }
  return out;
}

/** Without small holes and small islands. */
export const tidied = (mask: Uint8Array, width: number): Uint8Array =>
  withoutSpecks(mask, width, Math.round(mask.length / 150));

/** What looks like the point clicked on; with `touching` only what hangs together with it. */
export function wand(
  p: Pixels,
  x: number,
  y: number,
  tolerance: number,
  touching = true,
): Uint8Array {
  const { width, height, data } = p;
  const lab = (i: number): Lab => oklab([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
  const start = y * width + x;
  const first = lab(start);
  const most = (0.01 + tolerance * 0.35) ** 2;
  const out = new Uint8Array(width * height);
  if (!touching) {
    for (let i = 0; i < out.length; i++) out[i] = squared(lab(i), first) > most ? 0 : 1;
    return evened(out, width, 1);
  }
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

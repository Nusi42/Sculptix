// The brushes. They change what was added by hand (`edit`) and never the shape
// below it, so every setting still works after sculpting.
import { MOST } from "./relief.ts";
import { clamp, mix, type Grid } from "./raster.ts";

export const BRUSHES = ["raise", "lower", "smooth", "flatten", "sharpen", "restore"] as const;
export type Brush = (typeof BRUSHES)[number];

export interface Stroke {
  brush: Brush;
  /** In points. */
  radius: number;
  /** 0 to 1. */
  strength: number;
  /** The height that `flatten` aims at: the one where the stroke began. */
  level: number;
  /** Only points marked here change; undefined for all. */
  only?: Uint8Array;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The part of a grid a round brush covers. */
export function under(width: number, height: number, x: number, y: number, r: number): Box {
  return {
    x0: Math.max(0, Math.floor(x - r)),
    y0: Math.max(0, Math.floor(y - r)),
    x1: Math.min(width - 1, Math.ceil(x + r)),
    y1: Math.min(height - 1, Math.ceil(y + r)),
  };
}

/** One dab. `shape` is the relief below, `edit` what was added; returns what changed. */
export function dab(shape: Grid, edit: Float32Array, x: number, y: number, s: Stroke): Box {
  const { width, height } = shape;
  const box = under(width, height, x, y, s.radius);
  const total = (i: number) => clamp(shape.at[i] + edit[i], 0, MOST);
  // Smoothing reads what was there before the dab.
  const wide = box.x1 - box.x0 + 1;
  const averaging = s.brush === "smooth" || s.brush === "sharpen";
  const mean = averaging
    ? means(shape, edit, box, Math.max(1, Math.round(s.radius / 8)))
    : undefined;
  for (let v = box.y0; v <= box.y1; v++)
    for (let u = box.x0; u <= box.x1; u++) {
      const i = v * width + u;
      const d = Math.hypot(u - x, v - y) / s.radius;
      if (d >= 1 || (s.only && !s.only[i])) continue;
      const much = (1 - d * d) ** 2 * s.strength;
      const now = total(i);
      let to = now;
      switch (s.brush) {
        case "raise":
          to = now + much * 0.06;
          break;
        case "lower":
          to = now - much * 0.06;
          break;
        case "flatten":
          to = mix(now, s.level, much * 0.5);
          break;
        case "smooth":
          to = mix(now, mean?.[(v - box.y0) * wide + u - box.x0] ?? now, much);
          break;
        case "sharpen":
          to = now + (now - (mean?.[(v - box.y0) * wide + u - box.x0] ?? now)) * much * 0.5;
          break;
        case "restore":
          edit[i] = mix(edit[i], 0, much * 0.6);
          continue;
      }
      edit[i] = clamp(to, 0, MOST) - shape.at[i];
    }
  return box;
}

/** The means around the points of a box. */
function means(shape: Grid, edit: Float32Array, box: Box, r: number): Float32Array {
  const { width, height } = shape;
  const [wide, high] = [box.x1 - box.x0 + 1, box.y1 - box.y0 + 1];
  // A table of sums, so that a large brush costs no more per point than a small one.
  const [w, h] = [wide + 2 * r + 1, high + 2 * r + 1];
  const sums = new Float64Array(w * h);
  for (let y = 1; y < h; y++) {
    let row = 0;
    const v = clamp(box.y0 - r + y - 1, 0, height - 1);
    for (let x = 1; x < w; x++) {
      const u = clamp(box.x0 - r + x - 1, 0, width - 1);
      row += clamp(shape.at[v * width + u] + edit[v * width + u], 0, MOST);
      sums[y * w + x] = sums[(y - 1) * w + x] + row;
    }
  }
  const n = (2 * r + 1) ** 2;
  const out = new Float32Array(wide * high);
  for (let y = 0; y < high; y++)
    for (let x = 0; x < wide; x++) {
      const [x1, y1] = [x + 2 * r + 1, y + 2 * r + 1];
      out[y * wide + x] =
        (sums[y1 * w + x1] - sums[y * w + x1] - sums[y1 * w + x] + sums[y * w + x]) / n;
    }
  return out;
}

/**
 * Tilts what is selected along a line: nothing changes where it begins, and
 * all of `by` is added where it ends and beyond.
 */
export function ramp(
  shape: Grid,
  edit: Float32Array,
  from: readonly [number, number],
  to: readonly [number, number],
  by: number,
  chosen: (i: number) => boolean,
): void {
  const { width } = shape;
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const long = dx * dx + dy * dy || 1;
  for (let i = 0; i < edit.length; i++) {
    if (!chosen(i)) continue;
    const t = clamp((((i % width) - from[0]) * dx + (Math.floor(i / width) - from[1]) * dy) / long);
    edit[i] = clamp(shape.at[i] + edit[i] + t * by, 0, MOST) - shape.at[i];
  }
}

/** The heights as they are printed: the shape and what was done by hand. */
export function heightsOf(shape: Grid, edit: Float32Array): Grid {
  return {
    ...shape,
    at: shape.at.map((v, i) => clamp(v + edit[i], 0, MOST)),
  };
}

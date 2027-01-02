// From a depth map to a bas-relief: a few millimetres that look like much more.
import type { Design, Layer } from "./design.ts";
import { AS_OBJECT } from "../kit/work/filaments.ts";
import { fromSlopes } from "./poisson.ts";
import {
  blur,
  clamp,
  distanceInside,
  grid,
  guided,
  mix,
  normalized,
  percentile,
  resize,
  type Grid,
} from "./raster.ts";

/**
 * Takes the empty height out of the jumps between things, so that the things
 * themselves get it (after Weyrich and others, "Digital Bas-Relief from 3D
 * Scenes", 2007): every slope is dampened, steep ones much more, and the
 * surface is put together again from the slopes. `amount` is 0 to 1.
 */
export function squashed(depth: Grid, amount: number): Grid {
  if (amount <= 0) return depth;
  const { width, height, at } = depth;
  const gx = new Float32Array(at.length);
  const gy = new Float32Array(at.length);
  let sum = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x < width - 1) gx[i] = at[i + 1] - at[i];
      if (y < height - 1) gy[i] = at[i + width] - at[i];
      sum += Math.hypot(gx[i], gy[i]);
    }
  const usual = sum / at.length || 1e-6;
  // What is seen of it goes with the logarithm, so this makes every part of the way count.
  const a = (0.0027 * Math.expm1(9 * amount)) / usual;
  for (let i = 0; i < at.length; i++) {
    const slope = Math.hypot(gx[i], gy[i]);
    if (slope < 1e-9) continue;
    const less = Math.log(1 + a * slope) / (a * slope);
    gx[i] *= less;
    gy[i] *= less;
  }
  return normalized(fromSlopes(gx, gy, depth), 0.002);
}

/** Takes height from the lower part of the picture, where the ground comes near. */
export function leaning(depth: Grid, amount: number): Grid {
  if (amount <= 0) return depth;
  const { width, height, at } = depth;
  return normalized(
    grid(
      width,
      height,
      at.map((v, i) => v - (amount * Math.floor(i / width)) / Math.max(1, height - 1)),
    ),
    0.002,
  );
}

/** The fine structure of a picture, about -1 to 1, without the halos a plain blur leaves. */
export function detailOf(from: Grid, gain = 1): Grid {
  const { width, height } = from;
  const light =
    gain === 1
      ? from
      : grid(
          width,
          height,
          from.at.map((v) => v * gain),
        );
  const r = Math.max(2, Math.round(Math.max(width, height) / 110));
  const fine = guided(light, light, r, 0.01);
  const wide = guided(light, light, r * 4, 0.04);
  const out = grid(width, height);
  for (let i = 0; i < out.at.length; i++)
    out.at[i] = clamp((light.at[i] - fine.at[i]) * 2.2 + (fine.at[i] - wide.at[i]) * 0.9, -1, 1);
  return blur(out, 0.6);
}

/**
 * How much stronger the detail of a pale or dark picture is taken. `light` is its brightness
 * before the adjustments, which would have no effect on the detail otherwise.
 */
export function gainOf(light: Grid): number {
  const spread = percentile(light.at, 0.95) - percentile(light.at, 0.05);
  return clamp(0.6 / Math.max(spread, 0.01), 1, 4);
}

export interface Sources {
  /** For the detail; 1 if left out. */
  gain?: number;
  /** The brightness of the picture with its adjustments. */
  light: Grid;
  /** What the AI or a file says, 1 is near. Any size. */
  depth: Grid | undefined;
  /** For every point the layer it belongs to; layer 0 is the background. */
  labels: Uint8Array;
}

type ReliefSettings = Pick<
  Design,
  | "map"
  | "source"
  | "invert"
  | "lean"
  | "squash"
  | "detail"
  | "smooth"
  | "curve"
  | "steps"
  | "layers"
>;

/** Lifts, scales and rounds what belongs to each layer. */
function layered(h: Grid, detail: Grid, s: ReliefSettings, labels: Uint8Array): Grid {
  const { width, height } = h;
  const out = grid(width, height);
  const plans = s.layers.map((layer, k) => {
    const own = (i: number) => labels[i] === k;
    const low = percentile(h.at, 0.05, own);
    const high = percentile(h.at, 0.95, own);
    let round: Grid | undefined;
    if (layer.round > 0) {
      const inside = distanceInside(
        labels.map((l) => (l === k ? 1 : 0)),
        width,
        height,
      );
      let widest = 1;
      for (const v of inside.at) widest = Math.max(widest, v);
      const reach = Math.max(2, widest * 0.8);
      round = blur(
        grid(
          width,
          height,
          inside.at.map((d) => Math.sqrt(1 - (1 - Math.min(1, d / reach)) ** 2)),
        ),
        Math.max(1, reach / 16),
      );
    }
    return { layer, low, high, round };
  });
  for (let i = 0; i < out.at.length; i++) {
    const plan = plans[labels[i]] ?? plans[0];
    const { layer, low, high, round } = plan;
    if (!layer.shown) {
      out.at[i] = 0;
      continue;
    }
    const middle = layer.strength < 1 ? mix(low, high, 0.5) : low;
    out.at[i] =
      middle +
      (h.at[i] - middle) * layer.strength +
      layer.lift +
      detail.at[i] * 0.16 * s.detail * layer.detail +
      (round ? round.at[i] * layer.round * 0.6 : 0);
  }
  return out;
}

/** The heights of the relief, 0 to 1 and a little over, before anything done by hand. */
export function shapeOf(from: Sources, s: ReliefSettings): Grid {
  const { width, height } = from.light;
  const soft = Math.max(width, height) / 1000;
  let h: Grid;
  if (s.source === "flat") h = grid(width, height);
  else if (s.source === "brightness" || !from.depth) h = from.light;
  else {
    const up = resize(squashed(leaning(from.depth, s.lean), s.squash), width, height);
    // What was measured is right as it is; what was guessed is made to end where things end.
    h = s.map ? up : guided(up, from.light, Math.max(2, Math.round(3 * soft)), 0.002);
  }
  if (s.invert)
    h = grid(
      width,
      height,
      h.at.map((v) => 1 - v),
    );
  // Brightness is its own detail.
  const detail =
    s.detail > 0 && s.source !== "brightness"
      ? detailOf(from.light, from.gain)
      : grid(width, height);
  h = layered(h, detail, s, from.labels);
  if (s.smooth > 0) h = blur(h, s.smooth * 6 * soft);
  const bend = 2 ** -s.curve;
  const { steps } = s;
  // A layer that is raised or let in stays so: its own steps are moved along with it.
  const lifts = s.layers.map((l) => l.lift);
  const stepped = (v: number, lift: number) =>
    Math.max(0, Math.floor((v - lift) * (steps + 1) + 1e-4)) / steps + lift;
  return grid(
    width,
    height,
    h.at.map((v, i) => {
      if (v <= 0) return 0;
      const up = v ** bend;
      // The highest point ends the last step and begins none.
      const top = up - 1e-3;
      return Math.min(MOST, steps > 0 ? Math.max(0, stepped(top, lifts[from.labels[i]] ?? 0)) : up);
    }),
  );
}

/** The highest a relief may reach, as a multiple of its depth. */
export const MOST = 1.6;

export const plainLayer = (name: string): Layer => ({
  name,
  lift: 0,
  strength: 1,
  detail: 1,
  round: 0,
  shown: true,
  piece: false,
  filament: AS_OBJECT,
});

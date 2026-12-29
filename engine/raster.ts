// Grids of numbers: blurring, resizing and what else pictures and heights share.
// Row 0 is the top of the picture.

export interface Grid {
  width: number;
  height: number;
  at: Float32Array;
}

/** A decoded picture: red, green, blue and opacity for each pixel. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export const clamp = (v: number, low = 0, high = 1): number => Math.min(high, Math.max(low, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a || 1e-9));
  return t * t * (3 - 2 * t);
};

export const grid = (width: number, height: number, at?: Float32Array): Grid => ({
  width,
  height,
  at: at ?? new Float32Array(width * height),
});

/** One pass of a running mean along the lines of a grid. */
function boxPass(
  from: Float32Array,
  to: Float32Array,
  lines: number,
  long: number,
  line: number,
  step: number,
  r: number,
): void {
  const share = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const start = l * line;
    const end = start + (long - 1) * step;
    let sum = from[start] * r;
    for (let i = 0; i < r; i++) sum += from[start + Math.min(i, long - 1) * step];
    for (let i = 0; i < long; i++) {
      sum += i + r < long ? from[start + (i + r) * step] : from[end];
      to[start + i * step] = sum * share;
      sum -= i - r >= 0 ? from[start + (i - r) * step] : from[start];
    }
  }
}

/** The mean around every point, `r` points to each side; the edge goes on outside. */
export function boxBlur(g: Grid, r: number): Grid {
  const { width, height } = g;
  if (r < 1) return grid(width, height, g.at.slice());
  const half = new Float32Array(g.at.length);
  const out = new Float32Array(g.at.length);
  boxPass(g.at, half, height, width, width, 1, r);
  boxPass(half, out, width, height, 1, width, r);
  return grid(width, height, out);
}

/** About a Gaussian blur, as three running means. `sigma` in points. */
export function blur(g: Grid, sigma: number): Grid {
  if (sigma < 0.3) return grid(g.width, g.height, g.at.slice());
  if (sigma < 1) {
    // Too little for whole points: a part of the smallest blur.
    const soft = boxBlur(g, 1);
    const t = sigma * sigma * 1.2;
    return grid(
      g.width,
      g.height,
      soft.at.map((v, i) => mix(g.at[i], v, Math.min(1, t))),
    );
  }
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let low = Math.floor(ideal);
  if (low % 2 === 0) low--;
  const small = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
  let out = g;
  for (let i = 0; i < 3; i++) out = boxBlur(out, ((i < small ? low : low + 2) - 1) / 2);
  return out;
}

/** Between the points of a grid; outside, the edge goes on. */
export function sampleAt(g: Grid, x: number, y: number): number {
  const cx = clamp(x, 0, g.width - 1);
  const cy = clamp(y, 0, g.height - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(g.width - 1, x0 + 1);
  const y1 = Math.min(g.height - 1, y0 + 1);
  const top = mix(g.at[y0 * g.width + x0], g.at[y0 * g.width + x1], cx - x0);
  const bottom = mix(g.at[y1 * g.width + x0], g.at[y1 * g.width + x1], cx - x0);
  return mix(top, bottom, cy - y0);
}

export function resize(g: Grid, width: number, height: number): Grid {
  if (width === g.width && height === g.height) return g;
  // Shrinking takes the mean first, so that nothing thin is skipped.
  const ratio = Math.min(g.width / width, g.height / height);
  const from = ratio > 1.5 ? boxBlur(g, Math.floor(ratio / 2)) : g;
  const out = grid(width, height);
  const [sx, sy] = [g.width / width, g.height / height];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      out.at[y * width + x] = sampleAt(from, (x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5);
  return out;
}

/** The value below which `share` of the given values are. */
export function percentile(values: Float32Array, share: number, only?: (i: number) => boolean) {
  const step = Math.max(1, Math.floor(values.length / 60_000));
  const some: number[] = [];
  for (let i = 0; i < values.length; i += step) if (!only || only(i)) some.push(values[i]);
  if (some.length === 0) return 0;
  some.sort((a, b) => a - b);
  return some[Math.min(some.length - 1, Math.floor(share * some.length))];
}

/** Stretched so that all but the outermost values fill 0 to 1. */
export function normalized(g: Grid, cut = 0.004): Grid {
  const low = percentile(g.at, cut);
  const high = percentile(g.at, 1 - cut);
  const by = 1 / Math.max(1e-6, high - low);
  return grid(
    g.width,
    g.height,
    g.at.map((v) => (high - low < 1e-6 ? 0 : clamp((v - low) * by))),
  );
}

/** Brightness as eyes see it, 0 to 1. What is see-through counts as white. */
export function brightness(p: Pixels): Grid {
  const out = grid(p.width, p.height);
  for (let i = 0; i < out.at.length; i++) {
    const [r, g, b, a] = [p.data[i * 4], p.data[i * 4 + 1], p.data[i * 4 + 2], p.data[i * 4 + 3]];
    const v = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    out.at[i] = mix(1, v, a / 255);
  }
  return out;
}

/**
 * Smooths `g` but keeps the edges that `guide` has (He, Sun and Tang's guided
 * filter). With the picture as the guide, a coarse depth map gets its outlines.
 */
export function guided(g: Grid, guide: Grid, r: number, eps: number): Grid {
  const { width, height } = g;
  const each = (f: (i: number) => number) => {
    const out = grid(width, height);
    for (let i = 0; i < out.at.length; i++) out.at[i] = f(i);
    return boxBlur(out, r).at;
  };
  const I = guide.at;
  const meanI = boxBlur(guide, r).at;
  const meanG = boxBlur(g, r).at;
  const cross = each((i) => I[i] * g.at[i]);
  const square = each((i) => I[i] * I[i]);
  const a = new Float32Array(I.length);
  const b = new Float32Array(I.length);
  for (let i = 0; i < I.length; i++) {
    a[i] = (cross[i] - meanI[i] * meanG[i]) / (square[i] - meanI[i] * meanI[i] + eps);
    b[i] = meanG[i] - a[i] * meanI[i];
  }
  const sa = boxBlur(grid(width, height, a), r).at;
  const sb = boxBlur(grid(width, height, b), r).at;
  return grid(
    width,
    height,
    I.map((v, i) => sa[i] * v + sb[i]),
  );
}

/** How far every marked point is from the nearest one that is not, in points. */
export function distanceInside(marked: ArrayLike<number>, width: number, height: number): Grid {
  // Two sweeps with steps of 1 and √2 are exact enough for a rounded edge.
  const far = width + height;
  const out = grid(width, height);
  const d = out.at;
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? far : d[y * width + x];
  for (let i = 0; i < d.length; i++) d[i] = marked[i] ? far : 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i],
        at(x - 1, y) + 1,
        at(x, y - 1) + 1,
        at(x - 1, y - 1) + Math.SQRT2,
        at(x + 1, y - 1) + Math.SQRT2,
      );
    }
  for (let y = height - 1; y >= 0; y--)
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i],
        at(x + 1, y) + 1,
        at(x, y + 1) + 1,
        at(x + 1, y + 1) + Math.SQRT2,
        at(x - 1, y + 1) + Math.SQRT2,
      );
    }
  return out;
}

/** The smallest value within `r` points to each side. */
export function lowest(g: Grid, r: number): Grid {
  const { width, height } = g;
  const half = new Float32Array(g.at.length);
  const out = new Float32Array(g.at.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let v = Infinity;
      for (let u = Math.max(0, x - r); u <= Math.min(width - 1, x + r); u++)
        v = Math.min(v, g.at[y * width + u]);
      half[y * width + x] = v;
    }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let v = Infinity;
      for (let u = Math.max(0, y - r); u <= Math.min(height - 1, y + r); u++)
        v = Math.min(v, half[u * width + x]);
      out[y * width + x] = v;
    }
  return grid(width, height, out);
}

/** Joins every patch smaller than `least` points to the neighbour it touches most. */
export function withoutSpecks(labels: Uint8Array, width: number, least: number): Uint8Array {
  const seen = new Uint8Array(labels.length);
  const out = labels.slice();
  const patch = new Int32Array(labels.length);
  const touches = new Uint32Array(256);
  for (let start = 0; start < labels.length; start++) {
    if (seen[start]) continue;
    const own = labels[start];
    let count = 1;
    patch[0] = start;
    seen[start] = 1;
    touches.fill(0);
    for (let n = 0; n < count; n++) {
      const i = patch[n];
      const x = i % width;
      for (let side = 0; side < 4; side++) {
        const j =
          side === 0
            ? x > 0
              ? i - 1
              : -1
            : side === 1
              ? x < width - 1
                ? i + 1
                : -1
              : side === 2
                ? i - width
                : i + width;
        if (j < 0 || j >= labels.length) continue;
        if (labels[j] !== own) touches[labels[j]]++;
        else if (!seen[j]) {
          seen[j] = 1;
          patch[count++] = j;
        }
      }
    }
    if (count >= least) continue;
    let to = -1;
    for (let l = 0; l < 256; l++)
      if (touches[l] > 0 && (to < 0 || touches[l] > touches[to])) to = l;
    if (to >= 0) for (let n = 0; n < count; n++) out[patch[n]] = to;
  }
  return out;
}

/** Each point gets the label most points around it have; its own wins a tie. */
export function evened(labels: Uint8Array, width: number, reach: number): Uint8Array {
  if (reach < 1) return labels;
  const height = labels.length / width;
  const out = new Uint8Array(labels.length);
  const count = new Uint16Array(256);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const own = labels[y * width + x];
      let best = own;
      let same = true;
      const [x0, x1] = [Math.max(0, x - reach), Math.min(width - 1, x + reach)];
      const [y0, y1] = [Math.max(0, y - reach), Math.min(height - 1, y + reach)];
      for (let v = y0; v <= y1; v++)
        for (let u = x0; u <= x1; u++) {
          const l = labels[v * width + u];
          if (l !== own) same = false;
          count[l]++;
        }
      if (!same)
        for (let v = y0; v <= y1; v++)
          for (let u = x0; u <= x1; u++) {
            const l = labels[v * width + u];
            if (count[l] > count[best]) best = l;
          }
      for (let v = y0; v <= y1; v++)
        for (let u = x0; u <= x1; u++) count[labels[v * width + u]] = 0;
      out[y * width + x] = best;
    }
  return out;
}

/** The part of a picture-sized array that is inside a box, turned or mirrored on request. */
export function rearranged<T extends Uint8Array | Uint8ClampedArray | Float32Array>(
  from: T,
  width: number,
  height: number,
  how: Rearrange,
  channels = 1,
): T {
  const size = sizeAfter(width, height, how);
  const out = new (from.constructor as new (n: number) => T)(size.width * size.height * channels);
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++) {
      const [u, v] =
        how.do === "crop"
          ? [x + how.x, y + how.y]
          : how.do === "mirror"
            ? [width - 1 - x, y]
            : [y, height - 1 - x];
      for (let c = 0; c < channels; c++)
        out[(y * size.width + x) * channels + c] = from[(v * width + u) * channels + c];
    }
  return out;
}

export type Rearrange =
  | { do: "crop"; x: number; y: number; width: number; height: number }
  | { do: "mirror" }
  /** A quarter, clockwise. */
  | { do: "turn" };

export const sizeAfter = (width: number, height: number, how: Rearrange) =>
  how.do === "crop"
    ? { width: how.width, height: how.height }
    : how.do === "turn"
      ? { width: height, height: width }
      : { width, height };

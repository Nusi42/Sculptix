// Finds the surface that has the slopes it is given, as nearly as a surface can.
import { grid, type Grid } from "./raster.ts";

/** Red points, then black ones: each becomes what its neighbours and the slope ask for. */
function relax(h: Float32Array, f: Float32Array, w: number, ht: number, rounds: number): void {
  for (let round = 0; round < rounds * 2; round++)
    for (let y = 0; y < ht; y++)
      for (let x = (y + round) & 1; x < w; x += 2) {
        const i = y * w + x;
        let sum = 0;
        let n = 0;
        if (x > 0) {
          sum += h[i - 1];
          n++;
        }
        if (x < w - 1) {
          sum += h[i + 1];
          n++;
        }
        if (y > 0) {
          sum += h[i - w];
          n++;
        }
        if (y < ht - 1) {
          sum += h[i + w];
          n++;
        }
        if (n > 0) h[i] = (sum - f[i]) / n;
      }
}

/** One round over all scales: coarse grids carry far what a fine one only passes to its neighbours. */
function cycle(h: Float32Array, f: Float32Array, w: number, ht: number): void {
  if (Math.min(w, ht) <= 4) {
    relax(h, f, w, ht, 30);
    return;
  }
  relax(h, f, w, ht, 2);
  const cw = Math.ceil(w / 2);
  const ch = Math.ceil(ht / 2);
  const rest = new Float32Array(cw * ch);
  for (let y = 0; y < ht; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let l = 0;
      if (x > 0) l += h[i - 1] - h[i];
      if (x < w - 1) l += h[i + 1] - h[i];
      if (y > 0) l += h[i - w] - h[i];
      if (y < ht - 1) l += h[i + w] - h[i];
      rest[(y >> 1) * cw + (x >> 1)] += f[i] - l;
    }
  const fix = new Float32Array(cw * ch);
  cycle(fix, rest, cw, ch);
  cycle(fix, rest, cw, ch);
  for (let y = 0; y < ht; y++)
    for (let x = 0; x < w; x++) {
      const [cx, cy] = [x >> 1, y >> 1];
      const nx = Math.min(cw - 1, Math.max(0, cx + (x & 1 ? 1 : -1)));
      const ny = Math.min(ch - 1, Math.max(0, cy + (y & 1 ? 1 : -1)));
      h[y * w + x] +=
        0.5625 * fix[cy * cw + cx] +
        0.1875 * (fix[cy * cw + nx] + fix[ny * cw + cx]) +
        0.0625 * fix[ny * cw + nx];
    }
  relax(h, f, w, ht, 2);
}

/** `gx` is the step from a point to the one on its right, `gy` to the one below. */
export function fromSlopes(gx: Float32Array, gy: Float32Array, start: Grid, rounds = 5): Grid {
  const { width, height } = start;
  const f = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      f[i] =
        (x < width - 1 ? gx[i] : 0) -
        (x > 0 ? gx[i - 1] : 0) +
        (y < height - 1 ? gy[i] : 0) -
        (y > 0 ? gy[i - width] : 0);
    }
  const h = start.at.slice();
  for (let i = 0; i < rounds; i++) cycle(h, f, width, height);
  return grid(width, height, h);
}

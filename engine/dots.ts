// A picture as dots, as newspapers print it: two filaments at a place, and how large the dots of one
// are on the other makes a tone between them.
import { linear, oklab, squared, unlinear, type Lab, type Rgb } from "../kit/print/colour.ts";
import type { Pixels } from "./raster.ts";

interface Mix {
  lab: Lab;
  /** What lies around the dot, what the dot is of, and how much of the area it takes. */
  ground: number;
  dot: number;
  share: number;
}

/** What two of the colours can show together. Dots take half of the area at most, so they never touch. */
function mixes(colours: readonly Rgb[]): Mix[] {
  const labs = colours.map(oklab);
  const light = colours.map((c) => c.map(linear));
  const out: Mix[] = labs.map((lab, k) => ({ lab, ground: k, dot: k, share: 0 }));
  const STEPS = 12;
  for (let a = 0; a < colours.length; a++)
    for (let b = 0; b < colours.length; b++) {
      if (a === b) continue;
      for (let i = 1; i <= STEPS; i++) {
        const share = i / (2 * STEPS);
        // From afar the eye adds up the light of both.
        const [r, g, bl] = light[a].map((v, k) => unlinear(v * (1 - share) + light[b][k] * share));
        out.push({ lab: oklab([r, g, bl]), ground: a, dot: b, share });
      }
    }
  return out;
}

/**
 * For every point the number of its colour. `apart` is how far the dots are from each other and
 * `least` how wide the smallest is, both in points.
 */
export function dotted(
  p: Pixels,
  colours: readonly Rgb[],
  apart: number,
  least: number,
): Int16Array<ArrayBuffer> {
  const { width, height, data } = p;
  const choices = mixes(colours);
  const labs = colours.map(oklab);
  // The rows run at 45°, where the eye sees them least.
  const d = Math.SQRT1_2 / apart;
  const reach = Math.ceil((width + height) * d) + 2;
  const cellAt = (x: number, y: number): [number, number] => [
    Math.floor((x + y) * d),
    Math.floor((y - x) * d) + reach,
  ];
  const wide = reach + 1;
  const sums = new Float64Array(wide * 2 * reach * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [i, j] = cellAt(x + 0.5, y + 0.5);
      const [at, k] = [(y * width + x) * 4, (j * wide + i) * 4];
      for (let c = 0; c < 3; c++) sums[k + c] += linear(data[at + c]);
      sums[k + 3]++;
    }
  const known = new Map<number, Mix>();
  const chosen = new Map<number, { mix: Mix; r: number }>();
  for (let k = 0; k < sums.length; k += 4) {
    const n = sums[k + 3];
    if (n === 0) continue;
    const mean = [0, 1, 2].map((c) => Math.round(unlinear(sums[k + c] / n)));
    const key = (mean[0] << 16) | (mean[1] << 8) | mean[2];
    let mix = known.get(key);
    if (!mix) {
      const lab = oklab([mean[0], mean[1], mean[2]]);
      let best = Infinity;
      for (const one of choices) {
        // Of two ways to the same tone the one with less contrast looks calmer.
        const rough = one.share > 0 ? squared(labs[one.ground], labs[one.dot]) * 0.002 : 0;
        const off = squared(one.lab, lab) + rough;
        if (off < best) [best, mix] = [off, one];
      }
      if (!mix) continue;
      known.set(key, mix);
    }
    const r = apart * Math.sqrt(mix.share / Math.PI);
    chosen.set(k / 4, { mix, r: r * 2 < least ? 0 : r });
  }
  const out = new Int16Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [i, j] = cellAt(x + 0.5, y + 0.5);
      const cell = chosen.get(j * wide + i);
      if (!cell) continue;
      const u = (x + 0.5 + y + 0.5) * Math.SQRT1_2 - (i + 0.5) * apart;
      const v = (y - x) * Math.SQRT1_2 - (j - reach + 0.5) * apart;
      out[y * width + x] = u * u + v * v < cell.r ** 2 ? cell.mix.dot : cell.mix.ground;
    }
  return out;
}

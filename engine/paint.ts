// Which filament goes where: areas, bands by height, or colours made of thin layers.
import {
  bestOf,
  colourAlong,
  hex,
  nearest,
  oklab,
  paletteOf,
  rgbOf,
  squared,
  usualColour,
  type Lab,
  type Rgb,
} from "../kit/print/colour.ts";
import { blended, over } from "./colour.ts";
import { changedByHand, standing, type Band, type Design } from "./design.ts";
import { metresOf } from "./amounts.ts";
import { isChanging } from "../kit/print/spool.ts";
import { dotted } from "./dots.ts";
import { evened, withoutSpecks } from "../kit/print/labels.ts";
import { clamp, grid, mix, type Grid, type Pixels } from "./raster.ts";

/** The picture with its brightness, contrast and saturation set. See-through becomes white. */
export function adjusted(p: Pixels, s: Pick<Design, "light" | "contrast" | "saturation">): Pixels {
  const data = new Uint8ClampedArray(p.data.length);
  const steep = s.contrast >= 0 ? 1 + s.contrast * 2 : 1 + s.contrast * 0.8;
  const strong = s.saturation >= 0 ? 1 + s.saturation * 1.5 : 1 + s.saturation;
  for (let i = 0; i < data.length; i += 4) {
    const a = p.data[i + 3] / 255;
    const c = [0, 1, 2].map((k) => mix(255, p.data[i + k], a));
    const grey = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    for (let k = 0; k < 3; k++)
      data[i + k] = (grey + (c[k] - grey) * strong - 127.5) * steep + 127.5 + s.light * 110;
    data[i + 3] = 255;
  }
  return { width: p.width, height: p.height, data };
}

/** How many layers a print of this height (in mm, base included) has. */
export const layersIn = (height: number, s: Pick<Design, "layer" | "first">): number =>
  Math.max(1, Math.round((height - s.first) / s.layer) + 1);
/** The top of a layer, counted from 0, in mm. */
export const topOf = (layer: number, s: Pick<Design, "layer" | "first">): number =>
  s.first + layer * s.layer;

/** A colour a print can show: of one filament, melted from several, or of thin layers. */
export interface Tone {
  colour: string;
  /** Of a print in areas: which filament, or what share of each a mixing nozzle melts. */
  filament: number;
  shares?: number[];
  /** Of a print in thin layers: the filament of each, the lowest first. */
  stack?: number[];
}

/** A number for every point. */
export type Labels = Parameters<typeof evened>[0];

/** What a coloured print is made of. */
export interface Paint {
  /** The colour each point of the picture will have, as well as can be told. */
  seen: Pixels;
  tones: Tone[];
  /** For every point the number of its tone, or of its layer in a filament painting. */
  map: Labels;
  /** Of a filament painting. */
  bands: Band[];
  /** Heights in mm that follow from the colours; undefined where the relief keeps its own. */
  heights?: Grid;
  /** How far the result is from the picture: 0 is the same. */
  error: number;
}

const THREE = [0, 1, 2] as const;

function sampled(p: Pixels, most = 40_000): Rgb[] {
  const n = p.width * p.height;
  const step = Math.max(1, Math.floor(n / most));
  const out: Rgb[] = [];
  for (let i = 0; i < n; i += step) out.push([p.data[i * 4], p.data[i * 4 + 1], p.data[i * 4 + 2]]);
  return out;
}

/** Oklab of every point, three numbers each. Colours come again and again, so they are kept. */
function labsOf(p: Pixels): Float32Array {
  const out = new Float32Array(p.width * p.height * 3);
  const known = new Map<number, Lab>();
  for (let i = 0; i < p.width * p.height; i++) {
    const [r, g, b] = [p.data[i * 4] & 254, p.data[i * 4 + 1] & 254, p.data[i * 4 + 2] & 254];
    const key = (r << 16) | (g << 8) | b;
    let lab = known.get(key);
    if (!lab) known.set(key, (lab = oklab([r, g, b])));
    out.set(lab, i * 3);
  }
  return out;
}

function nearestMap(labs: Float32Array, choices: readonly Lab[]): Labels {
  const out = new Int16Array(labs.length / 3);
  for (let i = 0; i < out.length; i++) {
    let least = Infinity;
    for (let k = 0; k < choices.length; k++) {
      const c = choices[k];
      const d =
        (labs[i * 3] - c[0]) ** 2 + (labs[i * 3 + 1] - c[1]) ** 2 + (labs[i * 3 + 2] - c[2]) ** 2;
      if (d < least) {
        least = d;
        out[i] = k;
      }
    }
  }
  return out;
}

function painted(map: Paint["map"], tones: readonly Tone[], like: Pixels): Pixels {
  const data = new Uint8ClampedArray(like.data.length);
  const all = tones.map((t) => rgbOf(t.colour));
  for (let i = 0; i < map.length; i++) {
    const c = all[map[i]] ?? [0, 0, 0];
    for (const k of THREE) data[i * 4 + k] = c[k];
    data[i * 4 + 3] = 255;
  }
  return { width: like.width, height: like.height, data };
}

/** The mean distance between two pictures as eyes see it. */
function apart(a: Pixels, b: Pixels): number {
  const [p, q] = [sampled(a, 8000), sampled(b, 8000)];
  return p.reduce((sum, c, i) => sum + Math.sqrt(squared(oklab(c), oklab(q[i]))), 0) / p.length;
}

/** What a mixing nozzle can melt from two or three of the filaments, in quarters. */
export function mixtures(s: Pick<Design, "filaments">): Tone[] {
  const rgb = s.filaments.map((f) => rgbOf(usualColour(f)));
  const n = rgb.length;
  const out: Tone[] = rgb.map((c, i) => ({ colour: hex(c), filament: i }));
  const add = (parts: [number, number][]) => {
    const shares = rgb.map((_, i) => parts.find(([f]) => f === i)?.[1] ?? 0);
    out.push({
      colour: hex(blended(parts.map(([f, share]) => ({ rgb: rgb[f], share })))),
      filament: -1,
      shares,
    });
  };
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++) {
      for (const t of [0.25, 0.5, 0.75])
        add([
          [a, 1 - t],
          [b, t],
        ]);
      for (let c = b + 1; c < n; c++)
        for (const m of [a, b, c])
          add([a, b, c].map((f): [number, number] => [f, f === m ? 0.5 : 0.25]));
    }
  return out;
}

/**
 * How many thin layers really make a colour. More than about 9000 ways to lay them take long
 * to compare and are hardly told apart, so many filaments get fewer layers.
 */
export const stackOf = (s: Pick<Design, "filaments" | "stack">): number =>
  Math.max(1, Math.min(s.stack, Math.floor(Math.log(9000) / Math.log(s.filaments.length))));

/** Every way to lay `stackOf` thin layers of the filaments on the body, with what is seen of it. */
export function stacks(s: Pick<Design, "filaments" | "stack" | "layer" | "bodyFilament">): Tone[] {
  const f = s.filaments.map((one) => ({ rgb: rgbOf(usualColour(one)), distance: one.distance }));
  const depth = stackOf(s);
  let all: { rgb: Rgb; stack: number[] }[] = [
    { rgb: f[s.bodyFilament]?.rgb ?? [255, 255, 255], stack: [] },
  ];
  for (let l = 0; l < depth; l++)
    all = all.flatMap(({ rgb, stack }) =>
      f.map((one, i) => ({
        rgb: over(one.rgb, rgb, s.layer, one.distance),
        stack: [...stack, i],
      })),
    );
  return all.map(({ rgb, stack }) => ({ colour: hex(rgb), filament: stack.at(-1) ?? 0, stack }));
}

/** How many points of the picture a patch of colour needs to stay, a few of them always. */
const leastPoints = (width: number, s: Design): number =>
  s.smallest > 0 ? Math.max(9, ((s.smallest * width) / s.width) ** 2) : 0;

/** No nozzle prints a dot that is smaller, in mm. */
const LEAST_DOT = 0.5;
/** How far apart the dots really are, in mm: the picture needs a few points for each. */
export const dotsOf = (s: Pick<Design, "dots" | "width">, points: number): number =>
  Math.max(s.dots, 1, (7 * s.width) / points);

/** Prints in areas: with the filaments there are, melted ones, or stacks of thin layers. */
function areas(p: Pixels, labs: Float32Array, s: Design, labels: Uint8Array): Paint {
  const points = sampled(p);
  let tones: Tone[];
  if (s.style === "layers") {
    // First the colours the picture needs, then for each the stack that comes closest.
    const all = stacks(s);
    const allLabs = all.map((t) => oklab(rgbOf(t.colour)));
    const wanted = paletteOf(points, s.colours).map((c) => oklab(rgbOf(c)));
    tones = [...new Set(wanted.map((c) => nearest(c, allLabs)))].map((i) => all[i]);
  } else {
    const all: Tone[] =
      s.style === "nozzle"
        ? mixtures(s)
        : s.filaments.map((f, i) => ({ colour: usualColour(f), filament: i }));
    const most = s.style === "nozzle" ? Math.min(s.colours, 16) : s.colours;
    const best = bestOf(points, [...new Set(all.map((t) => t.colour))], most);
    tones = best.flatMap((c) => all.find((t) => t.colour === c) ?? []);
  }
  let map = nearestMap(
    labs,
    tones.map((t) => oklab(rgbOf(t.colour))),
  );
  if (s.style === "areas" && s.dots > 0) {
    const colours = tones.map((t) => rgbOf(t.colour));
    map = dotted(
      p,
      colours,
      dotsOf(s, p.width) / (s.width / p.width),
      LEAST_DOT / (s.width / p.width),
    );
  } else {
    map = evened(map, p.width, s.smallest > 0 ? 1 : 0);
    map = withoutSpecks(map, p.width, leastPoints(p.width, s));
  }
  // A layer with a filament of its own.
  s.layers.forEach((layer, k) => {
    if (layer.filament < 0 || layer.filament >= s.filaments.length) return;
    let to = tones.findIndex((t) => t.filament === layer.filament && !t.stack);
    if (to < 0) {
      const filament = layer.filament;
      const stack = Array.from({ length: stackOf(s) }, () => filament);
      to =
        tones.push({
          colour: usualColour(s.filaments[filament]),
          filament,
          ...(s.style === "layers" && { stack }),
        }) - 1;
    }
    for (let i = 0; i < map.length; i++) if (labels[i] === k) map[i] = to;
  });
  // What nothing is painted with any more is no tone.
  const used = tones.map((_, k) => map.includes(k));
  const place = used.map((u, k) => (u ? used.slice(0, k).filter(Boolean).length : 0));
  map = map.map((k) => place[k]);
  tones = tones.filter((_, k) => used[k]);
  const seen = painted(map, tones, p);
  return { seen, tones, map, bands: [], error: apart(p, seen) };
}

/** The colour on top after each layer of a painting, with the lower ones shining through. */
export function bandColours(
  bands: readonly Band[],
  count: number,
  s: Pick<Design, "filaments" | "layer" | "first">,
): Rgb[] {
  const out: Rgb[] = [];
  let below: Rgb = [255, 255, 255];
  let band = 0;
  for (let l = 0; l < count; l++) {
    while (band + 1 < bands.length && bands[band + 1].from <= l) band++;
    const f = s.filaments[bands[band]?.filament ?? 0] ?? s.filaments[0];
    below = over(rgbOf(usualColour(f)), below, l === 0 ? s.first : s.layer, f.distance);
    out.push(below);
  }
  return out;
}

/** Always the same numbers, so that the same design gives the same print. */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bands that make the picture's colours come out best, found by trying many (annealing). */
export function bestBands(
  s: Design,
  count: number,
  lowest: number,
  /** The colours that matter, how much, and, on a relief, at which layer each lies. */
  wanted: readonly { lab: Lab; count: number; layer?: number }[],
): Band[] {
  const n = s.filaments.length;
  const roll = dice(7);
  const most = Math.min(12, Math.max(2, s.colours));
  const cost = (bands: readonly Band[]) => {
    const labs = bandColours(bands, count, s).map(oklab);
    let sum = 0;
    for (const w of wanted) {
      if (w.layer !== undefined) {
        sum += squared(labs[Math.min(count - 1, w.layer)], w.lab) * w.count;
        continue;
      }
      let least = Infinity;
      for (let l = lowest; l < count; l++) least = Math.min(least, squared(labs[l], w.lab));
      sum += least * w.count;
    }
    // A change of filament has to be worth its time.
    return sum * (1 + 0.012 * bands.length);
  };
  // To begin with: from the darkest to the lightest, evenly.
  const order = s.filaments
    .map((f, i) => ({ i, l: oklab(rgbOf(usualColour(f)))[0] }))
    .sort((a, b) => a.l - b.l)
    .slice(0, most);
  let now: Band[] = order.map(({ i }, k) => ({
    filament: i,
    from: k === 0 ? 0 : Math.round(lowest + (k * (count - lowest)) / order.length),
  }));
  let cur = cost(now);
  let best = now;
  let least = cur;
  const ROUNDS = 2600;
  for (let round = 0; round < ROUNDS; round++) {
    const next = now.map((b) => ({ ...b }));
    const k = Math.floor(roll() * next.length);
    const what = roll();
    if (what < 0.5 && k > 0) next[k].from += Math.round((roll() - 0.5) * 8) || 1;
    else if (what < 0.7) next[k].filament = Math.floor(roll() * n);
    else if (what < 0.85 && next.length < most)
      next.push({
        filament: Math.floor(roll() * n),
        from: 1 + Math.floor(roll() * (count - 1)),
      });
    else if (next.length > 1 && k > 0) next.splice(k, 1);
    next.sort((a, b) => a.from - b.from);
    next[0].from = 0;
    const tidy = next.filter(
      (b, i) => b.from < count && (i === 0 || (b.from > next[i - 1].from && b.from > 0)),
    );
    const clean = tidy.filter((b, i) => i === 0 || b.filament !== tidy[i - 1].filament);
    const then = cost(clean);
    const heat = least * 0.25 * (1 - round / ROUNDS) ** 2 + 1e-12;
    if (then < cur || roll() < Math.exp((cur - then) / heat)) {
      now = clean;
      cur = then;
      if (cur < least) [least, best] = [cur, now];
    }
  }
  return best;
}

/** A filament painting: colour changes by height only, so any printer can do it. */
function bandsPainting(p: Pixels, labs: Float32Array, s: Design, relief: Grid): Paint {
  const count = layersIn(s.base + s.depth, s);
  const lowest = Math.min(count - 1, Math.max(1, layersIn(s.base, s) - 1));
  const { width, height } = p;
  const onRelief = s.follow === "relief";
  const layerAt = (i: number) =>
    Math.min(count - 1, Math.max(0, layersIn(s.base + relief.at[i] * s.depth, s) - 1));
  let bands = s.bands.filter((b) => b.from < count);
  if (s.autoBands || bands.length === 0) {
    let wanted: { lab: Lab; count: number; layer?: number }[];
    if (onRelief) {
      // The mean colour of the picture at each height of the relief.
      const sums = Array.from({ length: count }, () => [0, 0, 0, 0]);
      for (let i = 0; i < relief.at.length; i++) {
        const sum = sums[layerAt(i)];
        for (const k of THREE) sum[k] += labs[i * 3 + k];
        sum[3]++;
      }
      wanted = sums.flatMap(([a, b, c, n], layer) =>
        n === 0 ? [] : [{ lab: [a / n, b / n, c / n] as Lab, count: n, layer }],
      );
    } else {
      const points = sampled(p, 20_000);
      const palette = paletteOf(points, 28).map((c) => oklab(rgbOf(c)));
      const many = palette.map(() => 0);
      for (const c of points) many[nearest(oklab(c), palette)]++;
      wanted = palette.map((lab, i) => ({ lab, count: many[i] }));
    }
    bands = bestBands(s, count, onRelief ? 0 : lowest, wanted);
  }
  const colours = bandColours(bands, count, s);
  const seen = new Uint8ClampedArray(p.data.length);
  let layers: Labels;
  if (onRelief) layers = Int16Array.from(relief.at, (_, i) => layerAt(i));
  else {
    // Each point as high as the layer whose colour comes closest.
    const near = nearestMap(labs, colours.slice(lowest).map(oklab));
    const map = withoutSpecks(evened(near, width, 1), width, leastPoints(width, s));
    layers = map.map((k) => k + lowest);
  }
  for (let i = 0; i < layers.length; i++) {
    const c = colours[Math.min(count - 1, layers[i])];
    for (const k of THREE) seen[i * 4 + k] = c[k];
    seen[i * 4 + 3] = 255;
  }
  const result: Pixels = { width, height, data: seen };
  return {
    seen: result,
    tones: [],
    map: layers,
    bands,
    ...(!onRelief && {
      heights: grid(
        width,
        height,
        Float32Array.from(layers, (l) => topOf(l, s)),
      ),
    }),
    error: apart(p, result),
  };
}

/** Whether the colours come from a filament that changes along the spool; a ball has them anyhow. */
export const changesAlong = (s: Design): boolean =>
  s.style === "one" && !s.ball && isChanging(s.filaments[s.bodyFilament] ?? s.filaments[0]);

/** The colour of each layer, where a layer has only one whatever body it is in; else nothing. */
export function coloursByLayer(
  s: Design,
  heights: Grid,
  area: number,
  bands: readonly Band[],
  rows?: readonly number[],
): Rgb[] {
  if (changesAlong(s)) return changingColours(s, heights, area, rows);
  if (!changedByHand(s)) return [];
  let highest = 0;
  for (const v of heights.at) highest = Math.max(highest, v);
  return Array.from({ length: layersIn(highest, s) }, (_, l) => {
    const band = bands.findLast((b) => b.from <= l) ?? bands[0];
    return rgbOf(usualColour(s.filaments[band.filament]));
  });
}

/** The colours of a changing filament by height: for each layer, what comes out of the nozzle. */
export function changingColours(
  s: Design,
  heights: Grid,
  /** The area of one point, in mm². */
  area: number,
  /** Of a print that stands: see `rowsOf`. Each row of tiles begins anew on the bed. */
  rows?: readonly number[],
): Rgb[] {
  const f = s.filaments[s.bodyFilament];
  if (standing(s)) return changingUpwards(s, heights, Math.sqrt(area), rows);
  let highest = 0;
  for (const v of heights.at) highest = Math.max(highest, v);
  const count = layersIn(highest, s);
  const above = new Float64Array(count + 1);
  for (const v of heights.at) above[Math.min(count, layersIn(v, s))]++;
  let used = s.cutOff;
  let points = heights.at.length;
  const out: Rgb[] = [];
  for (let l = 0; l < count; l++) {
    points -= above[l];
    const metres = metresOf(points * area * (l === 0 ? s.first : s.layer));
    out.push(colourAlong(f, used + metres / 2));
    used += metres;
  }
  return out;
}

/** The same for a print that stands: each layer goes through a line of the picture in each row of tiles. */
function changingUpwards(
  s: Design,
  heights: Grid,
  scale: number,
  rows: readonly number[] = [0, heights.height * scale],
): Rgb[] {
  const f = s.filaments[s.bodyFilament];
  const { width, height, at } = heights;
  let used = s.cutOff;
  const tiles = rows.slice(1).map((end, i) => ({ from: rows[i], end }));
  const tallest = Math.max(...tiles.map(({ from, end }) => end - from));
  return Array.from({ length: layersIn(tallest, s) }, (_, l) => {
    const thick = l === 0 ? s.first : s.layer;
    const middle = topOf(l, s) - thick / 2;
    let sum = 0;
    for (const { from, end } of tiles) {
      if (from + middle > end && tiles.length > 1) continue;
      const line = clamp(height - 1 - Math.floor((from + middle) / scale), 0, height - 1);
      for (let x = 0; x < width; x++) sum += at[line * width + x];
    }
    const metres = metresOf(sum * scale * thick);
    used += metres;
    return colourAlong(f, used - metres / 2);
  });
}

/** How much to cut off a changing filament so that the relief's upper half gets a colour. */
export function cutFor(
  s: Design,
  heights: Grid,
  area: number,
  colour: string,
  rows?: readonly number[],
): number {
  const f = s.filaments[s.bodyFilament];
  const goal = oklab(rgbOf(colour));
  const round = f.cycle.length * f.metres;
  let [best, least] = [0, Infinity];
  for (let i = 0; i < 60; i++) {
    const cutOff = (i / 60) * round;
    const colours = changingColours({ ...s, cutOff }, heights, area, rows);
    const upper = colours.slice(Math.floor(colours.length * 0.5));
    const off = upper.reduce((sum, c) => sum + squared(oklab(c), goal), 0);
    if (off < least) [best, least] = [cutOff, off];
  }
  return Math.round(best * 100) / 100;
}

/** Lithophanes: dark places are thick. Each step darker lets an equal share of light less through. */
export function lithophane(light: Grid, s: Design): Grid {
  const thin = s.base;
  return grid(
    light.width,
    light.height,
    light.at.map((v) => {
      // 5 % of the light is as dark as the thickest place gets.
      const dark = -Math.log10(Math.max(0.05, clamp(v) ** 2.2)) / 1.301;
      return thin + dark * s.depth;
    }),
  );
}

/** The heights in mm that a design has, and how it is painted. `relief` is 0 to 1. */
export function paintOf(
  p: Pixels,
  light: Grid,
  relief: Grid,
  s: Design,
  labels: Uint8Array,
  /** Of a print that stands: see `rowsOf`. */
  rows: readonly number[] = [0, (p.height * s.width) / p.width],
): { paint: Paint; heights: Grid } {
  const inMm = (): Grid =>
    grid(
      relief.width,
      relief.height,
      relief.at.map((v) => s.base + v * s.depth),
    );
  const none = { tones: [], map: new Uint8Array(0), bands: [], error: 0 };
  const even = (c: Rgb): Pixels => {
    const data = new Uint8ClampedArray(p.data.length);
    for (let i = 0; i < data.length; i += 4) data.set([c[0], c[1], c[2], 255], i);
    return { width: p.width, height: p.height, data };
  };
  const body = s.filaments[s.bodyFilament] ?? s.filaments[0];
  switch (s.style) {
    case "lithophane": {
      const seen = even([0, 0, 0]);
      for (let i = 0; i < light.at.length; i++) {
        // As it looks with a lamp behind it.
        const v = 255 * Math.max(0.05 ** (1 / 2.2), light.at[i]);
        seen.data.set([v, v * 0.95, v * 0.86, 255], i * 4);
      }
      return { paint: { ...none, seen }, heights: lithophane(light, s) };
    }
    case "one": {
      const heights = inMm();
      const seen = even(rgbOf(body.colour));
      if (changesAlong(s)) {
        const scale = s.width / p.width;
        const colours = changingColours(s, heights, scale ** 2, rows);
        const up = standing(s);
        for (let i = 0; i < heights.at.length; i++) {
          let high = heights.at[i];
          if (up) {
            const at = (p.height - Math.floor(i / p.width) - 0.5) * scale;
            high = at - (rows.slice(0, -1).findLast((row) => row <= at) ?? rows[0]);
          }
          const c = colours[clamp(layersIn(high, s), 1, colours.length) - 1];
          seen.data.set([c[0], c[1], c[2], 255], i * 4);
        }
      }
      return { paint: { ...none, seen }, heights };
    }
    case "bands": {
      const paint = bandsPainting(p, labsOf(p), s, relief);
      return { paint, heights: paint.heights ?? inMm() };
    }
    case "areas":
    case "nozzle":
    case "layers":
      return { paint: areas(p, labsOf(p), s, labels), heights: inMm() };
  }
}

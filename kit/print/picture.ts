// From a picture to outlines: grey values first, then shapes that can be printed.
import { bestOf, nearest, oklab, paletteOf, rgbOf, squared, type Lab, type Rgb } from "./colour.ts";
import { boundsOf, signedArea, type Art, type Layer, type Vec2 } from "./outline.ts";

/** A decoded picture: red, green, blue and opacity for each pixel, from the top left. */
export interface Pixels {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** How a picture is read. Which of them count depends on `convert`. */
export interface PictureOptions {
  /** The dark parts, the lines where it changes, dots, steps of depth, or a layer for each colour. */
  convert: "shape" | "edges" | "dots" | "steps" | "colours";
  /** Where the colours come from: the filaments handed in, or the picture itself. */
  colourFrom: "filaments" | "picture";
  /** At most so many colours. */
  colours: number;
  /** Whether what is around the shapes of a coloured picture is left out. */
  background: boolean;
  /** What counts as dark. */
  channel: "brightness" | "red" | "green" | "blue" | "colour" | "opacity";
  invert: boolean;
  /** From -100 to 100. */
  brightness: number;
  contrast: number;
  /** Finds the limit between dark and light itself; otherwise it is `threshold`, in per cent. */
  autoThreshold: boolean;
  threshold: number;
  /** So many depths of a relief. */
  steps: number;
  /** So many dots across. */
  dots: number;
  dotShape: "round" | "square" | "lines";
  /** The longer side of the picture is read at so many points. */
  detail: number;
  /** All in those points: how far it is softened, how far a line may be off, the smallest patch. */
  blur: number;
  simplify: number;
  speck: number;
  fillHoles: boolean;
  /** Whether the outlines alone say how large it is, not the picture's edge. */
  trim: boolean;
  /** Cut off, in per cent of the width or height. */
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
}

/** How dark every point is, from 0 to 1, row by row from the bottom. */
interface Ink {
  width: number;
  height: number;
  at: Float64Array;
}

/** Colours less apart than this (in Oklab) count as the same, as in a photo's sky. */
const SOFT = 0.06;
/** How far the steps between two colours are smoothed, in points. */
const EVEN = 0.8;

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** The ink of one pixel. What is see-through counts as white. */
function inkOf(channel: PictureOptions["channel"], rgba: [number, number, number, number]): number {
  const [r, g, b, a] = rgba;
  const on = (v: number) => (1 - v / 255) * (a / 255);
  switch (channel) {
    case "brightness":
      return on(0.299 * r + 0.587 * g + 0.114 * b);
    case "red":
      return on(r);
    case "green":
      return on(g);
    case "blue":
      return on(b);
    case "colour":
      return ((Math.max(r, g, b) - Math.min(r, g, b)) / 255) * (a / 255);
    case "opacity":
      return a / 255;
  }
}

/**
 * The cropped picture at the wanted size: for each point, row by row from the
 * bottom, the mean of what `read` makes of the pixels it covers.
 */
function sample(
  p: Pixels,
  o: PictureOptions,
  read: (rgba: [number, number, number, number]) => number,
): Ink | undefined {
  const from = (size: number, share: number) => Math.round((size * share) / 100);
  const x0 = from(p.width, o.cropLeft);
  const x1 = p.width - from(p.width, o.cropRight);
  const y0 = from(p.height, o.cropTop);
  const y1 = p.height - from(p.height, o.cropBottom);
  if (x1 - x0 < 2 || y1 - y0 < 2) return undefined;
  const scale = Math.min(1, o.detail / Math.max(x1 - x0, y1 - y0));
  const width = Math.max(2, Math.round((x1 - x0) * scale));
  const height = Math.max(2, Math.round((y1 - y0) * scale));
  const at = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    const top = y0 + Math.floor(((height - 1 - y) * (y1 - y0)) / height);
    const bottom = Math.max(top + 1, y0 + Math.floor(((height - y) * (y1 - y0)) / height));
    for (let x = 0; x < width; x++) {
      const left = x0 + Math.floor((x * (x1 - x0)) / width);
      const right = Math.max(left + 1, x0 + Math.floor(((x + 1) * (x1 - x0)) / width));
      let sum = 0;
      for (let v = top; v < bottom; v++)
        for (let u = left; u < right; u++) {
          const i = (v * p.width + u) * 4;
          const c = (k: number) => p.data[i + k] ?? 0;
          sum += read([c(0), c(1), c(2), c(3)]);
        }
      at[y * width + x] = sum / ((bottom - top) * (right - left));
    }
  }
  return { width, height, at };
}

/** Values from 0 (white) to 1 with the brightness and contrast that were set. */
function adjusted(ink: Ink, o: PictureOptions): Ink {
  const contrast = Math.tan(((clamp((o.contrast + 100) / 200) * 0.98 + 0.01) * Math.PI) / 2);
  return {
    ...ink,
    at: ink.at.map((raw) => {
      const v = o.invert ? 1 - raw : raw;
      return clamp((v - 0.5) * contrast + 0.5 - o.brightness / 100);
    }),
  };
}

/** Softened by a bell curve `radius` points wide, one direction after the other. */
function blurred(ink: Ink, radius: number): Ink {
  if (radius <= 0) return ink;
  const reach = Math.ceil(radius * 2.5);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-((i - reach) ** 2) / (2 * radius * radius)),
  );
  const total = weights.reduce((a, b) => a + b, 0);
  const pass = (from: Float64Array, dx: number, dy: number) =>
    from.map((_, i) => {
      const [x, y] = [i % ink.width, Math.floor(i / ink.width)];
      let sum = 0;
      for (let k = -reach; k <= reach; k++) {
        const u = Math.min(ink.width - 1, Math.max(0, x + k * dx));
        const v = Math.min(ink.height - 1, Math.max(0, y + k * dy));
        sum += (from[v * ink.width + u] ?? 0) * (weights[k + reach] ?? 0);
      }
      return sum / total;
    });
  return { ...ink, at: pass(pass(ink.at, 1, 0), 0, 1) };
}

/** Where the ink changes, as ink: 1 at the steepest place. */
function edgesOf(ink: Ink): Ink {
  const { width, height, at } = ink;
  const v = (x: number, y: number) =>
    at[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))] ?? 0;
  const steep = at.map((_, i) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    const side = (s: number) => v(x + s, y - 1) + 2 * v(x + s, y) + v(x + s, y + 1);
    const row = (s: number) => v(x - 1, y + s) + 2 * v(x, y + s) + v(x + 1, y + s);
    return Math.hypot(side(1) - side(-1), row(1) - row(-1));
  });
  const most = steep.reduce((a, b) => Math.max(a, b), 0);
  return { ...ink, at: most > 0.05 ? steep.map((s) => s / most) : steep.map(() => 0) };
}

/** The value that parts the dark points from the light ones best (Otsu's method). */
function bestThreshold({ at }: Ink): number {
  const bins = new Array<number>(256).fill(0);
  for (const v of at) bins[Math.round(v * 255)] = (bins[Math.round(v * 255)] ?? 0) + 1;
  const sum = bins.reduce((s, n, i) => s + n * i, 0);
  let [below, weight, best, from, to] = [0, 0, -1, 127, 127];
  for (let i = 0; i < 255; i++) {
    const n = bins[i] ?? 0;
    weight += n;
    below += n * i;
    const above = at.length - weight;
    if (weight === 0 || above === 0) continue;
    const spread = weight * above * (below / weight - (sum - below) / above) ** 2;
    if (spread > best * (1 + 1e-9)) [best, from, to] = [spread, i, i];
    else if (spread >= best * (1 - 1e-9)) to = i;
  }
  // In the middle of the gap when nothing lies between dark and light.
  return ((from + to) / 2 + 0.5) / 255;
}

/** For the corners inside (1 left below, 2 right below, 4 right above, 8 left above):
 *  the sides a line enters and leaves by, with the ink on its left. */
const TURNS: Record<number, string[]> = {
  1: ["BL"],
  2: ["RB"],
  3: ["RL"],
  4: ["TR"],
  6: ["TB"],
  7: ["TL"],
  8: ["LT"],
  9: ["BT"],
  11: ["RT"],
  12: ["LR"],
  13: ["BR"],
  14: ["LB"],
};

/** The outlines of everything at least as dark as `threshold`, finer than the points. */
export function contours(ink: Ink, threshold: number): Vec2[][] {
  const { width, height } = ink;
  const v = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : (ink.at[y * width + x] ?? 0);
  const next = new Map<number, number>();
  const points = new Map<number, Vec2>();
  // Every side of a cell has a number: twice the point it starts at, plus one when upright.
  const side = (x: number, y: number, name: string): number => {
    const upright = name === "L" || name === "R";
    const [px, py] = [name === "R" ? x + 1 : x, name === "T" ? y + 1 : y];
    const key = ((py + 1) * (width + 2) + px + 1) * 2 + (upright ? 1 : 0);
    if (!points.has(key)) {
      const a = v(px, py);
      const b = upright ? v(px, py + 1) : v(px + 1, py);
      const t = Math.min(0.999, Math.max(0.001, (threshold - a) / (b - a)));
      points.set(key, upright ? [px + 0.5, py + 0.5 + t] : [px + 0.5 + t, py + 0.5]);
    }
    return key;
  };
  for (let y = -1; y < height; y++) {
    for (let x = -1; x < width; x++) {
      const corners = [v(x, y), v(x + 1, y), v(x + 1, y + 1), v(x, y + 1)];
      const which = corners.reduce((n, c, i) => n + (c >= threshold ? 2 ** i : 0), 0);
      const joined = corners.reduce((a, b) => a + b, 0) / 4 >= threshold;
      const turns =
        which === 5
          ? joined
            ? ["TL", "BR"]
            : ["BL", "TR"]
          : which === 10
            ? joined
              ? ["LB", "RT"]
              : ["RB", "LT"]
            : (TURNS[which] ?? []);
      for (const [from = "", to = ""] of turns) next.set(side(x, y, from), side(x, y, to));
    }
  }
  const loops: Vec2[][] = [];
  while (next.size > 0) {
    const loop: Vec2[] = [];
    let at = next.keys().next().value;
    while (at !== undefined) {
      const point = points.get(at);
      if (point) loop.push(point);
      const to = next.get(at);
      next.delete(at);
      at = to !== undefined && next.has(to) ? to : undefined;
    }
    loops.push(loop);
  }
  return loops;
}

/** A closed line with fewer points, nowhere further than `by` from the old one. */
export function simplified(loop: Vec2[], by: number): Vec2[] {
  const keep = new Uint8Array(loop.length);
  const p = (i: number): Vec2 => loop[i % loop.length] ?? [0, 0];
  let far = 0;
  const away = (i: number, [x, y]: Vec2) => Math.hypot(p(i)[0] - x, p(i)[1] - y);
  loop.forEach((_, i) => {
    if (away(i, p(0)) > away(far, p(0))) far = i;
  });
  keep[0] = keep[far] = 1;
  const open: [number, number][] = [
    [0, far],
    [far, loop.length],
  ];
  for (let part = open.pop(); part; part = open.pop()) {
    const [from, to] = part;
    const [a, b] = [p(from), p(to)];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let [most, at] = [by, -1];
    for (let i = from + 1; i < to; i++) {
      const q = p(i);
      const off = Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / long;
      if (off > most) [most, at] = [off, i];
    }
    if (at >= 0) {
      keep[at] = 1;
      open.push([from, at], [at, to]);
    }
  }
  return loop.filter((_, i) => keep[i] === 1);
}

/** The picture as dots or lines that are thicker where it is darker. */
function halftone(ink: Ink, o: PictureOptions): Vec2[][] {
  const cell = ink.width / o.dots;
  const rows = Math.max(1, Math.round(ink.height / cell));
  const mean = (x: number, y: number): number => {
    let [sum, n] = [0, 0];
    for (let v = Math.floor(y * cell); v < Math.min(ink.height, Math.ceil((y + 1) * cell)); v++)
      for (let u = Math.floor(x * cell); u < Math.min(ink.width, Math.ceil((x + 1) * cell)); u++) {
        sum += ink.at[v * ink.width + u] ?? 0;
        n++;
      }
    return n === 0 ? 0 : sum / n;
  };
  const out: Vec2[][] = [];
  for (let y = 0; y < rows; y++) {
    const cy = (y + 0.5) * cell;
    const row = Array.from({ length: o.dots }, (_, x) => mean(x, y));
    row.forEach((dark, x) => {
      if (dark < 0.06) return;
      const cx = (x + 0.5) * cell;
      if (o.dotShape === "lines") {
        // Wide enough to join its neighbours.
        const [w, t] = [cell * 0.501, (cell * Math.min(1, dark)) / 2];
        out.push([
          [cx - w, cy - t],
          [cx + w, cy - t],
          [cx + w, cy + t],
          [cx - w, cy + t],
        ]);
        return;
      }
      const corners = o.dotShape === "round" ? 16 : 4;
      const r = cell * Math.sqrt(dark) * (o.dotShape === "round" ? 0.6 : 0.7);
      out.push(
        Array.from({ length: corners }, (_, i): Vec2 => {
          const a = ((i + 0.5) / corners) * 2 * Math.PI;
          return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
        }),
      );
    });
  }
  return out;
}

/** Joins every patch smaller than `least` points to the neighbour it touches most. */
function withoutSpecks(
  labels: Int16Array<ArrayBuffer>,
  width: number,
  least: number,
): Int16Array<ArrayBuffer> {
  const seen = new Uint8Array(labels.length);
  const out = labels.slice();
  const beside = (i: number) => [
    ...(i % width > 0 ? [i - 1] : []),
    ...(i % width < width - 1 ? [i + 1] : []),
    ...(i >= width ? [i - width] : []),
    ...(i + width < labels.length ? [i + width] : []),
  ];
  for (let start = 0; start < labels.length; start++) {
    if (seen[start]) continue;
    const patch = [start];
    seen[start] = 1;
    const touches = new Map<number, number>();
    for (let n = 0; n < patch.length; n++) {
      for (const j of beside(patch[n] ?? 0)) {
        const label = labels[j] ?? -1;
        if (label !== labels[start]) touches.set(label, (touches.get(label) ?? 0) + 1);
        else if (!seen[j]) {
          seen[j] = 1;
          patch.push(j);
        }
      }
    }
    if (patch.length >= least || touches.size === 0) continue;
    const [[to]] = [...touches].sort((a, b) => b[1] - a[1]) as [[number, number]];
    for (const i of patch) out[i] = to;
  }
  return out;
}

/** How different two colours look; nothing where there is none. */
const apart = (a: Lab | undefined, b: Lab | undefined): number =>
  a && b ? Math.sqrt(squared(a, b)) : 0;

/** The points around one, those outside the picture left out. */
function* around(i: number, width: number, length: number, reach = 1): Generator<number> {
  const [x, y] = [i % width, Math.floor(i / width)];
  for (let v = Math.max(0, y - reach); v <= y + reach && v * width < length; v++)
    for (let u = Math.max(0, x - reach); u <= Math.min(width - 1, x + reach); u++)
      if (v * width + u !== i) yield v * width + u;
}

/**
 * The points of a soft edge: neither one colour nor the other but between the
 * two beside them. A thin line is none: beside it the colours are alike.
 */
function softEdges(labs: readonly Lab[], width: number): Uint8Array {
  const ways = [1, width, width + 1, width - 1];
  return Uint8Array.from(labs, (at, i) => {
    const x = i % width;
    if (x === 0 || x === width - 1) return 0;
    return ways.some((way) => {
      const [a, b] = [labs[i - way], labs[i + way]];
      const whole = apart(a, b);
      return whole > SOFT && apart(at, a) + apart(at, b) < 1.15 * whole;
    })
      ? 1
      : 0;
  });
}

/** Marks as empty what is around the picture's shapes: its commonest colour at the border. */
function backgroundOf(labs: readonly Lab[], empty: Uint8Array, width: number): void {
  const border = labs.flatMap((lab, i) => {
    const x = i % width;
    const outer = x === 0 || x === width - 1 || i < width || i >= labs.length - width;
    return outer && !empty[i] ? [{ lab, i }] : [];
  });
  if (border.length === 0) return;
  const alike = (lab: Lab) => border.reduce((n, b) => n + (apart(b.lab, lab) < SOFT ? 1 : 0), 0);
  // A few places are enough to find it.
  const tries = border.filter((_, k) => k % Math.ceil(border.length / 60) === 0);
  const best = tries.reduce((a, b) => (alike(b.lab) > alike(a.lab) ? b : a));
  const open = border.filter((b) => apart(b.lab, best.lab) < SOFT).map((b) => b.i);
  for (const i of open) empty[i] = 1;
  for (let i = open.pop(); i !== undefined; i = open.pop())
    for (const n of around(i, width, labs.length)) {
      if (empty[n] || apart(labs[n], best.lab) >= SOFT) continue;
      empty[n] = 1;
      open.push(n);
    }
}

/** Each point gets the label most points around it have; its own wins a tie. */
function evened(labels: Int16Array, width: number, reach: number): Int16Array<ArrayBuffer> {
  return Int16Array.from(labels, (own, i) => {
    if (reach < 1) return own;
    const counts = new Map([[own, 1.5]]);
    for (const n of around(i, width, labels.length, reach)) {
      const label = labels[n] ?? -1;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  });
}

/** The picture split into colours, the one with the most points first. */
function coloured(p: Pixels, o: PictureOptions, filaments: readonly string[]): Art | undefined {
  const read = (from: PictureOptions["channel"]) => sample(p, o, (rgba) => inkOf(from, rgba));
  // On white, as dark as it lacks this colour.
  const channel = (from: "red" | "green" | "blue") => {
    const ink = read(from);
    return ink && adjusted(ink, o);
  };
  const [r, g, b] = [channel("red"), channel("green"), channel("blue")];
  const solid = read("opacity");
  if (!r || !g || !b || !solid) return undefined;
  const { width, height } = r;
  const level = (from: Ink, i: number) => Math.round((1 - (from.at[i] ?? 0)) * 255);
  const points = Array.from(r.at, (_, i): Rgb => [level(r, i), level(g, i), level(b, i)]);
  const labs = points.map(oklab);
  const empty = Uint8Array.from(solid.at, (v) => (v >= 0.5 ? 0 : 1));
  if (o.background) backgroundOf(labs, empty, width);
  const soft = softEdges(labs, width);
  const there = points.filter((_, i) => !empty[i]);
  const clear = points.filter((_, i) => !empty[i] && !soft[i]);
  const seen = clear.length > 0 ? clear : there;
  if (seen.length === 0) return undefined;
  const palette =
    o.colourFrom === "filaments" && filaments.length > 0
      ? bestOf(seen, [...new Set(filaments)], o.colours)
      : paletteOf(seen, o.colours);
  const choices = palette.map((c) => oklab(rgbOf(c)));
  const OPEN = -2;
  let labels = Int16Array.from(labs, (lab, i) =>
    empty[i] ? -1 : soft[i] && clear.length > 0 ? OPEN : nearest(lab, choices),
  );
  // A soft edge goes to the side it looks more like, from both sides inwards.
  for (let left = labels.filter((l) => l === OPEN).length; left > 0;) {
    const before = labels;
    labels = Int16Array.from(before, (label, i) => {
      if (label !== OPEN) return label;
      let [best, least] = [OPEN, Infinity];
      for (const n of around(i, width, before.length)) {
        const off = apart(labs[n], labs[i]);
        if (before[n] !== OPEN && off < least) [best, least] = [before[n] ?? OPEN, off];
      }
      return best;
    });
    const now = labels.filter((l) => l === OPEN).length;
    if (now === left) break;
    left = now;
  }
  labels = evened(labels, width, Math.min(5, Math.round(o.blur)));
  labels = withoutSpecks(labels, width, o.speck ** 2);
  const count = palette.map((_, k) => labels.reduce((n, l) => n + (l === k ? 1 : 0), 0));
  const order = palette
    .map((_, k) => k)
    .filter((k) => (count[k] ?? 0) > 0)
    .sort((a, b) => (count[b] ?? 0) - (count[a] ?? 0));
  // Each layer reaches under all that follow, so that no gap is left between two colours.
  const layers = order.flatMap((k, i): Layer[] => {
    const rest = new Set(order.slice(i));
    const region = { width, height, at: Float64Array.from(labels, (l) => (rest.has(l) ? 1 : 0)) };
    const polygons = contours(blurred(region, EVEN), 0.5).flatMap((loop) => {
      const simple = simplified(loop, o.simplify);
      return simple.length < 3 || Math.abs(signedArea(loop)) < 1 ? [] : [simple];
    });
    return polygons.length === 0 ? [] : [{ polygons, depth: 1, colour: palette[k] ?? "" }];
  });
  if (layers.length === 0) return undefined;
  return { layers, ...(o.trim ? boundsOf(layers) : { x0: 0, y0: 0, x1: width, y1: height }) };
}

/** The picture as outlines, undefined when nothing of it is left. */
export function trace(
  p: Pixels,
  o: PictureOptions,
  filaments: readonly string[] = [],
): Art | undefined {
  const art = outlined(p, o, filaments);
  const longest = Math.max(
    p.width * (1 - (o.cropLeft + o.cropRight) / 100),
    p.height * (1 - (o.cropTop + o.cropBottom) / 100),
  );
  return art && { ...art, perPixel: Math.min(1, o.detail / longest) };
}

function outlined(p: Pixels, o: PictureOptions, filaments: readonly string[]): Art | undefined {
  if (o.convert === "colours") return coloured(p, o, filaments);
  const read = sample(p, o, (rgba) => inkOf(o.channel, rgba));
  if (!read) return undefined;
  const ink = blurred(adjusted(read, o), o.blur);
  const outlines = (from: Ink, threshold: number) =>
    contours(from, threshold).flatMap((loop) => {
      const area = signedArea(loop) / 2;
      if (Math.abs(area) < Math.max(0.5, o.speck ** 2) || (area < 0 && o.fillHoles)) return [];
      const simple = simplified(loop, o.simplify);
      return simple.length < 3 ? [] : [simple];
    });
  const threshold = (from: Ink) =>
    Math.min(0.995, Math.max(0.005, o.autoThreshold ? bestThreshold(from) : 1 - o.threshold / 100));
  let layers: Layer[];
  switch (o.convert) {
    case "shape":
      layers = [{ polygons: outlines(ink, threshold(ink)), depth: 1 }];
      break;
    case "edges": {
      const edges = edgesOf(ink);
      layers = [{ polygons: outlines(edges, threshold(edges)), depth: 1 }];
      break;
    }
    case "dots":
      layers = [{ polygons: halftone(ink, o), depth: 1 }];
      break;
    case "steps":
      layers = Array.from({ length: o.steps }, (_, i) => ({
        polygons: outlines(ink, (i + 1) / (o.steps + 1)),
        depth: (i + 1) / o.steps,
      }));
  }
  layers = layers.filter((l) => l.polygons.length > 0);
  if (layers.length === 0) return undefined;
  if (!o.trim) return { layers, x0: 0, y0: 0, x1: ink.width, y1: ink.height };
  return { layers, ...boundsOf(layers) };
}

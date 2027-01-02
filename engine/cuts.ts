// Where a print is cut into tiles that fit the bed, and how fine its surface is. The view
// shows both before anything is built.
import { frameWide, highOf, type Design } from "./design.ts";
import { outlineOf } from "./outline.ts";
import { inside, type Vec2 } from "../kit/print/outline.ts";
import { bedFor, fits, MARGIN } from "./plates.ts";
import { clamp, type Grid } from "./raster.ts";

/** Dovetails, which end so far below the surface. */
export const KEY = { neck: 7, head: 11, long: 6, every: 45, cover: 0.8 };
/** Two springy prongs, `thick` wide, whose `barb`s catch in the next tile. */
export const TAB = { neck: 8, head: 9.2, long: 14, every: 60, thick: 1.6, barb: 0.6, play: 0.25 };
/** The knobs of a puzzle, as shares of the smallest side of a piece, and how wide they are at most. */
export const KNOB = { neck: 0.11, head: 0.2, long: 0.2, most: 24, least: 4 };
/** How far a knob of pieces of this size reaches into the next one, in mm. */
export const knobOf = (smallest: number) => {
  const head = Math.min(KNOB.most, smallest * KNOB.head);
  const by = head / KNOB.head;
  return { head, neck: KNOB.neck * by, long: KNOB.long * by };
};
/** How far a joint reaches into the next tile, in mm; with -1 the tiles take all of the bed. */
const REACH: Readonly<Record<Design["joint"], number>> = {
  keys: KEY.long,
  click: TAB.long,
  // At most as far as it can be: how large the pieces get follows from this.
  puzzle: KNOB.most,
  pins: -1,
  none: -1,
};
/** A loop to hang it: how far its middle is over the top, and the radius of the ring and its hole. */
export const LOOP = { up: 1.6, wide: 5.2, hole: 2.4 };
/** The most points a surface is built from. */
const MOST_POINTS = 420_000;

/** Lines across the object, in mm from its left and from its bottom. */
export interface Cuts {
  x: number[];
  y: number[];
}

/** What holds the tiles together. A lithophane is too thin, and light would show it. */
export const jointOf = (s: Design): Design["joint"] =>
  s.style === "lithophane" ? "none" : s.joint;
/** The same for the halves of a ball. */
export const halvesOf = (s: Design): Design["halves"] =>
  s.style === "lithophane" ? "none" : s.halves;

export interface Pictured {
  design: Design;
  labels: Uint8Array;
  /** Its texture steers where seams go. */
  light: Grid;
}

/** The object with its frame and loop, in mm from the lower left corner of the picture. */
function extent({ design: s, labels, light }: Pictured) {
  const high = highOf(s, light);
  const points = outlineOf(s, labels, light).flat();
  const size = { x0: 0, y0: 0, x1: s.width, y1: high };
  if (points.length > 0) {
    Object.assign(size, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    for (const [x, y] of points) {
      size.x0 = Math.min(size.x0, x);
      size.y0 = Math.min(size.y0, y);
      size.x1 = Math.max(size.x1, x);
      size.y1 = Math.max(size.y1, y);
    }
  }
  const frame = frameWide(s);
  return {
    x0: size.x0 - frame,
    y0: size.y0 - frame,
    x1: size.x1 + frame,
    y1: size.y1 + frame + (s.hang === "loop" ? LOOP.up + LOOP.wide : 0),
  };
}

/** The lines the object is cut along so that every tile fits the bed. */
export function cutsOf(from: Pictured): Cuts {
  const { design: s, labels, light } = from;
  if (s.bend !== 0 || s.ball || s.split === "none") return { x: [], y: [] };
  const size = extent(from);
  const bed = bedFor(s);
  const most = (bed: number) => bed - 2 * MARGIN - (REACH[jointOf(s)] + 1);
  const [w, h] = [size.x1 - size.x0, size.y1 - size.y0];
  if (s.split === "fit" && fits(s, w, h)) return { x: [], y: [] };
  const scale = s.width / light.width;
  /** How much a seam along a line would catch the eye: across a layer more than beside it. */
  const seen = (at: number, upright: boolean): number => {
    const { width, height } = light;
    const long = upright ? height : width;
    const line = upright ? at / scale : height - at / scale;
    const l = clamp(Math.round(line), 1, (upright ? width : height) - 2);
    let [on, rough] = [0, 0];
    for (let i = 0; i < long; i += 2) {
      const p = upright ? i * width + l : l * width + i;
      if (labels[p] > 0) on++;
      rough += Math.abs(light.at[p] - light.at[p + (upright ? 1 : width)]);
    }
    return (on * 2) / long + 0.1 - Math.min(0.1, (rough / long) * 2);
  };
  const needed = (long: number, bed: number) => Math.ceil(long / most(bed) - 1e-6);
  const along = (low: number, long: number, bed: number, n: number, upright: boolean) => {
    const each = long / n;
    const slack = Math.min((most(bed) - each) / 2, each * 0.18);
    return Array.from({ length: n - 1 }, (_, i) => {
      const at = low + each * (i + 1);
      if (!s.hideSeams || slack < 1) return at;
      let [best, least] = [at, Infinity];
      for (let d = -slack; d <= slack; d += 0.5) {
        const cost = seen(at + d, upright) + Math.abs(d / slack) * 0.02;
        if (cost < least) [best, least] = [at + d, cost];
      }
      return best;
    });
  };
  const beds = [
    [bed.bedWidth, bed.bedDepth],
    [bed.bedDepth, bed.bedWidth],
  ].map(([bw, bd]) => ({
    bw,
    bd,
    cols: s.split === "own" ? s.across : needed(w, bw),
    rows: s.split === "own" ? s.down : needed(h, bd),
  }));
  const count = (b: (typeof beds)[0]) => b.cols * b.rows;
  // Tiles of a set number may fit only when they are turned.
  const fit = beds.filter((b) => w / b.cols <= most(b.bw) && h / b.rows <= most(b.bd));
  const [first, other] = fit.length === 1 ? [fit[0], fit[0]] : beds;
  const { bw, bd, cols, rows } = count(other) < count(first) ? other : first;
  return { x: along(size.x0, w, bw, cols, true), y: along(size.y0, h, bd, rows, false) };
}

/** Where each row of tiles begins, from below, and where the last one ends, with frame and loop. */
export function rowsOf(from: Pictured, { y }: Cuts): number[] {
  const { design: s, labels, light } = from;
  const { y0, y1 } = extent({ ...from, design: { ...s, hang: "none" } });
  if (s.hang !== "loop" || s.bend > 0) return [y0, ...y, y1];
  const [, middle] = loopOf(s, outlineOf(s, labels, light), highOf(s, light));
  return [y0, ...y, Math.max(y1, middle + LOOP.wide)];
}

/** The middle of the loop that an object with this outline hangs from, over the top of its frame. */
export function loopOf(s: Design, outline: [number, number][][], high: number): Vec2 {
  const across = s.width / 2;
  return [across, topAt(outline, across, high) + frameWide(s) + LOOP.up];
}

/** How high an outline reaches there, in mm. */
export function topAt(loops: [number, number][][], x: number, high: number): number {
  for (let y = high; y > 0; y -= 0.25) if (inside(loops, x, y)) return y;
  return high;
}

/**
 * How far apart the points of a surface are, in mm: as fine as set, but no finer than the
 * picture has something to tell, and coarser for a large piece. `scale` is mm per point of
 * the picture, `wide` and `high` are of the piece.
 */
export function stepOf(s: Design, scale: number, wide: number, high: number): number {
  const step = Math.max(s.fineness, scale * 0.5);
  const points = (wide * high) / step ** 2;
  return points > MOST_POINTS ? step * Math.sqrt(points / MOST_POINTS) : step;
}

/** The same for the largest tile. */
export function finestOf({ design: s, light }: Pictured, cuts: Cuts): number {
  const high = highOf(s, light);
  const widest = (at: number[], end: number) =>
    Math.max(...[...at, end].map((v, i) => v - (i > 0 ? at[i - 1] : 0)));
  return stepOf(s, s.width / light.width, widest(cuts.x, s.width), widest(cuts.y, high));
}

// Lays things on as few print beds as possible, turned by a quarter where that helps. The
// same places serve the file (`write3mf`) and the view (`stand`).
import type { Bed } from "./printers.ts";
import { endsOf, type Triangles } from "./stl.ts";
import type { Item } from "./threemf.ts";

type Matrix = readonly number[];
type XY = readonly [x: number, y: number];

/** What a thing covers, seen from above, and how often it is printed. */
export interface Footprint {
  low: XY;
  high: XY;
  count?: number;
  /**
   * Things of different sorts never lie on one plate, for printers that do not change the
   * filament by themselves; `sortOf` makes one of the filaments. Without it all may lie together.
   */
  sort?: string;
}

/** The `sort` of a thing that is made of these filaments, given by their numbers. */
export const sortOf = (filaments: Iterable<number>): string =>
  [...new Set(filaments)]
    .sort((a, b) => a - b)
    .map((n) => String(n).padStart(3, "0"))
    .join("+");

/** A thing on one of the plates, which begin at 0, 0 each. */
export interface Placed extends Item {
  plate: number;
}

export interface Layout {
  plates: number;
  items: Placed[];
  /** The bed that was laid out on. */
  bed: Bed;
  /** The things that are larger than the bed; each lies on one of its own. */
  tooLarge: number[];
}

/** Each thing that stands by itself, with those after it that lie in it. */
export function withInlays<T>(all: readonly T[], isIn: (one: T) => boolean): T[][] {
  const out: T[][] = [];
  for (const one of all) {
    const host = out.at(-1);
    if (host && isIn(one)) host.push(one);
    else out.push([one]);
  }
  return out;
}

/** What meshes cover together, seen from above. */
export function footprintOf(
  meshes: Iterable<Pick<Triangles, "positions">>,
): Pick<Footprint, "low" | "high"> {
  const { low, high } = endsOf(meshes);
  return { low: [low[0], low[1]], high: [high[0], high[1]] };
}

/** What lies on each plate that has something, the first plate first. What says no plate is on that. */
export const onPlates = <T>(
  all: readonly T[],
  plateOf: (one: T, i: number) => number | undefined,
): T[][] =>
  [...Map.groupBy(all, (one, i) => plateOf(one, i) ?? 0)]
    .sort(([a], [b]) => a - b)
    .map(([, on]) => on);

/** How many filaments a file has, of several files the one with the most: for `exportArea`. */
export const mostFilaments = (plates: readonly Iterable<number>[]): number =>
  Math.max(0, ...plates.map((filaments) => new Set(filaments).size));

/** Room between two things, and to the edge of the bed where there is some, in mm. */
const GAP = 5;
const EDGE = 4;

/** Whether something of this size has room on the bed, turned by a quarter if need be. */
export const fitsBed = (wide: number, deep: number, { bedWidth, bedDepth }: Bed): boolean =>
  (wide <= bedWidth + 0.01 && deep <= bedDepth + 0.01) ||
  (wide <= bedDepth + 0.01 && deep <= bedWidth + 0.01);

interface Space {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What is left free around a thing, as the largest rectangles there are. */
function without(free: readonly Space[], used: Space): Space[] {
  const out = free.flatMap((f) => {
    if (
      used.x >= f.x + f.w ||
      used.x + used.w <= f.x ||
      used.y >= f.y + f.h ||
      used.y + used.h <= f.y
    )
      return [f];
    return [
      { ...f, w: used.x - f.x },
      { ...f, h: used.y - f.y },
      { ...f, x: used.x + used.w, w: f.x + f.w - used.x - used.w },
      { ...f, y: used.y + used.h, h: f.y + f.h - used.y - used.h },
    ].filter((s) => s.w > 1 && s.h > 1);
  });
  const within = (a: Space, b: Space) =>
    a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  return out.filter(
    (a, i) => !out.some((b, j) => i !== j && within(a, b) && !(within(b, a) && i < j)),
  );
}

/** A thing where it lies: its lower left corner and its size as it lies there. */
interface Lying extends Space {
  thing: number;
  plate: number;
  turned: boolean;
}

function lie(
  all: readonly { thing: number; w: number; h: number }[],
  { bedWidth, bedDepth }: Bed,
  apart: boolean,
): { plates: number; lying: Lying[] } {
  const plates: Space[][] = [];
  const lying: Lying[] = [];
  for (const { thing, w, h } of all) {
    let best: { plate: number; s: Space; turned: boolean; left: number } | undefined;
    const look = (free: readonly Space[], plate: number) => {
      for (const s of free)
        for (const turned of [false, true]) {
          const [a, b] = turned ? [h, w] : [w, h];
          if (a + GAP > s.w + 0.01 || b + GAP > s.h + 0.01) continue;
          const left = Math.min(s.w - a, s.h - b) + (turned ? 0.01 : 0);
          if (!best || plate < best.plate || (plate === best.plate && left < best.left))
            best = { plate, s, turned, left };
        }
    };
    if (!apart) plates.forEach(look);
    if (!best) {
      const fresh = {
        x: EDGE,
        y: EDGE,
        w: bedWidth - 2 * EDGE + GAP,
        h: bedDepth - 2 * EDGE + GAP,
      };
      plates.push([fresh]);
      look([fresh], plates.length - 1);
    }
    if (!best) {
      // It needs the edge, too, or more than there is: a plate for itself.
      const plate = plates.length - 1;
      plates[plate] = [];
      const turned =
        !(w <= bedWidth + 0.01 && h <= bedDepth + 0.01) && fitsBed(w, h, { bedWidth, bedDepth });
      lying.push({ thing, plate, x: 0, y: 0, turned, w: turned ? h : w, h: turned ? w : h });
      continue;
    }
    const { plate, s, turned } = best;
    const [a, b] = turned ? [h, w] : [w, h];
    lying.push({ thing, plate, x: s.x, y: s.y, w: a, h: b, turned });
    plates[plate] = without(plates[plate] ?? [], { x: s.x, y: s.y, w: a + GAP, h: b + GAP });
  }
  return { plates: plates.length, lying };
}

/** The same for one sort after the other, each on plates of its own. */
function lieSorted(
  all: readonly { thing: number; sort: string; w: number; h: number }[],
  bed: Bed,
  apart: boolean,
): { plates: number; lying: Lying[] } {
  let plates = 0;
  const lying: Lying[] = [];
  const sorts = [...Map.groupBy(all, (t) => t.sort)].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [, own] of sorts) {
    const on = lie(own, bed, apart);
    for (const l of on.lying) lying.push({ ...l, plate: l.plate + plates });
    plates += on.plates;
  }
  return { plates, lying };
}

/** Whether it fits as it is, with the margin: what is alone on a plate is then not turned. */
const hasRoom = (w: number, h: number, { bedWidth, bedDepth }: Bed) =>
  w + 2 * EDGE <= bedWidth + 0.01 && h + 2 * EDGE <= bedDepth + 0.01;

/** The things of a plate as they were before they were turned. */
const sizes = (lies: readonly Lying[]) =>
  lies.map(({ thing, w, h, turned }) => ({ thing, w: turned ? h : w, h: turned ? w : h }));

/** Lays them on the smallest part of one plate that is about square; `most` has room for all. */
function close(
  all: Parameters<typeof lie>[0],
  plate: number,
  most: Bed | undefined,
): { bed: Bed; lying: Lying[] } {
  let side = Math.sqrt(all.reduce((sum, t) => sum + (t.w + GAP) * (t.h + GAP), 0)) + 2 * EDGE;
  for (;;) {
    const bed = {
      bedWidth: Math.min(side, most?.bedWidth ?? side),
      bedDepth: Math.min(side, most?.bedDepth ?? side),
    };
    const { plates, lying } = lie(all, bed, false);
    const full = bed.bedWidth === most?.bedWidth && bed.bedDepth === most.bedDepth;
    if (plates <= 1 || full) return { bed, lying: lying.map((l) => ({ ...l, plate })) };
    side *= 1.05;
  }
}

/**
 * Lays the things on as few plates as it can, the largest first, and all of a plate around
 * its middle. Without a bed they lie on one that is about square and just large enough.
 * `apart` gives every thing a plate of its own. The plates of a `sort` follow each other.
 */
export function layOut(
  things: readonly Footprint[],
  known: Bed | undefined,
  { apart = false }: { apart?: boolean } = {},
): Layout {
  const all = things
    .flatMap(({ low, high, count = 1, sort = "" }, thing) =>
      Array.from({ length: count }, () => ({
        ...{ thing, sort },
        ...{ w: high[0] - low[0], h: high[1] - low[1] },
      })),
    )
    .sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h);
  const { bed, lying, plates } = known
    ? { bed: known, ...lieSorted(all, known, apart) }
    : { ...close(all, 0, undefined), plates: 1 };
  const items: Placed[] = [];
  for (let plate = 0; plate < plates; plate++) {
    const lies = lying.filter((l) => l.plate === plate);
    // What leaves room lies close together in the middle, where a bed is warmest and flattest.
    const [alone] = lies.length === 1 ? lies : [];
    let own = lies;
    if (alone?.turned && hasRoom(alone.h, alone.w, bed))
      own = [{ ...alone, turned: false, w: alone.h, h: alone.w }];
    else if (known && lies.length > 1) own = close(sizes(lies), plate, known).lying;
    const [left, front] = [Math.min(...own.map((l) => l.x)), Math.min(...own.map((l) => l.y))];
    const right = Math.max(...own.map((l) => l.x + l.w));
    const back = Math.max(...own.map((l) => l.y + l.h));
    const [dx, dy] = [(bed.bedWidth - right - left) / 2, (bed.bedDepth - back - front) / 2];
    for (const { thing, turned, x, y } of own) {
      const { low = [0, 0], high = [0, 0] } = things[thing] ?? {};
      // Turned around 0, 0, what was at the back is on the left.
      const corner = turned ? [-high[1], low[0]] : low;
      items.push({
        thing,
        plate,
        turned,
        x: x + dx - (corner[0] ?? 0),
        y: y + dy - (corner[1] ?? 0),
      });
    }
  }
  const tooLarge = things.flatMap(({ low, high }, i) =>
    fitsBed(high[0] - low[0], high[1] - low[1], bed) ? [] : [i],
  );
  return { plates, items, bed, tooLarge };
}

/** Room between two beds that are shown together, in mm. */
const AISLE = 30;

/** Where the plates are shown together: the middle of each, in rows from the back left on, around 0, 0. */
export function bedsOf({ plates, bed }: Pick<Layout, "plates" | "bed">): {
  middle: XY;
  size: XY;
}[] {
  const across = Math.ceil(Math.sqrt(plates));
  const down = Math.ceil(plates / across);
  const [wide, deep] = [bed.bedWidth + AISLE, bed.bedDepth + AISLE];
  return Array.from({ length: plates }, (_, i) => ({
    middle: [
      ((i % across) - (across - 1) / 2) * wide,
      ((down - 1) / 2 - Math.floor(i / across)) * deep,
    ],
    size: [bed.bedWidth, bed.bedDepth],
  }));
}

/** Brings a thing to its place on the bed it lies on, which is one of `bedsOf`. */
export function stand(item: Item, { middle, size }: { middle: XY; size: XY }): Matrix {
  const [x, y] = [middle[0] - size[0] / 2 + item.x, middle[1] - size[1] / 2 + item.y];
  // prettier-ignore
  return item.turned
    ? [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, x, y, 0, 1]
    : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, 0, 1];
}

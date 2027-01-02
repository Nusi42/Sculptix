// Texts and pictures of one's own on the front, the back or the stand: where they lie, and how they
// are cut in or stand out.
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { SPOOL_LIMITS } from "../kit/print/colour.ts";
import { AS_OBJECT } from "../kit/work/filaments.ts";
import { choicesIn, numbersIn, switchesIn, textIn } from "../kit/work/read.ts";
import type { Art, Vec2 } from "../kit/print/outline.ts";
import { isKeptPicture, tracedOnce, usualPicture, type Pixels } from "../kit/print/picture.ts";
import { clamp, radians, sampleAt, type Grid } from "./raster.ts";
import { capitalOf, FONTS, textArt, type Font } from "../kit/print/text.ts";

export const MARK_CHOICES = {
  side: ["front", "back", "stand"],
  kind: ["text", "picture"],
  font: FONTS.map((f) => f.value),
  convert: ["shape", "edges", "dots", "steps", "colours"],
  look: ["raised", "engraved", "level"],
} as const;
type Of<K extends keyof typeof MARK_CHOICES> = (typeof MARK_CHOICES)[K][number];

export interface Mark {
  side: Of<"side">;
  kind: Of<"kind">;
  /** Lines of text. */
  text: string;
  /** A data: address. */
  picture: string;
  font: Font;
  /** What a picture is turned into. */
  convert: Of<"convert">;
  invert: boolean;
  /** At most so many of the filaments, for a picture in colours. */
  colours: number;
  /**
   * What is raised follows the relief, what is level has one height above all that is below it. On the
   * back everything is engraved, as it lies on the bed.
   */
  look: Of<"look">;
  /** -1: that of what it is on. */
  filament: number;
  /** The height of a capital letter, or of the picture, in mm. */
  size: number;
  /** How far it stands out or goes in, in mm. */
  depth: number;
  /** Its middle as shares of the width and the height, from the lower left as one looks at it. */
  x: number;
  y: number;
  /** Degrees, to the left. */
  turn: number;
}
export const NEW_MARK: Mark = {
  side: "back",
  kind: "text",
  text: "",
  picture: "",
  font: "rounded",
  convert: "shape",
  invert: false,
  colours: 4,
  look: "engraved",
  filament: AS_OBJECT,
  size: 8,
  depth: 0.6,
  x: 0.5,
  y: 0.5,
  turn: 0,
};
/** The places that a filament can have in the list. */
export const FILAMENT_PLACES = [0, SPOOL_LIMITS.most - 1] as const;
/** The same where there is no need of one of its own. */
export const OWN_FILAMENT = [AS_OBJECT, FILAMENT_PLACES[1]] as const;
export const MARK_LIMITS = {
  colours: [2, 8],
  filament: OWN_FILAMENT,
  size: [2, 1000],
  depth: [0.2, 5],
  x: [0, 1],
  y: [0, 1],
  turn: [-180, 180],
} as const satisfies Partial<Record<keyof Mark, readonly [number, number]>>;
export const MOST_MARKS = 12;
export const MARK_LETTERS = 400;
/** How long the address of a picture may be. */
export const MARK_PICTURE = 4_000_000;

/** A mark from a file: what is missing or impossible gets its usual value. */
export function readMark(raw: Readonly<Record<string, unknown>>, filaments: number): Mark {
  const out: Mark = {
    ...NEW_MARK,
    ...choicesIn(raw, MARK_CHOICES, NEW_MARK),
    ...numbersIn(raw, MARK_LIMITS, NEW_MARK, ["colours", "filament"]),
    ...switchesIn(raw, NEW_MARK),
    text: textIn(raw.text, MARK_LETTERS, NEW_MARK.text),
  };
  out.filament = Math.min(filaments - 1, out.filament);
  // Never an address that something would be loaded from.
  if (isKeptPicture(raw.picture, MARK_PICTURE)) out.picture = raw.picture;
  return out;
}

export const isEmpty = (m: Mark): boolean =>
  m.kind === "text" ? m.text.trim() === "" : m.picture === "";

/** Whether each of its colours gets the filament that is most like it. */
export const inColours = (m: Pick<Mark, "kind" | "convert">): boolean =>
  m.kind === "picture" && m.convert === "colours";

/** A mark as outlines. */
export interface Written extends Art {
  /** What its size is the height of, in the units of the outlines: a capital letter, or the picture. */
  unit: number;
}

/** A mark as outlines. `colours` are those of the filaments that a picture is split into. */
export function artOf(
  m: Mark,
  pixels: Pixels | undefined,
  colours: readonly string[],
): Written | undefined {
  if (m.kind === "text") {
    const art = textArt(m.text.trim(), m.font);
    return art && { ...art, unit: capitalOf(m.font) };
  }
  if (!pixels) return undefined;
  const { convert, invert } = m;
  const options = usualPicture({ convert, invert, colours: m.colours, detail: 400 });
  const art = tracedOnce(pixels, options, colours);
  return art && { ...art, unit: art.y1 - art.y0 };
}

/** Where a mark really is, in mm from the lower left as one looks at it. */
export interface MarkPlace {
  x: number;
  y: number;
  /** Mm for each unit of its outlines. */
  scale: number;
  /** What part of the size that is set it has; less than 1 where there is no room for more. */
  share: number;
  /** Its own width and height before it is turned. */
  wide: number;
  tall: number;
}
/** How much of the width and the height a mark may take. */
const ROOM = 0.96;
/** It gets smaller where there is less room, and stays within the edges. */
export function placeOfMark(m: Mark, art: Written, wide: number, high: number): MarkPlace {
  const [w, h] = [Math.max(1e-6, art.x1 - art.x0), Math.max(1e-6, art.y1 - art.y0)];
  const wanted = m.size / Math.max(1e-6, art.unit);
  const angle = radians(m.turn);
  const [c, s] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const [across, up] = [w * c + h * s, w * s + h * c];
  const scale = Math.min(wanted, (ROOM * wide) / across, (ROOM * high) / up);
  const within = (at: number, half: number, all: number) => clamp(at * all, half, all - half);
  return {
    x: within(m.x, (across * scale) / 2, wide),
    y: within(m.y, (up * scale) / 2, high),
    scale,
    share: scale / wanted,
    wide: w * scale,
    tall: h * scale,
  };
}

/** From a point of a mark's outlines to its place on the object as it is seen from the front, in mm. */
export function onObject(m: Mark, art: Art, place: MarkPlace, wide: number): (p: Vec2) => Vec2 {
  const angle = radians(m.turn);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const [mx, my] = [(art.x0 + art.x1) / 2, (art.y0 + art.y1) / 2];
  return ([x, y]) => {
    const [u, v] = [(x - mx) * place.scale, (y - my) * place.scale];
    const [a, b] = [place.x + u * c - v * s, place.y + u * s + v * c];
    // Who looks at the back has its right on the left.
    return [m.side === "back" ? wide - a : a, b];
  };
}

/** The sloped front that a stand gets for texts and pictures: its lower and its upper edge from the side. */
export const SLOPE = { low: [-10, 3], high: [5.5, 16] } as const;
/** How long that front is from edge to edge. */
export const SLOPE_HIGH = Math.hypot(SLOPE.high[0] - SLOPE.low[0], SLOPE.high[1] - SLOPE.low[1]);
/** How wide the stand of an object is, in mm. */
export const standWide = (wide: number): number => clamp(wide * 0.5, 30, 140);
/** How wide and high the side is that a mark lies on, for an object of this size, in mm. */
export const sideOf = (side: Mark["side"], wide: number, high: number): [number, number] =>
  side === "stand" ? [standWide(wide), SLOPE_HIGH] : [wide, high];
/** How deep the slope can be engraved, clear of the slot behind it and the bed below it, in mm. */
const SLOPE_DEEP = 2;

/** What is left behind something engraved, in mm. */
const BEHIND = 0.8;
/** What there is to engrave, in mm. */
export interface Ground {
  base: number;
  layer: number;
  first: number;
  /** How deep it can go from each side, clear of holes, joints and pockets in it. */
  front: number;
  back: number;
}
/** How thick a base has to be for what is cut in from these sides: a layer of it stays. */
export const leastBase = (both: boolean, side: Mark["side"], g: Ground): number =>
  g.layer + (both || side === "front" ? g.layer : 0) + (both || side === "back" ? g.first : 0);
/**
 * How far a mark really stands out or goes in, or a part of it: always in whole layers. 0 where
 * the base is too thin to cut it in; the back goes first. Layers cross the slope of a stand, so there
 * any depth is as good.
 */
export function depthOf(m: Mark, all: readonly Mark[], g: Ground, share = 1): number {
  if (m.side === "stand")
    return Math.max(0.2, Math.min(m.depth, m.look === "engraved" ? SLOPE_DEEP : Infinity) * share);
  const shown = all.filter((one) => !isEmpty(one));
  const cuts = (side: Mark["side"]) =>
    shown.some((one) => one.side === side && (side === "back" || one.look === "engraved"));
  const raised = m.side === "front" && m.look !== "engraved";
  // What a note names is rounded, and has to do.
  const takes = (least: number) => g.base >= least - 0.006;
  const both = cuts("front") && cuts("back") && takes(leastBase(false, "back", g));
  if (!raised && !takes(leastBase(both && m.side === "front", m.side, g))) return 0;
  // What is cut in from both sides must not meet.
  const room = (g.base - BEHIND) / (both ? 2 : 1);
  const most = raised ? Infinity : Math.min(room, g[m.side]);
  // From behind the first layer comes first.
  const first = m.side === "back" ? g.first : g.layer;
  const layers = Math.min(
    Math.round((m.depth * share - first) / g.layer),
    Math.floor((most - first) / g.layer + 1e-6),
  );
  return first + Math.max(0, layers) * g.layer;
}

/** One colour or one depth of a mark. */
export interface Cut {
  side: Mark["side"];
  raised: boolean;
  region: CrossSection;
  /** In mm. */
  depth: number;
  /** -1: what it is on goes on in it. */
  filament: number;
  /** How high above the bed it ends where it is level, in mm. */
  top?: number;
}

/** The highest place of a relief below these outlines; `scale` is mm for each of its points. */
export function highestUnder(
  g: Grid,
  scale: number,
  outlines: readonly (readonly Vec2[])[],
): number {
  let most = 0;
  const high = g.height * scale;
  const reach = (x: number, y: number) => {
    most = Math.max(most, sampleAt(g, x / scale - 0.5, (high - y) / scale - 0.5));
  };
  // Row by row, from each edge to the next; what is thinner than a point is met at its corners.
  const rows = new Map<number, number[]>();
  for (const line of outlines) {
    let [bx, by] = line.at(-1) ?? [0, 0];
    for (const [ax, ay] of line) {
      reach(ax, ay);
      const row = (y: number) => (high - y) / scale - 0.5;
      const [from, to] = [Math.min(row(ay), row(by)), Math.max(row(ay), row(by))];
      for (let j = Math.max(0, Math.ceil(from)); j < Math.min(g.height, to); j++) {
        const x = ax + ((bx - ax) * (j - row(ay))) / (row(by) - row(ay));
        const met = rows.get(j);
        if (met) met.push(x);
        else rows.set(j, [x]);
      }
      [bx, by] = [ax, ay];
    }
  }
  for (const [j, met] of rows) {
    met.sort((a, b) => a - b);
    for (let n = 0; n + 1 < met.length; n += 2) {
      const last = Math.min(g.width - 1, Math.floor(met[n + 1] / scale));
      for (let i = Math.max(0, Math.floor(met[n] / scale)); i <= last; i++)
        most = Math.max(most, g.at[j * g.width + i]);
    }
  }
  return most;
}

export type Bodies = Map<number, Manifold>;

/**
 * One mark at each place: the later lie over the earlier, and what is alike becomes one. `marks` are
 * the cuts of each; `covered` is how many have nothing left.
 */
export function layered(
  k: ManifoldToplevel,
  marks: readonly (readonly Cut[])[],
): { cuts: Cut[]; covered: number } {
  const out = new Map<string, Cut[]>();
  const taken: Partial<Record<Mark["side"], CrossSection>> = {};
  let covered = 0;
  for (const cuts of [...marks].reverse()) {
    let left = 0;
    for (const c of [...cuts].reverse()) {
      const over = taken[c.side];
      const region = over ? c.region.subtract(over) : c.region;
      taken[c.side] = over ? over.add(c.region) : c.region;
      if (region.isEmpty()) continue;
      left++;
      const key = [c.side, c.raised, c.depth.toFixed(3), c.filament, c.top?.toFixed(3)].join();
      out.set(key, [...(out.get(key) ?? []), { ...c, region }]);
    }
    if (cuts.length > 0 && left === 0) covered++;
  }
  const cuts = [...out.values()].map((alike) => ({
    ...alike[0],
    region: alike.length === 1 ? alike[0].region : k.CrossSection.union(alike.map((c) => c.region)),
  }));
  return { cuts, covered };
}

/** What marks are cut into: the slot of its base, how thick that is, and its first layer, in mm. */
export interface CutInto {
  slot: number;
  thick: number;
  first: number;
}

/** Puts more into the body of a slot, or begins one. */
export function putInto(bodies: Bodies, slot: number, more: Manifold): Bodies {
  if (more.isEmpty()) return bodies;
  const there = bodies.get(slot);
  return bodies.set(slot, there ? there.add(more) : more);
}

/** `bodies` with a cut in them; `slot` is that of its own filament. */
export function withCut(
  k: ManifoldToplevel,
  bodies: Bodies,
  { side, raised, region, depth, top }: Cut,
  slot: number | undefined,
  base: CutInto,
): Bodies {
  const tall = Math.max(...[...bodies.values()].map((b) => b.boundingBox().max[2])) + depth + 1;
  const column = region.extrude(tall + 1).translate(0, 0, -1);
  const out: Bodies = new Map();
  const add = (at: number, more: Manifold) => {
    putInto(out, at, more);
  };
  if (side === "back") {
    const cutter = region.extrude(depth + 1).translate(0, 0, -1);
    for (const [at, b] of bodies) {
      add(at, b.subtract(cutter));
      if (slot !== undefined) add(slot, b.intersect(cutter));
    }
    return out;
  }
  // As one of its own: each cut would remember all faces of those before, more and more of them.
  const all = k.Manifold.union([...bodies.values()]).asOriginal();
  if (top !== undefined) {
    const slab = region.extrude(top);
    for (const [at, b] of bodies) add(at, b);
    if (slot !== undefined) add(slot, slab.subtract(all));
    else if (bodies.size === 1) add([...bodies.keys()][0], slab);
    // Drawn out, each goes on upwards where it is, and together they still leave no gap.
    else
      for (const [at, b] of bodies)
        add(
          at,
          b
            .scale([1, 1, (top + 1) / base.thick])
            .intersect(slab)
            .subtract(all),
        );
    return out;
  }
  if (!raised && (slot !== undefined || bodies.size === 1)) {
    // All above the surface moved down; one cut instead of taking the letters out and putting them back.
    const cutter = column.subtract(all.translate(0, 0, -depth));
    for (const [at, b] of bodies) add(at, b.subtract(cutter));
    if (slot !== undefined) add(slot, all.intersect(cutter));
    return out;
  }
  // The surface moved up or down, where the mark is: what is raised or cut in follows the relief.
  const moved = (b: Manifold) =>
    b
      .translate(0, 0, raised ? depth : -depth)
      .intersect(column)
      .trimByPlane([0, 0, 1], 0);
  const below = region.extrude(raised ? depth + 0.01 : base.first);
  if (raised && (slot !== undefined || bodies.size === 1)) {
    for (const [at, b] of bodies) add(at, b);
    // The surface moved up leaves no gap as long as it moves less than the base is thick.
    const block = depth < base.thick - 0.05 ? moved(all) : moved(all).add(below);
    if (slot === undefined) add([...bodies.keys()][0], block);
    else add(slot, block.subtract(all));
    return out;
  }
  for (const [at, b] of bodies) {
    add(at, b.subtract(column));
    // Of what comes down only the base gets into the first layer.
    add(at, raised || at === base.slot ? moved(b) : moved(b).subtract(below));
  }
  add(base.slot, below);
  return out;
}

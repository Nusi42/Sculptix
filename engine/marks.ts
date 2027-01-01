// Texts and pictures of one's own on the front or the back: where they lie, and how they are cut
// into a relief or stand out of it.
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { CAPITAL } from "../kit/print/fonts.ts";
import { boundsOf, signedArea, type Art, type Vec2 } from "../kit/print/outline.ts";
import { trace, type PictureOptions, type Pixels } from "../kit/print/picture.ts";
import { FONTS, textArt, type Font } from "../kit/print/text.ts";

export const MARK_CHOICES = {
  side: ["front", "back"],
  kind: ["text", "picture"],
  font: FONTS.map((f) => f.value),
  convert: ["shape", "edges", "dots", "steps", "colours"],
  look: ["raised", "engraved"],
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
  /** On the back everything is engraved, as it lies on the bed. */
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
  filament: -1,
  size: 8,
  depth: 0.6,
  x: 0.5,
  y: 0.5,
  turn: 0,
};
export const MARK_LIMITS = {
  colours: [2, 8],
  filament: [-1, 15],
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
  const out: Record<string, unknown> = { ...NEW_MARK };
  for (const [key, all] of Object.entries(MARK_CHOICES))
    if ((all as readonly unknown[]).includes(raw[key])) out[key] = raw[key];
  for (const [key, [low, high]] of Object.entries(MARK_LIMITS)) {
    const v = raw[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = Math.min(high, Math.max(low, v));
  }
  out.colours = Math.round(out.colours as number);
  out.filament = Math.min(filaments - 1, Math.round(out.filament as number));
  if (typeof raw.invert === "boolean") out.invert = raw.invert;
  if (typeof raw.text === "string") out.text = raw.text.slice(0, MARK_LETTERS);
  // Never an address that something would be loaded from.
  if (
    typeof raw.picture === "string" &&
    raw.picture.length <= MARK_PICTURE &&
    /^data:image\/(png|webp);base64,/.test(raw.picture)
  )
    out.picture = raw.picture;
  return out as unknown as Mark;
}

export const isEmpty = (m: Mark): boolean =>
  m.kind === "text" ? m.text.trim() === "" : m.picture === "";

/** From one line to the next, in heights of a capital letter. */
const LINE = 1.6;
/** The height of a capital letter in the units of a font. */
const capital = (font: Font) => (font === "strokes" ? 6 : CAPITAL);

/** Lines of text below each other, each in the middle. */
function linesOf(text: string, font: Font): Art | undefined {
  const polygons = text
    .trim()
    .split(/\r?\n/)
    .flatMap((line, i): Vec2[][] => {
      const art = textArt(line.trim(), font);
      if (!art) return [];
      const middle = (art.x0 + art.x1) / 2;
      const down = i * LINE * capital(font);
      return art.layers.flatMap((l) =>
        l.polygons.map((p) => p.map(([x, y]): Vec2 => [x - middle, y - down])),
      );
    });
  if (polygons.length === 0) return undefined;
  const layers = [{ polygons, depth: 1 }];
  return { layers, ...boundsOf(layers) };
}

const TRACED: Omit<PictureOptions, "convert" | "colours" | "invert"> = {
  ...{ colourFrom: "filaments", background: true, channel: "brightness" },
  ...{ brightness: 0, contrast: 0, autoThreshold: true, threshold: 50, steps: 4 },
  ...{ dots: 32, dotShape: "round", detail: 400, blur: 1, simplify: 0.3, speck: 3 },
  ...{ fillHoles: false, trim: true, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 },
};
/** What a picture was turned into last: that takes a while, and most changes leave it as it is. */
const traced = new WeakMap<Pixels, { of: string; art: Art | undefined }>();

/** A mark as outlines. `colours` are those of the filaments that a picture is split into. */
export function artOf(m: Mark, pixels: Pixels | undefined, colours: readonly string[]) {
  if (m.kind === "text") return linesOf(m.text, m.font);
  if (!pixels) return undefined;
  const of = JSON.stringify([m.convert, m.colours, m.invert, colours]);
  const last = traced.get(pixels);
  if (last?.of === of) return last.art;
  const { convert, invert } = m;
  const art = trace(pixels, { ...TRACED, convert, invert, colours: m.colours }, colours);
  traced.set(pixels, { of, art });
  return art;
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
export function placeOfMark(m: Mark, art: Art, wide: number, high: number): MarkPlace {
  const [w, h] = [Math.max(1e-6, art.x1 - art.x0), Math.max(1e-6, art.y1 - art.y0)];
  const wanted = m.size / (m.kind === "text" ? capital(m.font) : h);
  const angle = (m.turn * Math.PI) / 180;
  const [c, s] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const [across, up] = [w * c + h * s, w * s + h * c];
  const scale = Math.min(wanted, (ROOM * wide) / across, (ROOM * high) / up);
  const within = (at: number, half: number, all: number) =>
    Math.min(all - half, Math.max(half, at * all));
  return {
    x: within(m.x, (across * scale) / 2, wide),
    y: within(m.y, (up * scale) / 2, high),
    scale,
    share: scale / wanted,
    wide: w * scale,
    tall: h * scale,
  };
}

/** What a mark covers of the object, seen from the front, in mm. */
export function onObject(m: Mark, art: Art, place: MarkPlace, wide: number): Art["layers"] {
  const angle = (m.turn * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const [mx, my] = [(art.x0 + art.x1) / 2, (art.y0 + art.y1) / 2];
  return art.layers.map((layer) => ({
    ...layer,
    polygons: layer.polygons
      .filter((p) => signedArea(p) !== 0)
      .map((p) => {
        const there = p.map(([x, y]): Vec2 => {
          const [u, v] = [(x - mx) * place.scale, (y - my) * place.scale];
          const [a, b] = [place.x + u * c - v * s, place.y + u * s + v * c];
          // Who looks at the back has its right on the left.
          return [m.side === "back" ? wide - a : a, b];
        });
        return m.side === "back" ? there.reverse() : there;
      }),
  }));
}

/** What is left behind something engraved, in mm. */
const BEHIND = 0.8;
/** How deep something can be engraved in a base, when what hangs it takes some of it. */
export interface Ground {
  base: number;
  layer: number;
  first: number;
  /** How far holes reach into it from behind. */
  holes: number;
  /** Where pockets for layers that are printed by themselves end, if there are any. */
  pockets: number | undefined;
}
/** How far a mark really stands out or goes in: in whole layers on the front. */
export function depthOf(m: Mark, all: readonly Mark[], g: Ground): number {
  const shown = all.filter((one) => !isEmpty(one));
  const cuts = (side: Mark["side"]) =>
    shown.some((one) => one.side === side && (side === "back" || one.look === "engraved"));
  const whole = (v: number) => Math.max(1, Math.round(v / g.layer)) * g.layer;
  if (m.side === "front" && m.look === "raised") return whole(m.depth);
  // What is cut in from both sides must not meet.
  const room = (g.base - BEHIND) / (cuts("front") && cuts("back") ? 2 : 1);
  if (m.side === "front") {
    const most = Math.min(room, g.base - g.holes - 0.4);
    return whole(Math.min(m.depth, Math.floor(most / g.layer + 1e-6) * g.layer));
  }
  const most = Math.min(room, g.pockets === undefined ? Infinity : g.pockets - 0.4);
  return Math.max(g.first, Math.min(m.depth, most));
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
}

export type Bodies = Map<number, Manifold>;

/** `bodies` with a cut in them; `slot` is that of its own filament. */
export function withCut(
  k: ManifoldToplevel,
  bodies: Bodies,
  { side, raised, region, depth }: Cut,
  slot: number | undefined,
  base: number,
): Bodies {
  const tall = Math.max(...[...bodies.values()].map((b) => b.boundingBox().max[2])) + depth + 1;
  const column = region.extrude(tall + 1).translate(0, 0, -1);
  const out: Bodies = new Map();
  const add = (at: number, more: Manifold) => {
    if (more.isEmpty()) return;
    const there = out.get(at);
    out.set(at, there ? there.add(more) : more);
  };
  if (side === "back") {
    const cutter = region.extrude(depth + 1).translate(0, 0, -1);
    for (const [at, b] of bodies) {
      add(at, b.subtract(cutter));
      if (slot !== undefined) add(slot, b.intersect(cutter));
    }
    return out;
  }
  // The surface moved up or down, where the mark is: what is raised or cut in follows the relief.
  const moved = (b: Manifold) =>
    b
      .translate(0, 0, raised ? depth : -depth)
      .intersect(column)
      .trimByPlane([0, 0, 1], 0);
  const below = raised ? region.extrude(depth + 0.01) : undefined;
  if (slot === undefined) {
    for (const [at, b] of bodies) {
      add(at, b.subtract(column));
      add(at, moved(b));
    }
    if (below) add(base, below);
    return out;
  }
  const all = k.Manifold.union([...bodies.values()]);
  const now = below ? moved(all).add(below) : moved(all);
  if (raised) {
    for (const [at, b] of bodies) add(at, b);
    add(slot, now.subtract(all));
  } else {
    for (const [at, b] of bodies) add(at, b.subtract(column).add(b.intersect(now)));
    add(slot, all.intersect(column).subtract(now));
  }
  return out;
}

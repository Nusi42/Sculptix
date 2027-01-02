// From heights and colours to solids that can be printed.
import type { CrossSection, Manifold, ManifoldToplevel, Vec2 } from "manifold-3d";
import {
  cutsOf,
  halvesOf,
  jointOf,
  KEY,
  KNOB,
  knobOf,
  LOOP,
  loopOf,
  stepOf,
  TAB,
  topAt,
  type Cuts,
} from "./cuts.ts";
import { blocksOf, spread, type Block } from "./houses.ts";
import { fits, inOnePiece } from "./plates.ts";
import { usualColour } from "../kit/print/colour.ts";
import { changedByHand, heightsFromColours, standing, type Design, type Layer } from "./design.ts";
import { steadyIn } from "./filaments.ts";
import { loadKernel, solidOf, trianglesOf } from "../kit/print/kernel.ts";
import { shift, type Matrix } from "../kit/view/space.ts";
import { AS_OBJECT } from "../kit/work/filaments.ts";
import { note, type Note } from "./note.ts";
import { box, circle, figures, outlineOf } from "./outline.ts";
import { changesAlong, layersIn, stackOf, topOf, type Labels, type Paint } from "./paint.ts";
import { clamp, grid, highestOf, lowest, radians, sampleAt, type Grid } from "./raster.ts";
import { outlinesOf } from "./trace.ts";
import { inside, signedArea } from "../kit/print/outline.ts";
import { flatsOf } from "../kit/print/flats.ts";
import type { Pixels } from "../kit/print/picture.ts";
import { lettersNote } from "../kit/print/text.ts";
import {
  artOf,
  depthOf,
  highestUnder,
  inColours,
  isEmpty,
  layered,
  leastBase,
  onObject,
  placeOfMark,
  putInto,
  sideOf,
  SLOPE,
  SLOPE_HIGH,
  standWide,
  withCut,
  type Bodies,
  type Cut,
  type Ground,
  type Mark,
} from "./marks.ts";

/** One body of one filament. */
export interface PartMesh {
  name: string;
  /** The place of its filament in `Built.slots`. */
  slot: number;
  positions: Float32Array;
  triangles: Uint32Array;
  /** In mm³ and mm². */
  volume: number;
  surface: number;
}

/** What is printed in one go: bodies that belong together, standing on z = 0 at 0, 0. */
export interface Piece {
  name: string;
  parts: PartMesh[];
  size: [number, number, number];
  /** How often it is needed for one object. */
  count: number;
  /** Where the filament is changed by hand: the volume from each change to the next, in mm³. */
  bands?: number[];
  /** One of the picture's layers, printed by itself. */
  layer?: true;
  /** The number of the tile it is part of. */
  tile: number;
  /** Where it belongs in the whole, for the view that puts all together; undefined for extras. */
  at?: [number, number, number];
  /** How it is turned in the whole, if it is, and an extra where it is used: a matrix by columns. */
  pose?: Matrix;
  /** Of a stand with texts and pictures, where the lower left of the slope for them is in the whole. */
  slope?: Matrix;
}

/** Where a piece is in the whole, as a matrix by columns; undefined for what is not shown there. */
export const standOf = ({ at, pose }: Pick<Piece, "at" | "pose">): Matrix | undefined =>
  pose ?? (at && shift(...at));

interface Reach {
  low: [number, number, number];
  high: [number, number, number];
}
/** From where to where boxes of these sizes reach, each where its matrix by columns puts it. */
export function reachAt(boxes: readonly { size: Piece["size"]; stand: Matrix }[]): Reach {
  const low: Reach["low"] = [Infinity, Infinity, Infinity];
  const high: Reach["high"] = [-Infinity, -Infinity, -Infinity];
  for (const { size, stand: m } of boxes)
    for (const a of [0, 1, 2]) {
      const ends = size.map((v, i) => m[i * 4 + a] * v);
      low[a] = Math.min(low[a], m[12 + a] + ends.reduce((n, v) => n + Math.min(0, v), 0));
      high[a] = Math.max(high[a], m[12 + a] + ends.reduce((n, v) => n + Math.max(0, v), 0));
    }
  return { low, high };
}
/** From where to where the object reaches with all its tiles, without extras. */
export const reachOf = (pieces: readonly Pick<Piece, "at" | "pose" | "size">[]): Reach =>
  reachAt(
    pieces.flatMap((p) => {
      const stand = p.at && standOf(p);
      return stand ? [{ size: p.size, stand }] : [];
    }),
  );

/** How wide, high and deep the object is when it is done: bent, that is not what was printed flat. */
export function outerSize({ pieces, size }: Built, s: Design): [number, number, number] {
  if (s.bend === 0 || s.ball) return size;
  const { low, high } = reachOf(pieces);
  return [high[0] - low[0], high[2] - low[2], high[1] - low[1]];
}

/** A filament of the print: one the user has, or one a mixing nozzle melts. */
export interface Slot {
  name: string;
  colour: string;
  /** The user's filament, -1 for a mixture. */
  filament: number;
  shares?: number[];
}

export interface Built {
  pieces: Piece[];
  slots: Slot[];
  notes: Note[];
  /** Of all of it together, in mm. */
  size: [number, number, number];
  /** Where it is cut into tiles. */
  cuts: Cuts;
  /** How high texts and pictures end that are level, by their numbers. */
  tops?: ReadonlyMap<number, number>;
  /** How its tiles hold together, and whether each has its number on the back; not of one piece. */
  tiles?: { joint: Design["joint"]; numbered: boolean };
}

export interface Work {
  design: Design;
  /** In mm, base included. */
  heights: Grid;
  paint: Paint;
  labels: Uint8Array;
  /** Its texture steers where seams go. */
  light: Grid;
  /** The pictures of its marks, by their addresses. */
  pictures?: ReadonlyMap<string, Pixels>;
}

/** The space of a tile, with its joints. */
interface Tile {
  name: string;
  space: Manifold;
  window: Window;
  joint: Design["joint"];
  numbered: boolean;
}

/** How exact flat places are kept, in mm. */
const EXACT = 0.015;
/** A frame reaches this far over the picture's edge. */
const LAP = 0.8;
const KEYHOLE = { base: 3.6, wide: 4.4, head: 9, lip: 1.2, room: 1.8, long: 8 };
/** The shape of a joint that reaches along x into the next tile, and of its pocket. */
export function tabShape(): { tab: Vec2[]; pocket: Vec2[] } {
  const { neck, head, long, thick } = TAB;
  const side: Vec2[] = [
    [-0.5, neck / 2],
    [long - 3.6, neck / 2],
    // Steeper on the way out than on the way in.
    [long - 3, head / 2],
    [long - 2.4, head / 2],
    [long, neck / 2 - 0.6],
  ];
  const inner = neck / 2 - thick;
  const half: Vec2[] = [...side, [long, inner], [0.5, inner]];
  const both = (line: Vec2[]): Vec2[] => [
    ...line.map(([x, y]): Vec2 => [x, -y]),
    ...[...line].reverse(),
  ];
  return { tab: both(half), pocket: both(side) };
}
/** Outlines that nowhere bend inwards. */
const CONVEX = new Set(["rectangle", "rounded", "circle", "oval", "hexagon", "arch"]);
/** So thick at least are the keys and tabs between tiles. */
const LEDGE = 0.8;
const PIN = { width: 2, deep: 8, base: 3.4, every: 50 };
/** Gaps between houses narrower than this are closed, in mm. */
const GAP = 0.4;
/** The tray of a puzzle: its floor, its rim, how far that comes up beside the base, and the room around the pieces. */
const TRAY = { floor: 1.2, rim: 3, up: 1, room: 0.5 };
/** A knob of a puzzle that reaches along x into the next piece. */
export function knobShape({ neck, head, long }: ReturnType<typeof knobOf>): Vec2[] {
  const r = head / 2;
  const middle = long - r;
  const from = Math.PI - Math.asin(Math.min(1, neck / head));
  return [
    [-0.5, -neck / 2],
    ...Array.from({ length: 33 }, (_, i): Vec2 => {
      const a = -from + (2 * from * i) / 32;
      return [middle + r * Math.cos(a), r * Math.sin(a)];
    }),
    [-0.5, neck / 2],
  ];
}

/** Whether a layer is to be a piece of its own; the first one is what the others lie in. */
export const isApart = (layer: Layer, i: number): boolean => i > 0 && layer.piece && layer.shown;

/** What a design needs so that it works: a base thick enough for what goes into its back. */
export function settled(from: Design): { design: Design; notes: Note[] } {
  const notes: Note[] = [];
  const s: Design = from.ball
    ? round(from)
    : standing(from) && from.style === "bands"
      ? { ...from, change: "printer" }
      : from;
  const byLayers = s.style === "layers" || (s.style === "bands" && from.change === "hand");
  if (s.ball && (byLayers || changesAlong({ ...s, ball: false })))
    notes.push(note("Colours that come from the order of the layers do not work on a ball."));
  if (standing(s) && byLayers)
    notes.push(
      note("Colours that come from the order of the layers do not work in an upright print."),
    );
  if (changedByHand(s) && s.layers.some(isApart))
    notes.push(
      note(
        "Layers are no pieces of their own here: the filament is changed for the whole print at once.",
      ),
    );
  let base = s.base;
  const need = (least: number, why: Note) => {
    if (base >= least - 1e-6) return;
    base = least;
    notes.push(why);
  };
  if (s.style !== "lithophane" && s.bend === 0) {
    if (s.hang === "keyhole")
      need(KEYHOLE.base, note("The base is {0} thick to hold the keyhole.", { mm: KEYHOLE.base }));
    if (s.hang === "magnets")
      need(s.magnetDepth + 0.8, note("The base is thicker than set to cover the magnets."));
  }
  // Thin colours lie on something that carries them.
  if (s.style === "layers") base = Math.max(base, s.first + stackOf(s) * s.layer);
  return { design: base === s.base ? s : { ...s, base }, notes };
}

/** Where the pockets for layers that are printed by themselves end. */
const pocketFloor = (s: Design) => Math.max(s.first * 2, s.base - 1.2);
/** Whether layers are printed by themselves, which depends on all the rest, too. */
export const hasPockets = (s: Design): boolean =>
  s.bend === 0 &&
  !s.ball &&
  s.style !== "lithophane" &&
  // One that lies on the bed by itself would get the changes at the heights of the whole.
  !changedByHand(s) &&
  s.layers.some(isApart);
/** How deep the holes for magnets are, in mm: a little more than these, so that they do not stand out. */
const magnetHole = (s: Design): number => s.magnetDepth + 0.1;
/** What a settled design of this height leaves for what is engraved. */
export function groundOf(s: Design, high: number): Ground {
  const joint = s.bend > 0 || inOnePiece(s, high) ? "none" : jointOf(s);
  const hole =
    s.bend > 0
      ? 0
      : s.hang === "keyhole"
        ? KEYHOLE.lip + KEYHOLE.room
        : s.hang === "magnets"
          ? magnetHole(s)
          : 0;
  const keys = joint === "keys" || joint === "click" ? s.base - KEY.cover : 0;
  const pocket = hasPockets(s) ? pocketFloor(s) : undefined;
  // Beside a pin, in the middle of the base.
  const pin = joint === "pins" ? (s.base - PIN.width) / 2 : Infinity;
  // So much stays before or behind whatever is in there.
  const LEFT = 0.4;
  return {
    base: s.base,
    layer: s.layer,
    first: s.first,
    front: Math.min(s.base - Math.max(hole, keys, pocket ?? 0), pin) - LEFT,
    back: Math.min(pocket ?? Infinity, pin, s.frame === "none" ? Infinity : s.frameHeight) - LEFT,
  };
}
/** Whether it can have a stand: what is bent stands by itself. */
export const canHaveStand = (s: Pick<Design, "ball" | "bend">): boolean => s.ball || s.bend === 0;
/** Whether one is printed with it. */
export const hasStand = (s: Pick<Design, "stand" | "ball" | "bend">): boolean =>
  s.stand && canHaveStand(s);
/**
 * Whether texts and pictures of one's own can be on this side: a ball is round, and so is its stand;
 * in a lithophane light would show them.
 */
export const takesMarks = (s: Design, side: Mark["side"]): boolean =>
  !s.ball && (side === "stand" ? hasStand(s) : s.style !== "lithophane");

/** A ball has no outline, no back and no edge to stand on. */
const round = (s: Design): Design => ({
  ...s,
  ...{ shape: "rectangle", frame: "none", hang: "none", split: "none", bend: 0, upright: false },
  change: "printer",
  // Inside it is solid, so that it needs no supports; light has to come through a lithophane.
  base: s.style === "lithophane" ? s.base : Math.max(2, s.first + s.skin),
});

interface Window {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where the lines of a grid of heights are, in mm. */
interface Net {
  step: number;
  x: number[];
  y: number[];
}

/** Which cells of a net to use: 1 for yes, row by row. */
type Cells = (net: Net) => Uint8Array;

class Maker {
  readonly k: ManifoldToplevel;
  readonly s: Design;
  readonly w: Work;
  readonly notes: Note[];
  readonly slots: Slot[] = [];
  /** Where the back is written on. */
  written: CrossSection[] = [];
  /** How high each mark ends that is level, by its number. */
  readonly tops = new Map<number, number>();
  readonly wide: number;
  readonly high: number;
  /** mm per point of the picture. */
  readonly scale: number;
  readonly outline: CrossSection;
  readonly loops: Vec2[][];
  highest: number;
  /** The heights without the houses that are built as blocks, and what has which colour there. */
  readonly ground: Grid;
  readonly map: Labels;
  readonly blocks: readonly Block[];
  /** Whether the outline is the picture's own rectangle, which needs no cutting. */
  readonly exact: boolean;
  private trim: Manifold | undefined;

  constructor(k: ManifoldToplevel, w: Work, notes: Note[]) {
    this.k = k;
    this.w = w;
    this.s = w.design;
    this.notes = notes;
    this.scale = this.s.width / w.heights.width;
    this.wide = this.s.width;
    this.high = w.heights.height * this.scale;
    this.highest = highestOf(w.heights);
    const { blocks, ground, hole } = this.housed();
    this.blocks = blocks;
    this.ground = ground;
    this.map = blocks.length > 0 ? spread(w.paint.map, hole, w.heights.width) : w.paint.map;
    for (const b of blocks) this.highest = Math.max(this.highest, b.top);
    let loops = outlineOf(this.s, w.labels, w.heights);
    if (loops.length === 0) {
      notes.push(
        note("The shape follows your layers, but there is none yet: select something first."),
      );
      loops = [box(0, 0, this.wide, this.high)];
    }
    this.loops = loops;
    this.exact =
      this.s.shape === "rectangle" || (this.s.shape === "subject" && loops[0].length === 4);
    this.outline = k.CrossSection.nonZero(loops.map((l) => (turnsLeft(l) ? l : [...l].reverse())));
  }

  /** The houses of a map that get straight walls. */
  private housed(): ReturnType<typeof blocksOf> {
    const { s, w } = this;
    const none = { blocks: [], ground: w.heights, hole: new Uint8Array(0) };
    // Where every layer is drawn by itself, and in what is bent, there are only points.
    if (s.houses.length === 0 || s.ball || s.bend > 0 || heightsFromColours(s)) return none;
    if (s.style === "layers" || s.style === "lithophane") return none;
    if (s.style === "areas" && s.dots > 0) return none;
    const takes = (layer: number) => {
      const own = s.layers[layer] as Design["layers"][number] | undefined;
      return own !== undefined && own.shown && !(isApart(own, layer) && hasPockets(s));
    };
    const step = stepOf(s, this.scale, this.wide, this.high);
    return blocksOf(s.houses, w.heights, this.scale, w.labels, takes, 1 + step / this.scale);
  }

  /** The houses within a window as solids, by what `of` says of each. */
  private houses({ x0, y0, x1, y1 }: Window, of: (b: Block) => number): Map<number, Manifold> {
    const { k } = this;
    const solids = new Map<number, Manifold[]>();
    const level = new Map<string, { key: number; top: number; bottom: number; all: Block[] }>();
    const add = (key: number, m: Manifold) => solids.set(key, [...(solids.get(key) ?? []), m]);
    const flatOf = (all: readonly Block[]) =>
      k.CrossSection.nonZero(
        all.flatMap(({ rings }) =>
          rings.map((ring, i) => (turnsLeft(ring) === (i === 0) ? ring : [...ring].reverse())),
        ),
      )
        // No nozzle prints a gap as narrow as this; houses side by side become one.
        .offset(GAP / 2, "Miter")
        .offset(-GAP / 2, "Miter")
        .intersect(this.outline);
    for (const b of this.blocks) {
      const [ring] = b.rings;
      if (!ring.some(([x]) => x > x0) || !ring.some(([x]) => x < x1)) continue;
      if (!ring.some(([, y]) => y > y0) || !ring.some(([, y]) => y < y1)) continue;
      const key = of(b);
      if (b.roof !== "flat") {
        const walls = flatOf([b]);
        if (walls.isEmpty()) continue;
        const deep = b.top - b.eaves;
        const tent = k.Manifold.hull([
          ...b.corners.map(([x, y, up]): [number, number, number] => [x, y, b.eaves + up * deep]),
          ...b.corners
            .filter(([, , up]) => up === 0)
            .map(([x, y]): [number, number, number] => [x, y, b.bottom]),
        ]);
        add(key, this.block(walls, b.bottom, b.top + 1).intersect(tent));
        continue;
      }
      const top = Math.round(b.top * 20) / 20;
      const at = `${key} ${top}`;
      const same = level.get(at);
      if (!same) level.set(at, { key, top, bottom: b.bottom, all: [b] });
      else {
        same.bottom = Math.min(same.bottom, b.bottom);
        same.all.push(b);
      }
    }
    for (const { key, top, bottom, all } of level.values()) {
      const flat = flatOf(all);
      if (!flat.isEmpty() && top > bottom) add(key, this.block(flat, bottom, top));
    }
    return new Map([...solids].map(([key, all]) => [key, k.Manifold.union(all)]));
  }

  /** The relief within a window, houses included. */
  private whole3d(window: Window): Manifold | undefined {
    const ground = this.trimmed(this.between(window, this.ground));
    const houses = this.houses(window, () => 0).get(0);
    return ground && houses ? ground.add(houses) : (ground ?? houses);
  }

  slot(filament: number): number {
    const f = this.s.filaments[filament] ?? this.s.filaments[0];
    const at = this.slots.findIndex((x) => x.filament === filament);
    if (at >= 0) return at;
    return this.slots.push({ name: f.name, colour: usualColour(f), filament }) - 1;
  }

  flat(polygons: Vec2[][]): CrossSection {
    return this.k.CrossSection.evenOdd(polygons);
  }

  /** `shape` from one height to another. */
  block(shape: CrossSection, z0: number, z1: number): Manifold {
    return shape.extrude(z1 - z0).translate(0, 0, z0);
  }

  /** The grid that solids within a window are made of. On a rectangle it ends at the edges. */
  private net(window: Window): Net {
    const step = stepOf(this.s, this.scale, window.x1 - window.x0, window.y1 - window.y0);
    const over = this.exact ? 0 : 1;
    const axis = (from: number, to: number, end: number) => {
      const out: number[] = [];
      const last = Math.ceil(end / step - 1e-6) + over;
      const [a, b] = [Math.floor(from / step), Math.ceil(to / step)];
      for (let i = Math.max(-over, a); i <= Math.min(last, b); i++)
        out.push(this.exact ? Math.min(end, i * step) : i * step);
      return out;
    };
    return {
      step,
      x: axis(window.x0, window.x1, this.wide),
      y: axis(window.y0, window.y1, this.high),
    };
  }

  /**
   * What is between a surface and another below it, or the floor. With `cells`
   * only that part of it.
   */
  between(window: Window, top: Grid, bottom?: Grid, cells?: Cells): Manifold | undefined {
    const net = this.net(window);
    const [cols, rows] = [net.x.length, net.y.length];
    if (cols < 2 || rows < 2) return undefined;
    const n = cols * rows;
    const heights = (from: Grid) => {
      const z = new Float32Array(n);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++)
          z[j * cols + i] = sampleAt(
            from,
            net.x[i] / this.scale - 0.5,
            (this.high - net.y[j]) / this.scale - 0.5,
          );
      return z;
    };
    const z = heights(top);
    const low = bottom && heights(bottom);
    const on = cells?.(net);
    const has = (i: number, j: number) =>
      i >= 0 && j >= 0 && i < cols - 1 && j < rows - 1 && (!on || on[j * (cols - 1) + i] === 1);
    const place = new Int32Array(n).fill(-1);
    const verts: number[] = [];
    const tris: number[] = [];
    let count = 0;
    /** The point on the surface; the one below it has the next number. */
    const vert = (i: number, j: number) => {
      const at = j * cols + i;
      if (place[at] < 0) {
        place[at] = count;
        count += 2;
        verts.push(net.x[i], net.y[j], z[at], net.x[i], net.y[j], low ? low[at] : 0);
      }
      return place[at];
    };
    for (let j = 0; j < rows - 1; j++)
      for (let i = 0; i < cols - 1; i++) {
        if (!has(i, j)) continue;
        const [a, b, c, d] = [vert(i, j), vert(i + 1, j), vert(i + 1, j + 1), vert(i, j + 1)];
        const p = j * cols + i;
        // Along the flatter diagonal, so that ridges stay whole.
        if (Math.abs(z[p] - z[p + cols + 1]) > Math.abs(z[p + 1] - z[p + cols]))
          tris.push(a, b, d, b, c, d);
        else tris.push(a, b, c, a, c, d);
        tris.push(a + 1, c + 1, b + 1, a + 1, d + 1, c + 1);
        const wall = (q: number, r: number) => tris.push(q, q + 1, r + 1, q, r + 1, r);
        if (!has(i, j - 1)) wall(a, b);
        if (!has(i + 1, j)) wall(b, c);
        if (!has(i, j + 1)) wall(c, d);
        if (!has(i - 1, j)) wall(d, a);
      }
    if (count === 0) return undefined;
    const mesh = { positions: Float32Array.from(verts), triangles: Uint32Array.from(tris) };
    return solidOf(this.k, mesh).simplify(EXACT);
  }

  /** The cells of a net around the places that have a tone. */
  private around(tone: number): Cells {
    const { map } = this;
    const { width, height } = this.w.heights;
    const BLOCK = 8;
    return ({ x, y, step }) => {
      const [cols, rows] = [x.length - 1, y.length - 1];
      const [bw, bh] = [Math.ceil(cols / BLOCK), Math.ceil(rows / BLOCK)];
      const on = new Uint8Array(bw * bh);
      const REACH = 3 * this.scale + step;
      const point = (mm: number) => mm / this.scale;
      for (let b = 0; b < bw * bh; b++) {
        const [i, j] = [(b % bw) * BLOCK, Math.floor(b / bw) * BLOCK];
        const u0 = Math.max(0, Math.floor(point(x[i] - REACH)));
        const u1 = Math.min(width - 1, Math.ceil(point(x[Math.min(cols, i + BLOCK)] + REACH)));
        const v0 = Math.max(0, Math.floor(point(this.high - y[Math.min(rows, j + BLOCK)] - REACH)));
        const v1 = Math.min(height - 1, Math.ceil(point(this.high - y[j] + REACH)));
        for (let v = v0; v <= v1 && !on[b]; v++)
          for (let u = u0; u <= u1; u++)
            if (map[v * width + u] === tone) {
              on[b] = 1;
              break;
            }
      }
      // Blocks that meet only at a corner would share an edge: one more joins them.
      for (let again = true; again;) {
        again = false;
        for (let j = 0; j < bh - 1; j++)
          for (let i = 0; i < bw - 1; i++) {
            const a = j * bw + i;
            const [b, c, d] = [a + 1, a + bw, a + bw + 1];
            if (on[a] && on[d] && !on[b] && !on[c]) on[b] = 1;
            else if (on[b] && on[c] && !on[a] && !on[d]) on[a] = 1;
            else continue;
            again = true;
          }
      }
      const out = new Uint8Array(cols * rows);
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++)
          out[j * cols + i] = on[Math.floor(j / BLOCK) * bw + Math.floor(i / BLOCK)];
      return out;
    };
  }

  /** For each number of a map the places it has, side by side without gaps. */
  regions(map: Labels, width: number, height: number, scale: number): Map<number, CrossSection> {
    const count = new Map<number, number>();
    for (const v of map) count.set(v, (count.get(v) ?? 0) + 1);
    const order = [...count].sort((a, b) => b[1] - a[1]).map(([v]) => v);
    const out = new Map<number, CrossSection>();
    let covered: CrossSection | undefined;
    // From the last to the first: each reaches under all that come after it.
    for (let k = order.length - 1; k >= 0; k--) {
      if (k === 0) {
        out.set(order[0], covered ? this.everything().subtract(covered) : this.everything());
        break;
      }
      const rest = new Set(order.slice(k));
      const all = this.flat(
        outlinesOf(
          map.map((v) => (rest.has(v) ? 1 : 0)),
          width,
          height,
          scale,
        ),
      );
      out.set(order[k], covered ? all.subtract(covered) : all);
      covered = covered ? all.add(covered) : all;
    }
    return out;
  }

  private everything(): CrossSection {
    return this.flat([box(-2, -2, this.wide + 2, this.high + 2)]);
  }

  /** Cut to the outline, where the net does not end there by itself. */
  private trimmed(m: Manifold | undefined): Manifold | undefined {
    if (!m || this.exact) return m;
    this.trim ??= this.block(this.outline, -1, this.highest + 1);
    return m.intersect(this.trim);
  }

  /** The slot of the body, which carries what is put on: of a painting, its first colour from below. */
  body(): number {
    const { s, w } = this;
    const first = s.style === "bands" ? w.paint.bands.at(0) : undefined;
    return this.slot(first?.filament ?? s.bodyFilament);
  }

  /** Makes what draws the bodies of the picture, by slot, within a window. */
  picture(): (window: Window) => Map<number, Manifold> {
    const { s, w } = this;
    const { width, height } = w.heights;
    const collect = (all: readonly (readonly [number, Manifold | undefined])[]) => {
      const out = new Map<number, Manifold>();
      for (const [slot, part] of all) if (part) putInto(out, slot, part);
      return out;
    };
    if (s.style === "bands" && s.change === "printer") {
      const { bands } = w.paint;
      const slots = bands.map((b) => this.slot(b.filament));
      return (window) => {
        let above = this.whole3d(window);
        return collect(
          bands.map((_, i) => {
            const next = bands.at(i + 1);
            if (!above) return [slots[i], undefined];
            if (!next) return [slots[i], above];
            const [upper, own] = above.splitByPlane([0, 0, 1], topOf(next.from - 1, s));
            above = upper;
            return [slots[i], own];
          }),
        );
      };
    }
    const body = this.body();
    if (s.style === "areas" || s.style === "nozzle") {
      const slots = w.paint.tones.map((t) => {
        if (!t.shares) return this.slot(t.filament);
        const name = t.shares
          .flatMap((share, i) => (share > 0 ? `${share * 100} % ${s.filaments[i].name}` : []))
          .join(" + ");
        const { colour, shares } = t;
        return this.slots.push({ name, colour, filament: -1, shares }) - 1;
      });
      // The colours lie on the body like a skin, thick enough on slopes, too.
      const least = lowest(this.ground, Math.max(1, Math.round(0.9 / this.scale)));
      const floor = grid(
        width,
        height,
        least.at.map((v) => Math.max(s.first, v - s.skin)),
      );
      const regions = [...this.regions(this.map, width, height, this.scale)].map(
        ([tone, region]) => ({
          tone,
          prism: this.block(region.intersect(this.outline), -1, this.highest + 1),
        }),
      );
      return (window) => {
        const all = collect([
          [body, this.trimmed(this.between(window, floor))],
          ...regions.map(({ tone, prism }) => {
            const skin = this.between(window, this.ground, floor, this.around(tone));
            return [slots[tone], skin?.intersect(prism)] as const;
          }),
        ]);
        // A house is of its colour all through, walls included.
        let out: Bodies = all;
        for (const [slot, house] of this.houses(window, (b) => slots[w.paint.map[b.point]]))
          out = joined(out, slot, house);
        return out;
      };
    }
    if (s.style === "layers") {
      const sheets = this.sheets();
      return (window) => {
        const tile = this.flat([box(window.x0, window.y0, window.x1, window.y1)]);
        const all = new Map<number, Manifold[]>();
        for (const { slot, shape, z0, z1 } of sheets) {
          const own = shape.intersect(tile);
          if (!own.isEmpty()) all.set(slot, [...(all.get(slot) ?? []), this.block(own, z0, z1)]);
        }
        return collect(
          [...all].map(([slot, blocks]) => [
            slot,
            blocks.length === 1 ? blocks[0] : this.k.Manifold.union(blocks),
          ]),
        );
      };
    }
    return (window) => collect([[body, this.whole3d(window)]]);
  }

  /** Colours made of thin layers: every layer of the print is drawn by itself. */
  private sheets(): { slot: number; shape: CrossSection; z0: number; z1: number }[] {
    const { s, w } = this;
    const step = Math.max(s.fineness, this.scale);
    const cols = Math.round(this.wide / step);
    const rows = Math.round(this.high / step);
    const scale = this.wide / cols;
    const n = cols * rows;
    const count = new Uint16Array(n);
    const tone = new Uint8Array(n);
    let most = 0;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const x = Math.min(w.heights.width - 1, Math.floor(((i + 0.5) / cols) * w.heights.width));
        const y = Math.min(w.heights.height - 1, Math.floor(((j + 0.5) / rows) * w.heights.height));
        const at = y * w.heights.width + x;
        count[j * cols + i] = layersIn(w.heights.at[at], s);
        tone[j * cols + i] = w.paint.map[at];
        most = Math.max(most, count[j * cols + i]);
      }
    const NOTHING = 255;
    const out: { slot: number; shape: CrossSection; z0: number; z1: number }[] = [];
    const draw = (map: Uint8Array, first: number, last: number) => {
      const [z0, z1] = [first === 0 ? 0 : topOf(first - 1, s), topOf(last, s)];
      for (const [filament, region] of this.regions(map, cols, rows, scale)) {
        if (filament === NOTHING) continue;
        const shape = region.intersect(this.outline);
        if (!shape.isEmpty()) out.push({ slot: this.slot(filament), shape, z0, z1 });
      }
    };
    let from = 0;
    let before: Uint8Array | undefined;
    for (let l = 0; l < most; l++) {
      const map = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const deep = count[i] - 1 - l;
        const stack = w.paint.tones[tone[i]]?.stack ?? [];
        map[i] =
          deep < 0
            ? NOTHING
            : deep < stack.length
              ? stack[stack.length - 1 - deep]
              : s.bodyFilament;
      }
      // Layers that are alike become one block.
      if (before && !map.every((v, i) => v === before?.[i])) {
        draw(before, from, l - 1);
        from = l;
      }
      before = map;
    }
    if (before) draw(before, from, most - 1);
    return out;
  }

  /** A frame around the picture, or undefined. */
  frame(): Manifold | undefined {
    const { s } = this;
    if (s.frame === "none") return undefined;
    const [w, h] = [s.frameWidth, Math.max(s.frameHeight, 0.6)];
    const ring = (out: number, inner: number) =>
      this.outline.offset(w - out, "Round").subtract(this.outline.offset(inner - LAP, "Round"));
    if (s.frame === "flat") return this.block(ring(0, 0), 0, h);
    const whole = w + LAP;
    // How far the sides have come in, as a share of the width, at a share of the height.
    const profile = (t: number): [number, number] => {
      if (s.frame === "bevel") return [Math.max(0, t - 0.35) * 0.35, Math.max(0, t - 0.35) * 0.7];
      if (s.frame === "stepped") return [t > 0.75 ? 0.22 : 0, t > 0.45 ? 0.34 : 0];
      const u = Math.max(0, (t - 0.3) / 0.7);
      const inn = (1 - Math.sqrt(Math.max(0, 1 - u * u))) * 0.44;
      return [inn, inn];
    };
    if (s.frame !== "stepped" && CONVEX.has(s.shape)) {
      // Slopes between the heights; the hull of two outlines is one only where nothing goes inwards.
      const levels = s.frame === "bevel" ? [0, 0.35, 1] : [0, 0.3, 0.5, 0.65, 0.78, 0.88, 0.95, 1];
      const solid = (by: (t: number) => number, t0: number, t1: number) =>
        this.k.Manifold.hull(
          [t0, t1].flatMap((t) =>
            this.outline
              .offset(by(t), "Round")
              .toPolygons()
              .flatMap((loop) => loop.map(([x, y]): [number, number, number] => [x, y, t * h])),
          ),
        );
      const parts = levels
        .slice(1)
        .map((t1, i) =>
          solid((t) => w - profile(t)[0] * whole, levels[i], t1).subtract(
            solid((t) => profile(t)[1] * whole - LAP, levels[i], t1),
          ),
        );
      return this.k.Manifold.union(parts);
    }
    const bends = s.frame === "stepped" ? [0, 0.45, 0.75, 1] : undefined;
    const steps = bends ? 3 : clamp(Math.round(h / Math.max(0.08, s.layer)), 4, 32);
    const blocks = Array.from({ length: steps }, (_, i) => {
      const [t0, t1] = bends ? [bends[i], bends[i + 1]] : [i / steps, (i + 1) / steps];
      const [a, b] = profile((t0 + t1) / 2);
      return this.block(ring(a * whole, b * whole), t0 * h, t1 * h);
    });
    return this.k.Manifold.union(blocks);
  }

  /** The middle of the loop that it hangs from, over the top. */
  private get loopAt(): Vec2 {
    return loopOf(this.s, this.loops, this.high);
  }

  /** What is cut out of the back, and what is put on, so that the object can hang. */
  hanging(): { cut?: Manifold; add?: Manifold } {
    const { s } = this;
    const across = this.wide / 2;
    const top = topAt(this.loops, across, this.high);
    if (s.hang === "loop") {
      const hole = this.flat([circle(...this.loopAt, LOOP.hole)]);
      const ring = this.flat([circle(...this.loopAt, LOOP.wide)]).subtract(hole);
      return {
        add: this.block(ring, 0, Math.max(2, s.base)),
        cut: this.block(hole, -1, this.highest + 50),
      };
    }
    if (s.hang === "keyhole") {
      const y = top - Math.min(22, this.high * 0.25);
      const slot = (r: number) => [
        ...circle(across, y + KEYHOLE.long, r).slice(0, 65),
        ...circle(across, y, r).slice(64),
      ];
      const entry = this.flat([circle(across, y, KEYHOLE.head / 2)]);
      return {
        cut: this.k.Manifold.union([
          this.block(entry, -1, KEYHOLE.lip + KEYHOLE.room),
          this.block(this.flat([slot(KEYHOLE.wide / 2)]), -1, KEYHOLE.lip + 0.1),
          this.block(this.flat([slot(KEYHOLE.head / 2)]), KEYHOLE.lip, KEYHOLE.lip + KEYHOLE.room),
        ]),
      };
    }
    if (s.hang === "magnets") {
      const r = s.magnetWidth / 2 + 0.1;
      const free = this.outline.offset(-(r + 2.5), "Round").toPolygons();
      const middle: Vec2 = [this.wide / 2, this.high / 2];
      const holes = [
        [0, 0],
        [this.wide, 0],
        [this.wide, this.high],
        [0, this.high],
      ].flatMap(([x, y]) => {
        for (let t = 0; t < 1; t += 0.02) {
          const at: Vec2 = [x + (middle[0] - x) * t, y + (middle[1] - y) * t];
          if (inside(free, at[0], at[1])) return [circle(at[0], at[1], r, r, 48)];
        }
        return [];
      });
      if (holes.length === 0) {
        this.notes.push(note("There is no room for magnets."));
        return {};
      }
      return { cut: this.block(this.k.CrossSection.nonZero(holes), -1, magnetHole(s)) };
    }
    return {};
  }

  /** The texts and pictures of one's own; `hole` is cut out of the back to hang it. */
  marks(hole: Manifold | undefined): Cut[] {
    const { s, k, w } = this;
    const front = this.unframed;
    const whole = this.framed;
    const [across, up] = sideOf("stand", this.wide, this.high);
    const back = hole ? whole.subtract(hole.project().offset(0.8, "Round")) : whole;
    const ground = groundOf(s, this.high);
    const steady = steadyIn(s.filaments);
    const byHand = changedByHand(s);
    const room = { front, back, stand: this.flat([box(0, 0, across, up)]) };
    const found = s.marks.map((m, n): Cut[] => {
      if (isEmpty(m) || !takesMarks(s, m.side)) return [];
      const pixels = w.pictures?.get(m.picture);
      const colours = steady.map((f) => f.colour);
      const art = artOf(m, pixels, colours);
      if (!art) {
        this.notes.push(note("There is nothing to print in one of your pictures."));
        return [];
      }
      const lacks = m.kind === "text" ? lettersNote(m.text, m.font) : undefined;
      if (lacks) this.notes.push(note(...lacks));
      const on = sideOf(m.side, this.wide, this.high);
      const move = onObject(m, art, placeOfMark(m, art, ...on), this.wide);
      const coloured = inColours(m);
      const own = flatsOf(k, art, { move, steps: "apart", within: 0.01 }).flatMap(
        ({ flat, colour, depth: share }): Cut[] => {
          const region = flat.intersect(room[m.side]);
          if (region.isEmpty()) return [];
          const filament = coloured ? steady.find((f) => f.colour === colour)?.i : m.filament;
          return [
            {
              side: m.side,
              raised: m.side !== "back" && m.look !== "engraved",
              region,
              depth: depthOf(m, s.marks, ground, coloured ? 1 : share),
              filament: byHand ? AS_OBJECT : (filament ?? AS_OBJECT),
            },
          ];
        },
      );
      if (own.length === 0)
        this.notes.push(
          note("A text or a picture is beside the object, or where it hangs, and is not printed."),
        );
      if (m.side === "front" && m.look === "level" && own.length > 0) {
        const under = own.flatMap((c) => c.region.toPolygons());
        const highest = highestUnder(w.heights, this.scale, under);
        for (const c of own) {
          const layers = Math.ceil((highest + c.depth - s.first) / s.layer - 1e-3);
          c.top = s.first + layers * s.layer;
          this.tops.set(n, Math.max(this.tops.get(n) ?? 0, c.top));
        }
      }
      if (own.every((c) => c.depth > 0)) return own;
      const both = s.marks.some(
        (one) =>
          one.side !== m.side &&
          one.side !== "stand" &&
          !isEmpty(one) &&
          depthOf(one, s.marks, ground) > 0,
      );
      this.notes.push(
        note("The base is too thin for what is cut in: make it {0} or more.", {
          mm: leastBase(both && m.side === "front", m.side, ground),
        }),
      );
      return [];
    });
    const { cuts, covered } = layered(k, found);
    if (covered > 0)
      this.notes.push(note("A text or a picture is covered by another one, and is not printed."));
    return cuts;
  }

  /** The outline without what lies under the frame. */
  get unframed(): CrossSection {
    return this.s.frame === "none" ? this.outline : this.outline.offset(-LAP, "Round");
  }
  /** The outline with its frame. */
  get framed(): CrossSection {
    const { s } = this;
    return s.frame === "none" ? this.outline : this.outline.offset(s.frameWidth, "Round");
  }

  /** Of the ball, from its middle to the back of the picture; a height comes on top. */
  get core(): number {
    return this.wide / (2 * Math.PI) - this.s.base;
  }
  /** Of the ball with its highest place. */
  get radius(): number {
    return this.core + this.highest;
  }

  whole(): Window {
    return { x0: -5, y0: -5, x1: this.wide + 5, y1: this.high + 5 };
  }

  /** The space that tile number `wanted` takes, with the joints to its neighbours. */
  tile(cuts: Cuts, size: Window, top: number, wanted: number, hole?: Manifold): Tile {
    const { s, k } = this;
    const xs = [size.x0 - 5, ...cuts.x, size.x1 + 5];
    const ys = [size.y0 - 5, ...cuts.y, size.y1 + 5];
    const deep = s.base - KEY.cover;
    let joint = jointOf(s);
    if ((joint === "keys" || joint === "click") && deep < LEDGE - 1e-6) {
      const mm = LEDGE + KEY.cover;
      this.notes.push(
        joint === "keys"
          ? note("The base is too thin for keys between the tiles: make it {0} or more.", { mm })
          : note("The base is too thin for tabs between the tiles: make it {0} or more.", { mm }),
      );
      joint = "none";
    }
    const smallest = Math.min(
      ...[
        [size.x0, ...cuts.x, size.x1],
        [size.y0, ...cuts.y, size.y1],
      ].flatMap((at) => at.slice(1).map((v, i) => (at.length > 2 ? v - at[i] : Infinity))),
    );
    const knob = knobOf(smallest);
    const form = joint === "click" ? TAB : joint === "puzzle" ? { ...knob, every: Infinity } : KEY;
    // Joints from two sides would meet in the corner of a small tile.
    const least =
      joint === "puzzle"
        ? KNOB.least / KNOB.head
        : cuts.x.length > 0 && cuts.y.length > 0
          ? form.long * 2 + form.head + 5
          : form.long + 5;
    if (joint !== "none" && smallest < least) {
      joint = "none";
      this.notes.push(
        note("The tiles are too small for these joints, which need {0}.", { mm: Math.ceil(least) }),
      );
    }
    if (joint === "pins" && s.base < PIN.base) {
      joint = "none";
      this.notes.push(
        note("The base is too thin for pins between the tiles: make it {0} or more.", {
          mm: PIN.base,
        }),
      );
    }
    const solid = this.outline.offset(-3, "Round").toPolygons();
    /** The places for joints on a cut, away from its ends and from the outline. */
    const places = (at: number, from: number, to: number, upright: boolean, every: number) => {
      const [a, b] = [Math.max(from, 0), Math.min(to, upright ? this.high : this.wide)];
      const n = Math.max(1, Math.round((b - a) / every));
      const reach = form.long + 2;
      return Array.from({ length: n }, (_, i) => a + ((i + 0.5) / n) * (b - a)).filter((v) =>
        [-reach, 0, reach].every((d) =>
          [-form.head / 2, form.head / 2].every((e) =>
            upright ? inside(solid, at + d, v + e) : inside(solid, v + e, at + d),
          ),
        ),
      );
    };
    const dovetail: Vec2[] = [
      [-0.5, -KEY.neck / 2],
      [KEY.long, -KEY.head / 2],
      [KEY.long, KEY.head / 2],
      [-0.5, KEY.neck / 2],
    ];
    const shape = joint === "puzzle" ? knobShape(knob) : dovetail;
    const { tab, pocket } = joint === "click" ? tabShape() : { tab: shape, pocket: shape };
    const there = (shape: Vec2[], at: number, v: number, upright: boolean): Vec2[] => {
      return upright
        ? shape.map(([x, y]) => [at + x, v + y])
        : shape.map(([x, y]) => [v - y, at + x]);
    };
    const cols = xs.length - 1;
    const rows = ys.length - 1;
    const [col, row] = [wanted % cols, Math.floor(wanted / cols)];
    const [x0, x1, y0, y1] = [xs[col], xs[col + 1], ys[row], ys[row + 1]];
    const own = this.flat([box(x0, y0, x1, y1)]);
    let space: Manifold;
    const right = col < cols - 1;
    const up = row < rows - 1;
    if (joint === "keys" || joint === "click" || joint === "puzzle") {
      const { every } = form;
      const out = [
        ...(right ? places(x1, y0, y1, true, every).map((v) => there(tab, x1, v, true)) : []),
        ...(up ? places(y1, x0, x1, false, every).map((v) => there(tab, y1, v, false)) : []),
      ];
      const into = [
        ...(col > 0 ? places(x0, y0, y1, true, every).map((v) => there(pocket, x0, v, true)) : []),
        ...(row > 0
          ? places(y0, x0, x1, false, every).map((v) => there(pocket, y0, v, false))
          : []),
      ];
      // With more play than this, the barbs would no longer catch.
      const play = { click: Math.min(s.play, TAB.play), keys: s.play, puzzle: 0 }[joint];
      const pockets =
        into.length > 0 ? k.CrossSection.nonZero(into).offset(play, "Miter") : undefined;
      const upper = pockets ? own.subtract(pockets) : own;
      const lower = out.length > 0 ? upper.add(k.CrossSection.nonZero(out)) : upper;
      // Those of a puzzle are seen: they go all the way up. It has its clearance all around each piece.
      if (joint === "puzzle") space = this.block(lower.offset(-s.play / 2, "Round"), -1, top + 1);
      else
        space = k.Manifold.union([
          this.block(lower, -1, deep),
          this.block(upper, deep, deep + 0.2),
          this.block(own, deep + 0.2, top + 1),
        ]);
    } else {
      space = this.block(own, -1, top + 1);
      if (joint === "pins") {
        const pins: Manifold[] = [];
        const pin = (x: number, y: number, upright: boolean) => {
          const long = PIN.deep * 2;
          const c = k.Manifold.cylinder(long, PIN.width / 2 + 0.05).translate(0, 0, -long / 2);
          pins.push(
            (upright ? c.rotate(0, 90, 0) : c.rotate(90, 0, 0)).translate(x, y, s.base / 2),
          );
        };
        for (const [there, at] of [
          [right, x1],
          [col > 0, x0],
        ] as const)
          if (there) for (const v of places(at, y0, y1, true, PIN.every)) pin(at, v, true);
        for (const [there, at] of [
          [up, y1],
          [row > 0, y0],
        ] as const)
          if (there) for (const v of places(at, x0, x1, false, PIN.every)) pin(v, at, false);
        if (pins.length > 0) space = space.subtract(k.Manifold.union(pins));
      }
    }
    const middle: Vec2 = [
      (Math.max(x0, size.x0) + Math.min(x1, size.x1)) / 2,
      (Math.max(y0, size.y0) + Math.min(y1, size.y1)) / 2,
    ];
    // Rows are counted from the top, as one reads.
    const name = cols * rows > 1 ? `${rows - row}-${col + 1}` : "";
    // What is thin or lit from behind stays without.
    let numbered = name !== "" && s.base >= 1.2 && s.style !== "lithophane";
    /** In the middle, or wherever there is room where the back is written on. */
    const spot = numbered ? this.spot(space, { x0, y0, x1, y1 }, middle, hole) : undefined;
    numbered &&= spot !== undefined;
    if (spot) {
      const marks = [
        ...figures(name, 7, 1).map((l) => l.map(([x, y]): Vec2 => [x, y - 6])),
        ...figures("^", 7, 1).map((l) => l.map(([x, y]): Vec2 => [x, y + 6])),
      ].map((l) => l.map(([x, y]): Vec2 => [spot[0] - x, spot[1] + y]));
      const flat = k.CrossSection.nonZero(marks.map((l) => (turnsLeft(l) ? l : l.reverse())));
      space = space.subtract(this.block(flat, -2, 0.4));
    }
    const R = Math.max(TAB.long, joint === "puzzle" ? knob.long : 0) + 2;
    const window = { x0: x0 - R, y0: y0 - R, x1: x1 + R, y1: y1 + R };
    return { name, space, window, joint, numbered };
  }

  /** What the pieces of a puzzle lie in: a floor with a rim around the outline. */
  tray(size: Window): Manifold {
    const { framed } = this;
    // The loop needs its place in it, too.
    const round =
      this.s.hang === "loop" ? framed.add(this.flat([circle(...this.loopAt, LOOP.wide)])) : framed;
    const free = round.offset(TRAY.room, "Round");
    const out = free.offset(TRAY.rim, "Round");
    const high = TRAY.floor + Math.max(this.s.base, TRAY.up) + TRAY.up;
    return this.block(out, 0, high)
      .subtract(this.block(free, TRAY.floor, high + 1))
      .translate(-size.x0, -size.y0, 0);
  }

  /** Where the number of a tile goes; away from what is on the back, if there is anything. */
  private spot(
    space: Manifold,
    { x0, y0, x1, y1 }: Window,
    middle: Vec2,
    hole: Manifold | undefined,
  ): Vec2 | undefined {
    const field = ([x, y]: Vec2) => this.flat([box(x - 11, y - 11, x + 11, y + 11)]);
    const free = (at: Vec2) => this.written.every((w) => w.intersect(field(at)).isEmpty());
    if (free(middle)) return middle;
    const bed = space.slice(0.2).intersect(this.framed);
    const room = hole ? bed.subtract(hole.project()) : bed;
    // The corners first, then the rest.
    const steps = [0, 1, 0.5, 0.25, 0.75];
    return steps
      .flatMap((v, i) => steps.map((u, j): [number, Vec2] => [Math.max(i, j), [u, v]]))
      .sort(([a], [b]) => a - b)
      .map(([, [u, v]]): Vec2 => [x0 + 14 + u * (x1 - x0 - 28), y0 + 14 + v * (y1 - y0 - 28)])
      .find((at) => free(at) && field(at).subtract(room).isEmpty());
  }

  /**
   * A foot with a slot that the object leans in, in the filament of slot `own`, and how it is seen
   * with the object in it. Only one that is written on has a slope in front, `slope` says where.
   */
  stand(
    low: number,
    marks: readonly (Cut & { slot?: number | undefined })[],
    own: number,
  ): { bodies: Bodies; pose: Matrix; slope?: Matrix } {
    const { s, w } = this;
    const { width, height, at } = w.heights;
    // As thick as the object is where it stands in the slot, which takes in its frame, too.
    const DEEP = 11.5;
    const across = standWide(this.wide);
    let relief = 0;
    const [x0, x1] = [-1, 1].map((side) => ((this.wide + side * across) / 2 / this.wide) * width);
    for (let y = Math.max(0, Math.floor(height - (DEEP + low) / this.scale)); y < height; y++)
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, x1); x++)
        relief = Math.max(relief, at[y * width + x]);
    let thick = Math.max(relief, s.frame === "none" ? 0 : s.frameHeight);
    // A raised text stands on the relief, not on the frame.
    const foot = this.flat([
      box((this.wide - across) / 2, low - 1, (this.wide + across) / 2, low + DEEP),
    ]);
    for (const c of marks)
      if (c.side === "front" && c.raised && !c.region.intersect(foot).isEmpty())
        thick = Math.max(thick, c.top ?? relief + c.depth);
    const slot = thick + 0.5;
    const lean = radians(14);
    // At its edge the object can be as thin as its base. Then it leans back further than the slot
    // does, the less the higher it is held from behind, and its middle still has to be over the foot.
    const tall = this.high - 2 * low;
    const held = Math.max(12, tall * STAND.held);
    const most = lean + Math.atan((slot - Math.min(slot, s.base)) / held);
    const long = Math.max(slot + 40, 10 + slot + (tall / 2) * Math.sin(most) + tall * STAND.spare);
    const written = marks.filter((c) => c.side === "stand");
    const before: Vec2[] =
      written.length === 0
        ? [
            [6, STAND.high],
            [0, 9],
            [0, 0],
          ]
        : [[...SLOPE.high], [...SLOPE.low], [SLOPE.low[0], 0]];
    const profile = this.flat([
      [[long, 0], [long, STAND.edge], [slot + 22, STAND.high], ...before],
    ]);
    const [c, n] = [Math.cos(lean), Math.sin(lean)];
    const turned = ([x, y]: Vec2): Vec2 => [10 + x * c + y * n, 5 + y * c - x * n * 0.5];
    const slotOf = (high: number) =>
      this.flat([
        (
          [
            [0, 0],
            [slot, 0],
            [slot, high],
            [0, high],
          ] as Vec2[]
        ).map(turned),
      ]);
    const [backX, backY] = turned([slot, held]);
    // Two ribs hold it from behind: a whole wall would take a lot of filament.
    const rib = this.flat([
      [
        [long, 0],
        [long, STAND.edge],
        [backX + STAND.rib / 2, backY],
        [backX - 2, backY],
        [backX - 2, 0],
      ],
    ]);
    const ribs =
      backY > STAND.high
        ? [0, across - STAND.rib].map((z) =>
            rib
              .subtract(slotOf(held + 5))
              .extrude(STAND.rib)
              .translate(0, 0, z),
          )
        : [];
    // The object lies on its back in the view, so the foot is turned instead of the object.
    const left = (this.wide - across) / 2;
    const [y, z] = [low - 10 * n - 5 * c, slot + 10 * c - 5 * n];
    /** Where a place of the profile is in the whole. */
    const seen = (px: number, py: number) => [y + px * n + py * c, z - px * c + py * n];
    let bodies: Bodies = new Map([
      [own, this.k.Manifold.union([profile.subtract(slotOf(40)).extrude(across), ...ribs])],
    ]);
    // From the slope's own plane to the foot: along it, up it, and out of it.
    const [a, b] = [0, 1].map((i) => (SLOPE.high[i] - SLOPE.low[i]) / SLOPE_HIGH);
    const onSlope = [0, 0, 1, 0, a, b, 0, 0, -b, a, 0, 0, ...SLOPE.low, 0, 1] as const;
    for (const { raised, region, depth, slot: filled } of written) {
      const [from, to] = raised ? [-0.05, depth] : [-depth, 1];
      const block = this.block(region, from, to).transform([...onSlope]);
      const next: Bodies = new Map();
      const add = (at: number, more: Manifold) => {
        putInto(next, at, more);
      };
      for (const [at, body] of bodies) {
        // What is raised takes nothing away from the others but where it holds on to them.
        if (!raised || filled !== undefined) add(at, body.subtract(block));
        else add(at, body);
        if (!raised && filled !== undefined) add(filled, body.intersect(block));
      }
      if (raised) add(filled ?? own, block);
      bodies = next;
    }
    bodies = unmarked(bodies);
    const first = Math.min(...[...bodies.values()].map((body) => body.boundingBox().min[0]));
    const pose = [
      ...[0, n, -c, 0, -1, 0, 0, 0, 0, c, n, 0],
      ...[left + across, ...seen(first, 0), 1],
    ];
    if (written.length === 0) return { bodies, pose };
    const slope = [
      ...[1, 0, 0, 0, 0, a * n + b * c, b * n - a * c, 0],
      ...[0, a * c - b * n, b * c + a * n, 0, left, ...seen(...SLOPE.low), 1],
    ];
    return { bodies, pose, slope };
  }
}

/**
 * How a stand holds what is `tall`: so much of it is held from behind, and so much of it the foot
 * reaches further than the middle, as shares; and in mm how wide a rib behind it is, and how high
 * the foot is at the slot and at its far edge.
 */
const STAND = { held: 0.25, spare: 0.06, rib: 12, high: SLOPE.high[1], edge: 5 };

const turnsLeft = (loop: readonly Vec2[]) => signedArea(loop) > 0;

/** Rolls a flat object up around an axis behind it, `degrees` of a full turn. */
function bent(m: Manifold, wide: number, degrees: number): Manifold {
  const angle = radians(degrees);
  const r = wide / angle;
  return m.refineToLength(Math.max(1.2, r / 24)).warpBatch((v, count) => {
    for (let i = 0; i < count; i++) {
      const a = (v[i * 3] - wide / 2) / r;
      const z = r + v[i * 3 + 2];
      v[i * 3] = z * Math.sin(a);
      v[i * 3 + 2] = z * Math.cos(a);
    }
  });
}

/** Whether the frame has a filament of its own; one that is changed by hand is changed for everything. */
const ownFrame = (s: Design): boolean => s.frameFilament >= 0 && !changedByHand(s);
/** The slot of the stand: a filament of its own, or that of the base. */
const standSlot = ({ m, base }: Pick<Plan, "m" | "base">): number =>
  m.s.standFilament >= 0 && !changedByHand(m.s) ? m.slot(m.s.standFilament) : base;

/** Added to the slot of a mark's own filament, so that nothing else takes it for its own. */
const MARKED = 1 << 16;
/** With the marks' own filaments among the others. */
function unmarked(bodies: Bodies): Bodies {
  const out: Bodies = new Map();
  for (const [at, body] of bodies) putInto(out, at % MARKED, body);
  return out;
}

/** What all tiles of a design have in common. */
function planned(k: ManifoldToplevel, work: Work, notes: Note[]) {
  const m = new Maker(k, work, notes);
  const { s } = m;
  const draw = m.picture();
  const base = m.body();
  const frame = m.frame();
  const framed = ownFrame(s) ? m.slot(s.frameFilament) : base;
  const { cut, add }: { cut?: Manifold; add?: Manifold } = s.bend > 0 ? {} : m.hanging();

  const size: Window = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  let top = m.highest;
  const include = (min: readonly number[], max: readonly number[]) => {
    size.x0 = Math.min(size.x0, min[0]);
    size.y0 = Math.min(size.y0, min[1]);
    size.x1 = Math.max(size.x1, max[0]);
    size.y1 = Math.max(size.y1, max[1]);
  };
  const bounds = m.outline.bounds();
  include(bounds.min, bounds.max);
  for (const more of [frame, add]) {
    if (!more) continue;
    const { min, max } = more.boundingBox();
    include(min, max);
    top = Math.max(top, max[2]);
  }

  const marks = m.marks(cut).map((c) => ({
    ...c,
    slot: c.filament >= 0 ? MARKED + m.slot(c.filament) : undefined,
  }));
  for (const c of marks)
    if (c.raised && c.side === "front") top = Math.max(top, c.top ?? m.highest + c.depth);
  m.written = marks.filter((c) => c.side === "back").map((c) => c.region);
  return { m, draw, base, frame, framed, cut, add, marks, size, top };
}
type Plan = ReturnType<typeof planned>;

const each = (from: Bodies, f: (body: Manifold) => Manifold): Bodies => {
  const out: Bodies = new Map();
  for (const [slot, body] of from) {
    const part = f(body);
    if (!part.isEmpty() && part.volume() > 0.05) out.set(slot, part);
  }
  return out;
};
const joined = (from: Bodies, slot: number, more: Manifold): Bodies => {
  if (more.isEmpty()) return from;
  return putInto(
    each(from, (body) => body.subtract(more)),
    slot,
    more,
  );
};

/** The layers that are printed by themselves, and the pockets they leave. */
function inlaysOf({ m, top }: Plan) {
  const { s, w } = m;
  if (!hasPockets(s)) return [];
  // The frame stays whole, also where it lies over the edge of the picture.
  const within = m.unframed;
  return s.layers.flatMap((layer, i) => {
    if (!isApart(layer, i)) return [];
    const mask = w.labels.map((l) => (l === i ? 1 : 0));
    if (!mask.includes(1)) return [];
    const drawn = m.flat(outlinesOf(mask, w.heights.width, w.heights.height, m.scale, 1.2));
    const region = s.frame === "none" ? drawn : drawn.intersect(within);
    if (region.isEmpty()) return [];
    const floor = pocketFloor(s);
    const smaller = region.offset(-s.play, "Round").intersect(within);
    return [
      {
        name: layer.name,
        own: layer.filament >= 0 && s.style === "one" ? m.slot(layer.filament) : undefined,
        space: m.block(smaller, floor, top + 1),
        pocket: m.block(region, floor, top + 1),
      },
    ];
  });
}

/** The bodies of one tile: first those of the relief, then those of each layer printed by itself. */
function drawn(
  plan: Plan,
  { name, space, window }: { name: string; space?: Manifold; window: Window },
): { name: string; layer?: true; bodies: Bodies }[] {
  const { m, draw, base, frame, framed, cut, add, marks } = plan;
  let rest = draw(window);
  if (frame) rest = joined(rest, framed, space ? frame.intersect(space) : frame);
  if (add) rest = joined(rest, base, add);
  const into = { slot: base, thick: m.s.base, first: m.s.first };
  const written = (side: Cut["side"]) => {
    for (const c of marks)
      if (c.side === side && rest.size > 0) rest = withCut(m.k, rest, c, c.slot, into);
  };
  // What is on the front moves the surface, so it comes before what is cut into the back.
  written("front");
  if (cut) rest = each(rest, (b) => b.subtract(cut));
  written("back");
  if (space) rest = each(rest, (b) => b.intersect(space));
  const inlaid: { name: string; layer: true; bodies: Bodies }[] = [];
  for (const { name: layer, own, space: inner, pocket } of inlaysOf(plan)) {
    let bodies = each(rest, (b) => b.intersect(inner));
    rest = each(rest, (b) => b.subtract(pocket));
    if (own !== undefined) {
      const plain = [...bodies].filter(([at]) => at < MARKED);
      bodies = new Map([...bodies].filter(([at]) => at >= MARKED));
      const all = plain.map(([, b]) => b);
      if (all.length > 0) bodies.set(own, m.k.Manifold.union(all));
    }
    if (bodies.size > 0)
      inlaid.push({ name: `${layer} ${name}`.trim(), layer: true, bodies: unmarked(bodies) });
  }
  return [
    ...(rest.size > 0 ? [{ name: `${PARTS.relief} ${name}`.trim(), bodies: unmarked(rest) }] : []),
    ...inlaid,
  ];
}

/** How a half of the ball is printed, and where it is in the whole. */
interface Half {
  name: string;
  bodies: [number, Manifold][];
  pose: number[];
}
/** The holes for bits of filament, and where holes are: so uneven that only one way fits. */
const PEG = { width: 2.1, deep: 8, at: [0, 100, 220] };

/** The holes in each half of a ball, and the printed pins for them, which grow with the ball. */
function pegsOf({ s, core }: Maker): { width: number; deep: number; pin?: number } | undefined {
  const halves = halvesOf(s);
  if (halves === "none") return undefined;
  const most = core * 0.4;
  if (halves === "filament") return { width: PEG.width, deep: Math.min(PEG.deep, most) };
  const pin = clamp(core * 0.1, 3, 12);
  return { width: pin + 2 * s.play, deep: Math.min(2 * pin, most), pin };
}

/** A printed pin. It lies on one of its eight sides, so that it does not break along its layers. */
function pinOf(m: Maker): Manifold | undefined {
  const { pin, deep } = pegsOf(m) ?? {};
  if (pin === undefined || deep === undefined) return undefined;
  // Half a mm less at each end, so that it never keeps the halves apart, and tapered to find its way.
  const long = 2 * deep - 1;
  const taper = pin * 0.15;
  const bar = (r: number, l: number) =>
    m.k.Manifold.cylinder(l, r, undefined, 8)
      .rotate(0, 0, 22.5)
      .translate(0, 0, -l / 2);
  return m.k.Manifold.hull([bar(pin / 2, long - 2 * taper), bar(pin / 2 - taper, long)]).rotate(
    ...([0, 90, 0] as const),
  );
}

/**
 * Lays half of the picture around a ball: its width is the equator, its upper edge the north
 * pole. A half stands on its flat side and needs no supports.
 */
function half({ m, draw, base, top }: Plan, up: 1 | -1): Half {
  const { k, s, w } = m;
  const { core, radius, wide, high } = m;
  const lamp = s.style === "lithophane";
  // The very pole would be a point where all triangles meet: a thin peg goes there.
  const POLE = 0.4;
  const edge = (POLE / (core + s.base) / Math.PI) * high;
  // In patches: a triangle across all of it would be cut into very many. They reach a little
  // into each other, so that they grow together.
  const SECTORS = clamp(2 * Math.ceil(wide / 60), 4, 24);
  const BANDS = Math.max(1, Math.round(SECTORS / 6));
  const OVER = 0.01;
  const fine = Math.sqrt(8 * radius * EXACT);
  const around = (part: Manifold, { x0, y0, x1, y1 }: Window, openAt: number) => {
    const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const [gx, gy] = [1 + (2 * OVER) / (x1 - x0), 1 + (2 * OVER) / (y1 - y0)];
    const flat = part.refineToLength(fine);
    const bent = flat.warpBatch((v, count) => {
      for (let i = 0; i < count; i++) {
        const x = mx + (v[i * 3] - mx) * gx;
        // The cut between the halves, and the edge at the pole, stay where they are.
        const from = v[i * 3 + 1];
        const y = Math.abs(from - openAt) < 1e-4 ? from : my + (from - my) * gy;
        const lon = (x / wide - 0.5) * 2 * Math.PI;
        const lat = (y / high - 0.5) * Math.PI;
        const r = core + v[i * 3 + 2];
        const out = r * Math.cos(lat);
        v[i * 3] = out * Math.sin(lon);
        v[i * 3 + 1] = -out * Math.cos(lon);
        v[i * 3 + 2] = r * Math.sin(lat);
      }
    });
    flat.delete();
    const out = bent.simplify(EXACT / 2);
    bent.delete();
    return out;
  };
  const [name, y0, y1] =
    up > 0
      ? ([PARTS.upper, high / 2, high - edge] as const)
      : ([PARTS.lower, edge, high / 2] as const);
  const patches = new Map<number, Manifold[]>();
  for (let i = 0; i < SECTORS * BANDS; i++) {
    const [a, b] = [i % SECTORS, Math.floor(i / SECTORS)];
    const own: Window = {
      ...{ x0: (a / SECTORS) * wide, x1: ((a + 1) / SECTORS) * wide },
      ...{ y0: y0 + (b / BANDS) * (y1 - y0), y1: y0 + ((b + 1) / BANDS) * (y1 - y0) },
    };
    const window = { x0: own.x0 - 1, y0: own.y0 - 1, x1: own.x1 + 1, y1: own.y1 + 1 };
    const block = m.block(m.flat([box(own.x0, own.y0, own.x1, own.y1)]), -1, top + 1);
    for (const [slot, part] of draw(window)) {
      const cut = part.intersect(block);
      if (!cut.isEmpty())
        patches.set(slot, [...(patches.get(slot) ?? []), around(cut, own, high / 2)]);
      cut.delete();
      part.delete();
    }
    block.delete();
  }
  let bodies: Bodies = new Map(
    [...patches].map(([slot, all]) => {
      const one = k.Manifold.union(all);
      one.numTri();
      for (const part of all) part.delete();
      return [slot, one];
    }),
  );
  const row = up > 0 ? 0 : w.heights.height - 1;
  const at = row * w.heights.width + (w.heights.width >> 1);
  const peg = k.Manifold.cylinder(w.heights.at[at] + 0.3, POLE * 1.5, POLE * 1.5, 24);
  const placed = (up > 0 ? peg : peg.rotate(180, 0, 0)).translate(0, 0, up * (core - 0.3));
  const tone = w.paint.tones.at(w.paint.map.at(at) ?? -1);
  const coloured = (s.style === "areas" || s.style === "nozzle") && tone;
  const slot = !coloured
    ? base
    : tone.shares
      ? m.slots.findIndex((x) => x.shares === tone.shares)
      : m.slot(tone.filament);
  bodies = joined(bodies, Math.max(0, slot), placed);
  if (lamp) {
    // For the light, where the ball stands.
    if (up < 0) {
      const hole = k.Manifold.cylinder(radius, Math.min(20, radius * 0.4), undefined, 96);
      bodies = each(bodies, (b) => b.subtract(hole.rotate(180, 0, 0)));
    }
  } else {
    const inner = k.Manifold.sphere(core + Math.min(0.5, s.first), 180).trimByPlane([0, 0, up], 0);
    bodies = joined(bodies, base, inner);
    const pegs = pegsOf(m);
    if (pegs) {
      const { width, deep } = pegs;
      const r = width / 2;
      // Wider at the cut: a first layer that is pressed flat would make the hole too narrow.
      const rim = k.Manifold.cylinder(0.5, r + 0.5, r, 48);
      const hole = k.Manifold.union([
        k.Manifold.cylinder(2 * deep, r, undefined, 48).translate(0, 0, -deep),
        rim,
        rim.rotate(180, 0, 0),
      ]);
      const holes = PEG.at.map((degrees) => {
        const a = radians(degrees);
        return hole.translate(0.6 * core * Math.sin(a), 0.6 * core * Math.cos(a), 0);
      });
      bodies = each(bodies, (b) => b.subtract(k.Manifold.union(holes)));
    }
  }
  // It lies on its cut; in the view the ball stands, with the north up and the middle in front.
  const lying = up > 0 ? bodies : each(bodies, (b) => b.rotate(180, 0, 0));
  const low = [Infinity, Infinity, Infinity];
  for (const b of lying.values())
    b.boundingBox().min.forEach((v, a) => (low[a] = Math.min(low[a], v)));
  const pose = [
    ...[1, 0, 0, 0, 0, up, 0, 0, 0, 0, up, 0],
    ...[low[0], up * low[1], radius + up * low[2], 1],
  ];
  return { name, bodies: [...lying], pose };
}

/** What a ball stands in; it touches it in a ring. */
function bowl({ k, radius }: Maker): { foot: Manifold; pose: Matrix } {
  const out = 0.7 * radius + 1;
  const foot = k.Manifold.cylinder(2 + 0.286 * radius, out, undefined, 128).subtract(
    k.Manifold.sphere(radius, 180).translate(0, 0, 2 + radius),
  );
  const pose = shift(-out, -out, -2);
  return { foot, pose };
}

/** The names of the parts, which a number may follow; a layer that is a piece has its own name. */
export const PARTS = {
  ...{ relief: "Relief", upper: "Upper half", lower: "Lower half", card: "Test card" },
  ...{ stand: "Stand", pin: "Pin", tray: "Tray" },
} as const;
/** Whether it is a half of a ball; somebody's own layer may be called alike. */
export const isHalf = ({ name, layer }: Pick<Piece, "name" | "layer">): boolean =>
  !layer && (name === PARTS.upper || name === PARTS.lower);
/** Those that are only for the others: to hold them, or to lie in. */
export const EXTRAS: readonly string[] = [PARTS.stand, PARTS.pin, PARTS.tray];

/** Which tiles to build: every `of`-th, beginning with number `nth`. */
export interface Share {
  nth: number;
  of: number;
}

export async function build(
  wasm: Uint8Array,
  work: Work,
  { nth, of }: Share = { nth: 0, of: 1 },
): Promise<Built> {
  let k = await loadKernel(wasm);
  const { notes } = settled(work.design);
  let plan = planned(k, work, notes);
  const { size, top } = plan;
  const { s } = plan.m;
  const cuts = cutsOf(work);
  const count = s.ball ? 0 : (cuts.x.length + 1) * (cuts.y.length + 1);
  const slots: Slot[] = [];
  const pieces: Piece[] = [];
  let tiles: Built["tiles"];
  const stops = changedByHand(s)
    ? work.paint.bands.slice(1).map((b) => topOf(b.from - 1, s))
    : undefined;
  for (let n = nth; n < count; n += of) {
    // The kernel never gives memory back, so each tile gets a new one.
    if (n > nth) {
      k = await loadKernel(wasm);
      plan = planned(k, work, notes);
    }
    const { m } = plan;
    const cut = count > 1 ? m.tile(cuts, size, top, n, plan.cut) : undefined;
    if (cut) tiles = { joint: cut.joint, numbered: cut.numbered && tiles?.numbered !== false };
    const tile = cut ?? { name: "", window: m.whole() };
    for (const { name, layer, bodies } of drawn(plan, tile)) {
      let list = [...bodies];
      if (s.bend > 0) list = list.map(([slot, b]) => [slot, bent(b, m.wide, s.bend)]);
      const stands = standing(s);
      if (stands) list = list.map(([slot, b]) => [slot, b.rotate(90, 0, 0)]);
      const own = piece(
        name,
        list,
        m.slots,
        slots,
        s.bend > 0 ? "stands" : stands ? "upright" : "lies",
        stops,
      );
      pieces.push({ tile: n, ...own, ...(layer && { layer }) });
    }
    // Only a puzzle has one.
    if (n === count - 1 && s.tray && s.joint === "puzzle" && tiles) {
      if (tiles.joint === "puzzle") {
        const lies = [[plan.base, m.tray(size)]] as const;
        pieces.push({ tile: n, ...piece(PARTS.tray, lies, m.slots, slots, undefined, stops) });
      } else m.notes.push(note("Without the puzzle pieces there is no tray."));
    }
    if (n === count - 1 && hasStand(s)) {
      const { bodies, pose, slope } = m.stand(size.y0, plan.marks, standSlot(plan));
      const upright = [...bodies].map(([at, b]) => [at, b.rotate(90, 0, 0)] as const);
      const stand = piece(PARTS.stand, upright, m.slots, slots, undefined, stops);
      pieces.push({ tile: n, ...stand, pose, ...(slope && { slope }) });
    }
  }
  for (let n = nth; s.ball && n < 2; n += of) {
    if (n > nth) {
      k = await loadKernel(wasm);
      plan = planned(k, work, notes);
    }
    const { m, base } = plan;
    const { name, bodies, pose } = half(plan, n === 0 ? 1 : -1);
    pieces.push({ tile: n, ...piece(name, bodies, m.slots, slots, undefined), pose });
    if (n === 0) continue;
    const pin = pinOf(m);
    if (pin) {
      const one = piece(PARTS.pin, [[base, pin]], m.slots, slots, undefined);
      pieces.push({ tile: n, ...one, count: PEG.at.length });
    }
    if (!hasStand(s)) continue;
    const foot = bowl(m);
    const stand = piece(PARTS.stand, [[standSlot(plan), foot.foot]], m.slots, slots, undefined);
    pieces.push({ tile: n, ...stand, pose: foot.pose });
  }
  for (const p of pieces) {
    if (!fits(s, p.size[0], p.size[1]))
      notes.push(
        note(
          "“{0}” is {1} × {2}, more than the bed holds.",
          p.name,
          { mm: Math.round(p.size[0]) },
          { mm: Math.round(p.size[1]) },
        ),
      );
  }
  return {
    pieces,
    slots,
    notes: once(notes),
    size: s.ball
      ? [2 * plan.m.radius, 2 * plan.m.radius, 2 * plan.m.radius]
      : [size.x1 - size.x0, size.y1 - size.y0, top],
    cuts,
    tops: plan.m.tops,
    ...(tiles && { tiles }),
  };
}

const once = (notes: readonly Note[]) =>
  notes.filter((n, i) => notes.findIndex((o) => o.text === n.text) === i);

/** A print whose tiles were built apart, as if it had been built in one go. */
export function gathered(shares: readonly Built[]): Built {
  const slots: Slot[] = [];
  const pieces = shares
    .flatMap((share) => share.pieces.map((p) => ({ p, share })))
    .sort((a, b) => a.p.tile - b.p.tile)
    .map(({ p, share }) => ({
      ...p,
      parts: p.parts.map((part) => ({ ...part, slot: slotIn(slots, share.slots[part.slot]) })),
    }));
  const notes = once(shares.flatMap((share) => share.notes));
  const { size, cuts, tops } = shares[0];
  const numbered = shares.every((share) => share.tiles?.numbered !== false);
  const tiles = shares[0].tiles && { ...shares[0].tiles, numbered };
  return { pieces, slots, notes, size, cuts, ...(tops && { tops }), ...(tiles && { tiles }) };
}

/** The place of a filament among those of the print, at the end if it is new. */
function slotIn(slots: Slot[], own: Slot): number {
  const at = slots.findIndex((x) => x.name === own.name && x.filament === own.filament);
  return at < 0 ? slots.push(own) - 1 : at;
}

/** How a piece is printed of an object that lies on its back, or stands when it is bent. */
type How = "lies" | "upright" | "stands";
/** Where it belongs: what was turned to print it lies down again. */
function placeOf([x, y, z]: readonly number[], how: How | undefined): Pick<Piece, "at" | "pose"> {
  if (how === undefined) return {};
  if (how === "upright")
    return { at: [x, z, 0], pose: [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, x, z, -y, 1] };
  return { at: [x, y, how === "stands" ? 0 : z] };
}

function piece(
  name: string,
  bodies: readonly (readonly [number, Manifold])[],
  own: readonly Slot[],
  /** Those of the whole print, which grow as they are met. */
  slots: Slot[],
  /** Undefined for an extra. */
  how: How | undefined,
  /** The heights at which somebody changes the filament. */
  stops?: readonly number[],
): Omit<Piece, "tile"> {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const [, b] of bodies) {
    const { min, max } = b.boundingBox();
    for (let a = 0; a < 3; a++) {
      low[a] = Math.min(low[a], min[a]);
      high[a] = Math.max(high[a], max[a]);
    }
  }
  const parts = [...bodies]
    .sort((a, b) => a[0] - b[0])
    .map(([n, body]): PartMesh => {
      const slot = slotIn(slots, own[n]);
      const mesh = trianglesOf(body.translate(-low[0], -low[1], -low[2]));
      return {
        name: bodies.length > 1 ? `${name}, ${slots[slot]?.name ?? ""}` : name,
        slot,
        // A thousandth of a mm is finer than any printer and keeps files small.
        positions: mesh.positions.map((v) => Math.round(v * 1000) / 1000),
        triangles: mesh.triangles.slice(),
        volume: body.volume(),
        surface: body.surfaceArea(),
      };
    });
  const volumes = stops && [0, ...stops].map(() => 0);
  if (stops && volumes)
    for (const [, body] of bodies) {
      let above = body.translate(0, 0, -low[2]);
      let rest = above.volume();
      for (const [i, z] of stops.entries()) {
        above = above.trimByPlane([0, 0, 1], z);
        const more = above.volume();
        volumes[i] += rest - more;
        rest = more;
      }
      volumes[stops.length] += rest;
    }
  return {
    name,
    parts,
    ...(volumes && { bands: volumes }),
    size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]],
    count: 1,
    ...placeOf(low, how),
  };
}

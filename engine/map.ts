// A piece of the world: from map tiles and measured heights to a picture, its depth and layers.
import { MAP_SHOW, ROUTE_POINTS, type MapOrigin, type MapShow } from "./design.ts";
import { extentOf, finder, placer, stretchAt, type Projection } from "./projection.ts";
import { blur, grid, sampleAt, type Grid, type Pixels } from "./raster.ts";

/** A place on the square world of web maps, 0 to 1 from the west and from the north. */
export interface Spot {
  x: number;
  y: number;
}
/** What is looked at: `wide` is a share of the world's width. */
export interface MapView extends Spot {
  wide: number;
  /** Its height as a share of its width. */
  tall: number;
  /** How the round world is laid flat, "web" if not said. */
  projection?: Projection;
}

const AROUND = 40_075_016.7;
export const spotOf = (lon: number, lat: number): Spot => ({
  x: (lon + 180) / 360,
  y: 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI),
});
export const latitudeOf = (y: number): number => Math.atan(Math.sinh((0.5 - y) * 2 * Math.PI));
/** As measured in its middle. */
export const metresAcross = (v: MapView): number =>
  (v.wide * AROUND) / stretchAt(v.projection ?? "web", v.y);
export const isWhole = (v: MapView): boolean =>
  v.wide >= extentOf(v.projection ?? "web").wide * 0.999 &&
  v.wide * v.tall >= extentOf(v.projection ?? "web").high * 0.999;

/** The part of the web's map that has all that a view shows. */
export function coverOf(v: MapView): MapView {
  const { projection = "web" } = v;
  if (projection === "web") return v;
  const find = finder(projection, v);
  let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
  const N = 48;
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const at = find((i / N - 0.5) * v.wide, (j / N - 0.5) * v.wide * v.tall);
      if (!at) continue;
      left = Math.min(left, at[0]);
      right = Math.max(right, at[0]);
      top = Math.min(top, at[1]);
      bottom = Math.max(bottom, at[1]);
    }
  // Between the points looked at there may be a little more.
  const more = 1.05;
  const y0 = Math.max(0, Math.min(1, (top + bottom) / 2 - ((bottom - top) / 2) * more - 0.004));
  const y1 = Math.max(0, Math.min(1, (top + bottom) / 2 + ((bottom - top) / 2) * more + 0.004));
  const wide = (right - left) * more + 0.004;
  const all = wide > 0.85;
  return {
    x: all ? v.x : (left + right) / 2,
    y: (y0 + y1) / 2,
    wide: all ? 1 : wide,
    tall: (y1 - y0) / (all ? 1 : wide),
  };
}

export interface TileName {
  z: number;
  x: number;
  y: number;
}
/** The tiles that cover a view, of the finest zoom with no more than `most` side by side. */
export function tilesFor(v: MapView, most: number, finest: number): TileName[] {
  const long = v.wide * Math.max(1, v.tall);
  const z = Math.max(0, Math.min(finest, Math.floor(Math.log2(most / long))));
  const n = 2 ** z;
  const [x0, x1] = [v.x - v.wide / 2, v.x + v.wide / 2].map((x) => Math.floor(x * n));
  const [y0, y1] = [v.y - (v.wide * v.tall) / 2, v.y + (v.wide * v.tall) / 2].map((y) =>
    Math.max(0, Math.min(n - 1, Math.floor(y * n))),
  );
  const out: TileName[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ z, x, y });
  return out;
}

// ---- Vector tiles ----------------------------------------------------------------------

type Value = string | number | boolean;
export interface Feature {
  /** 1 points, 2 lines, 3 areas. */
  kind: number;
  is: Record<string, Value>;
  /** x and y in turn, 0 to 1 within the tile and a little around it. */
  lines: Float32Array[];
}
export type VectorTile = Record<string, Feature[]>;

/** Reads the fields of a protocol buffer: `on` gets the number and a reader for the value. */
class Reader {
  at: number;
  readonly end: number;
  private readonly b: DataView<ArrayBuffer>;
  constructor(b: DataView<ArrayBuffer>, at = 0, end = b.byteLength) {
    this.b = b;
    this.at = at;
    this.end = end;
  }
  varint(): number {
    let [out, by] = [0, 1];
    for (;;) {
      const v = this.b.getUint8(this.at++);
      out += (v & 127) * by;
      if (v < 128) return out;
      by *= 128;
    }
  }
  part(): Reader {
    const long = this.varint();
    const out = new Reader(this.b, this.at, this.at + long);
    this.at += long;
    return out;
  }
  text(): string {
    const { at, end } = this.part();
    return new TextDecoder().decode(
      new Uint8Array(this.b.buffer, this.b.byteOffset + at, end - at),
    );
  }
  float(): number {
    this.at += 4;
    return this.b.getFloat32(this.at - 4, true);
  }
  double(): number {
    this.at += 8;
    return this.b.getFloat64(this.at - 8, true);
  }
  each(on: (field: number) => boolean): void {
    while (this.at < this.end) {
      const key = this.varint();
      if (on(key >>> 3)) continue;
      const kind = key & 7;
      if (kind === 0) this.varint();
      else if (kind === 1) this.at += 8;
      else if (kind === 2) this.part();
      else if (kind === 5) this.at += 4;
      else throw new Error("not a map tile");
    }
  }
}
const signed = (v: number) => (v % 2 === 0 ? v / 2 : -(v + 1) / 2);

/** Reads a tile (Mapbox Vector Tile 2), only the layers asked for. */
export function readTile(bytes: Uint8Array<ArrayBuffer>, wanted: ReadonlySet<string>): VectorTile {
  const out: VectorTile = {};
  const file = new Reader(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  file.each((field) => {
    if (field !== 3) return false;
    const layer = file.part();
    let [name, extent] = ["", 4096];
    const [keys, values, parts]: [string[], Value[], Reader[]] = [[], [], []];
    layer.each((f) => {
      if (f === 1) name = layer.text();
      else if (f === 2) parts.push(layer.part());
      else if (f === 3) keys.push(layer.text());
      else if (f === 5) extent = layer.varint();
      else if (f === 4) {
        const v = layer.part();
        let value: Value = "";
        v.each((k) => {
          if (k === 1) value = v.text();
          else if (k === 2) value = v.float();
          else if (k === 3) value = v.double();
          else if (k === 6) value = signed(v.varint());
          else if (k === 7) value = v.varint() === 1;
          else value = v.varint();
          return true;
        });
        values.push(value);
      } else return false;
      return true;
    });
    if (wanted.has(name)) out[name] = parts.map((p) => feature(p, keys, values, extent));
    return true;
  });
  return out;
}

function feature(from: Reader, keys: string[], values: Value[], extent: number): Feature {
  const out: Feature = { kind: 0, is: {}, lines: [] };
  from.each((f) => {
    if (f === 2) {
      const tags = from.part();
      while (tags.at < tags.end) out.is[keys[tags.varint()]] = values[tags.varint()];
    } else if (f === 3) out.kind = from.varint();
    else if (f === 4) {
      const g = from.part();
      let [x, y] = [0, 0];
      let line: number[] = [];
      const done = () => {
        if (line.length > 0) out.lines.push(Float32Array.from(line));
        line = [];
      };
      while (g.at < g.end) {
        const command = g.varint();
        const what = command & 7;
        if (what === 7) continue;
        for (let n = command >>> 3; n > 0; n--) {
          if (what === 1) done();
          x += signed(g.varint());
          y += signed(g.varint());
          line.push(x / extent, y / extent);
        }
      }
      done();
    } else return false;
    return true;
  });
  return out;
}

// ---- What is drawn ---------------------------------------------------------------------

export const LAND = 0;
export const GREEN = 1;
export const WATER = 2;
export const ROAD = 3;
export const BUILDING = 4;
export const ICE = 5;
export const ROUTE = 6;
/** Beside the world. */
export const OUTSIDE = 7;
export const MAP_COLOURS = [
  "#cfc8bb",
  "#5a9136",
  "#86b1dc",
  "#f4f4f0",
  "#c4622d",
  "#e6eef4",
  "#1b1b1f",
  // Hardly another colour than land, so that it needs no filament.
  "#cfc8ba",
] as const;
export const MAP_LAYERS = new Set([
  ...["landcover", "landuse", "park", "water", "waterway", "transportation", "building"],
  ...["place", "mountain_peak", "water_name", "transportation_name"],
]);

const GREENS = new Set(["wood", "grass", "wetland", "cemetery", "pitch", "park"]);
export const isGreen = (layer: string, f: Feature): boolean =>
  layer === "park" ? false : GREENS.has(String(f.is.class));

export const isSea = (f: Feature): boolean => f.is.class === "ocean";

/** How wide a road or river is, in m, and whether it stays when it is thinner than the print. */
export function widthOf(layer: string, f: Feature): { wide: number; main: boolean } | undefined {
  const { class: kind, brunnel } = f.is;
  if (brunnel === "tunnel" || f.kind !== 2) return undefined;
  if (layer === "waterway")
    return kind === "river" ? { wide: 12, main: true } : { wide: 3, main: false };
  const roads: Record<string, [number, boolean]> = {
    motorway: [24, true],
    trunk: [18, true],
    primary: [14, true],
    secondary: [11, true],
    tertiary: [9, false],
    minor: [7, false],
    service: [4, false],
    rail: [4, false],
  };
  const found = roads[String(kind)] as [number, boolean] | undefined;
  return found && { wide: found[0], main: found[1] };
}

export interface MapSource {
  tiles: { name: TileName; tile: VectorTile }[];
  /** Metres above the sea; the name says where. */
  heights: { name: TileName; at: Grid }[];
}
/** What the heights of a map should reach at least and at most, in mm. */
const [LOWEST, HIGHEST] = [8, 40];
export interface MapPiece {
  picture: Pixels;
  /** 0 to 1. */
  depth: Grid;
  labels: Uint8Array;
  map: MapOrigin;
  /** How many times higher than to scale it is. */
  times: number;
}

/** An outline and the holes that follow it; those run the other way around. */
function housesIn(lines: readonly Float32Array[]): Float32Array[][] {
  const out: Float32Array[][] = [];
  for (const l of lines) {
    let area = 0;
    for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2)
      area += l[j] * l[i + 1] - l[i] * l[j + 1];
    if (area > 0 || out.length === 0) out.push([l]);
    else out[out.length - 1].push(l);
  }
  return out;
}

/** Everything within an outline, by the rule of odd crossings. */
function fill(
  lines: readonly Float32Array[],
  width: number,
  height: number,
  on: (from: number, to: number) => void,
): void {
  let [low, high] = [Infinity, -Infinity];
  for (const l of lines)
    for (let i = 1; i < l.length; i += 2) {
      low = Math.min(low, l[i]);
      high = Math.max(high, l[i]);
    }
  for (let y = Math.max(0, Math.ceil(low - 0.5)); y < height && y + 0.5 < high; y++) {
    const at: number[] = [];
    for (const l of lines)
      for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) {
        const [ya, yb] = [l[j + 1], l[i + 1]];
        if (ya > y + 0.5 !== yb > y + 0.5)
          at.push(l[j] + ((y + 0.5 - ya) / (yb - ya)) * (l[i] - l[j]));
      }
    at.sort((a, b) => a - b);
    for (let i = 0; i + 1 < at.length; i += 2) {
      const from = Math.max(0, Math.ceil(at[i] - 0.5));
      const to = Math.min(width, Math.ceil(at[i + 1] - 0.5));
      if (to > from) on(y * width + from, y * width + to);
    }
  }
}

function stroke(
  line: Float32Array,
  wide: number,
  width: number,
  height: number,
  on: (at: number) => void,
): void {
  const r = wide / 2;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, ay, bx, by] = line.subarray(i, i + 4);
    const [dx, dy] = [bx - ax, by - ay];
    const long = dx * dx + dy * dy || 1e-9;
    const [x0, x1] = [Math.min(ax, bx) - r, Math.max(ax, bx) + r];
    const [y0, y1] = [Math.min(ay, by) - r, Math.max(ay, by) + r];
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, y1); y++)
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, x1); x++) {
        const [px, py] = [x + 0.5 - ax, y + 0.5 - ay];
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / long));
        if ((px - t * dx) ** 2 + (py - t * dy) ** 2 <= r * r) on(y * width + x);
      }
  }
}

const [LAKE, SEA] = [1, 2];
/**
 * Takes the steps of the measurements out of water, which may still run downhill. The sea is
 * at 0, or keeps its bottom.
 */
function levelled(ground: Grid, wet: Uint8Array, reach: number, bottom: boolean): void {
  const { width, height, at } = ground;
  if (wet.includes(SEA)) {
    const sea = grid(
      width,
      height,
      Float32Array.from(wet, (w) => (w === SEA ? 1 : 0)),
    );
    // Measurements are coarser than the coast: next to it, land is not under water.
    const near = blur(sea, 6).at;
    for (let i = 0; i < at.length; i++)
      if (wet[i] === SEA) at[i] = bottom ? Math.min(0, at[i]) : 0;
      else if (near[i] > 1e-4) at[i] = Math.max(0, at[i]);
  }
  if (!wet.includes(LAKE)) return;
  const share = grid(width, height);
  const level = grid(width, height);
  for (let i = 0; i < at.length; i++)
    if (wet[i] === LAKE) {
      share.at[i] = 1;
      level.at[i] = at[i];
    }
  const by = Math.min(60, Math.max(4, reach));
  const [sum, count] = [blur(level, by), blur(share, by)];
  for (let i = 0; i < at.length; i++)
    if (share.at[i] > 0) at[i] = sum.at[i] / Math.max(1e-6, count.at[i]);
}

/** What is looked at in a part of a view, given in points of its picture. */
export const partOf = (
  v: MapView,
  part: { x: number; y: number; width: number; height: number },
  width: number,
  height: number,
): MapView => {
  const dx = ((part.x + part.width / 2) / width - 0.5) * v.wide;
  const dy = ((part.y + part.height / 2) / height - 0.5) * v.wide * v.tall;
  const [x, y] = finder(v.projection ?? "web", v)(dx, dy) ?? [v.x, v.y];
  return {
    ...{ x: x - (v.projection ? Math.floor(x) : 0), y: Math.max(0, Math.min(1, y)) },
    wide: (v.wide * part.width) / width,
    tall: ((part.height / height) * v.tall) / (part.width / width),
    ...(v.projection && { projection: v.projection }),
  };
};

/** What each point of a drawn map is, from its colour. */
export function labelsOf({ width, height, data }: Pixels): Uint8Array {
  const colours = MAP_COLOURS.map(rgb);
  const known = new Map<number, number>();
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) {
    const [r, g, b] = data.subarray(i * 4, i * 4 + 3);
    const key = (r << 16) | (g << 8) | b;
    let best = known.get(key);
    if (best === undefined) {
      const far = colours.map(([x, y, z]) => (x - r) ** 2 + (y - g) ** 2 + (z - b) ** 2);
      best = far.indexOf(Math.min(...far));
      known.set(key, best);
    }
    out[i] = best;
  }
  return out;
}
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

interface Plot {
  labels: Uint8Array;
  /** Metres above the sea, houses included. */
  high: Grid;
}
/** Draws a piece of the web's map `width` points wide; `perMm` is how many metres a mm shows. */
function plotted(v: MapView, from: MapSource, width: number, perMm: number, show: MapShow): Plot {
  const height = Math.round(width * v.tall);
  const metres = metresAcross(v) / width;
  const [left, top] = [v.x - v.wide / 2, v.y - (v.wide * v.tall) / 2];
  const each = v.wide / width;
  const labels = new Uint8Array(width * height);
  const wet = new Uint8Array(width * height);
  const ground = grid(width, height);
  for (const { name, at } of from.heights) {
    const size = 1 / 2 ** name.z;
    const [x0, y0] = [(name.x * size - left) / each, (name.y * size - top) / each];
    const wide = size / each;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, y0 + wide); y++)
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, x0 + wide); x++)
        ground.at[y * width + x] = sampleAt(
          at,
          ((x + 0.5 - x0) / wide) * at.width - 0.5,
          ((y + 0.5 - y0) / wide) * at.height - 0.5,
        );
  }
  const placed = (name: TileName, l: Float32Array) => {
    const size = 1 / 2 ** name.z;
    return l.map((c, i) =>
      i % 2 === 0 ? ((name.x + c) * size - left) / each : ((name.y + c) * size - top) / each,
    );
  };
  const all = (layer: string, on: (f: Feature, lines: Float32Array[]) => void) => {
    for (const { name, tile } of from.tiles)
      for (const f of tile[layer] ?? [])
        on(
          f,
          f.lines.map((l) => placed(name, l)),
        );
  };
  const area = (label: number, lines: Float32Array[]) => {
    fill(lines, width, height, (a, b) => labels.fill(label, a, b));
  };
  for (const layer of ["landcover", "landuse"])
    all(layer, (f, lines) => {
      if (f.kind === 3 && show.green && isGreen(layer, f)) area(GREEN, lines);
      else if (f.kind === 3 && show.water && f.is.class === "ice") area(ICE, lines);
    });
  all("water", (f, lines) => {
    if (f.is.brunnel === "tunnel") return;
    if (show.water) area(WATER, lines);
    const kind = isSea(f) ? SEA : LAKE;
    fill(lines, width, height, (a, b) => wet.fill(kind, a, b));
  });
  // What is thinner than a nozzle's line is not printed; main roads are made as wide.
  const thin = 0.9 * perMm;
  for (const [layer, label] of [
    ["waterway", WATER],
    ["transportation", ROAD],
  ] as const)
    all(layer, (f, lines) => {
      if (label === ROAD ? !show.roads : !show.water) return;
      const w = widthOf(layer, f);
      if (!w || (w.wide < thin * 0.6 && !w.main)) return;
      for (const l of lines)
        stroke(l, Math.max(w.wide, thin) / metres, width, height, (at) => {
          labels[at] = label;
          if (label === WATER) wet[at] ||= LAKE;
        });
    });
  levelled(ground, wet, 40 / metres, show.sea);
  const high = grid(width, height, ground.at.slice());
  all("building", (f, lines) => {
    if (!show.buildings || f.kind !== 3 || f.is.hide_3d === true) return;
    const tall = Number(f.is.render_height ?? 6);
    // One of them may be a whole quarter: every house in it has a level roof of its own.
    for (const house of housesIn(lines)) {
      let [sum, n] = [0, 0];
      fill(house, width, height, (a, b) => {
        for (let i = a; i < b; i++) sum += ground.at[i];
        n += b - a;
      });
      const roof = sum / Math.max(1, n) + tall;
      fill(house, width, height, (a, b) => {
        labels.fill(BUILDING, a, b);
        for (let i = a; i < b; i++) high.at[i] = Math.max(high.at[i], roof);
      });
    }
  });
  return { labels, high };
}

/** Lays what was drawn as on the web out in another way. */
function reshaped(v: MapView, cover: MapView, plot: Plot, width: number, height: number): Plot {
  const find = finder(v.projection ?? "web", v);
  const each = v.wide / width;
  const { width: w, height: h, at } = plot.high;
  const by = w / cover.wide;
  const [left, top] = [cover.x - cover.wide / 2, cover.y - (cover.wide * cover.tall) / 2];
  const labels = new Uint8Array(width * height).fill(OUTSIDE);
  const high = grid(width, height);
  const mean = (row: number) => {
    let sum = 0;
    for (let i = 0; i < w; i++) sum += at[row * w + i];
    return sum / w;
  };
  const ends = [mean(0), mean(h - 1)];
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const found = find((i + 0.5 - width / 2) * each, (j + 0.5 - height / 2) * each);
      if (!found) continue;
      const [x, y] = [(found[0] - left) * by - 0.5, (found[1] - top) * by - 0.5];
      const u = Math.max(0, Math.min(w - 1, Math.round(x)));
      const row = Math.max(0, Math.min(h - 1, Math.round(y)));
      const k = j * width + i;
      labels[k] = plot.labels[row * w + u];
      // Nothing is measured beyond 85°: from there it goes gently to one height at the pole.
      const beyond = Math.min(1, Math.max(0, -found[1], found[1] - 1) / 0.3);
      const measured = sampleAt(plot.high, x, y);
      high.at[k] = measured + (ends[found[1] < 0.5 ? 0 : 1] - measured) * beyond;
    }
  return { labels, high };
}

export interface MapWishes {
  show?: MapShow;
  route?: number[][];
  /** What the heights should reach at least, in mm. */
  lowest?: number;
}
/** Draws a view `points` wide for a print that is `mm` wide. */
export function drawMap(
  v: MapView,
  from: MapSource,
  points: number,
  mm: number,
  { show = MAP_SHOW, route = [], lowest = LOWEST }: MapWishes = {},
): MapPiece {
  const { projection = "web" } = v;
  const long = Math.max(1, v.tall);
  const width = Math.round(points / long);
  const height = Math.round((points / long) * v.tall);
  const metres = metresAcross(v) / width;
  const perMm = (metres * width) / mm;
  let plot: Plot;
  if (projection === "web") plot = plotted(v, from, width, perMm, show);
  else {
    const cover = coverOf(v);
    const size = Math.min(2400, (cover.wide / v.wide) * width * 1.3);
    const fits = Math.round(Math.min(size, 2400 / Math.max(1, cover.tall)));
    plot = reshaped(v, cover, plotted(cover, from, fits, perMm, show), width, height);
  }
  const { labels, high } = plot;
  const each = v.wide / width;
  const place = placer(projection, v);
  for (const line of route) {
    // The world goes round: a route may be on the other side of its seam.
    for (const turn of projection === "web" ? [-1, 0, 1] : [0]) {
      let part: number[] = [];
      const done = () => {
        stroke(Float32Array.from(part), (1.4 * width) / mm, width, height, (at) => {
          if (labels[at] !== OUTSIDE) labels[at] = ROUTE;
        });
        part = [];
      };
      for (let i = 0; i < line.length; i += 2) {
        const at = place(line[i] + turn, line[i + 1]);
        if (!at) {
          done();
          continue;
        }
        const [x, y] = [at[0] / each + width / 2, at[1] / each + height / 2];
        const last = part.at(-2);
        // From one edge of the map to the other is no way.
        if (projection !== "web" && last !== undefined && Math.abs(last - x) > width / 3) done();
        part.push(x, y);
      }
      done();
    }
  }
  let [low, most] = [Infinity, -Infinity];
  for (let i = 0; i < high.at.length; i++) {
    if (labels[i] === OUTSIDE) continue;
    low = Math.min(low, high.at[i]);
    most = Math.max(most, high.at[i]);
  }
  const scale = mm / (metres * width);
  const range = Math.max(1, most - low);
  // To scale if that can be felt and printed; flat land is made higher, high mountains lower.
  // The more land there is, the flatter it is to scale: a country needs more than a town.
  const exact = range * scale;
  const more = 5 * Math.max(1, (metres * width) / 50_000) ** 0.7;
  const real = Math.max(
    1.5,
    exact < lowest ? Math.min(lowest, exact * more) : Math.min(HIGHEST, exact),
  );
  // Water lies a little lower, so that it can be felt, even where it is the lowest.
  const sunk = 0.6;
  const deep = real + sunk;
  const depth = grid(width, height);
  for (let i = 0; i < depth.at.length; i++)
    depth.at[i] = labels[i] === OUTSIDE ? 0 : (sunk + ((high.at[i] - low) / range) * real) / deep;
  const colours = MAP_COLOURS.map(rgb);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < labels.length; i++) {
    data.set(colours[labels[i]], i * 4);
    data[i * 4 + 3] = 255;
  }
  return {
    picture: { width, height, data },
    depth,
    labels,
    map: { ...v, projection, rise: (deep * width) / mm, sunk: sunk / deep, show, route },
    times: real / exact,
  };
}

// ---- Places as people write them -------------------------------------------------------

/**
 * A place given by coordinates: as numbers, in degrees, minutes and seconds, or in the
 * address of a map on the web. `wide` is what such an address shows, a share of the world.
 */
export function placeIn(text: string): (Spot & { wide?: number }) | undefined {
  const place = (lat: number, lon: number, zoom?: number) =>
    Math.abs(lat) <= 85 && Math.abs(lon) <= 180
      ? { ...spotOf(lon, lat), ...(zoom !== undefined && { wide: Math.min(1, 4 / 2 ** zoom) }) }
      : undefined;
  const N = "(-?\\d{1,3}(?:\\.\\d+)?)";
  const find = (s: string) => new RegExp(s, "i").exec(text)?.slice(1).map(Number);
  // The addresses of Google Maps and of OpenStreetMap, and geo: links.
  let at = find(`@${N},${N},(\\d+(?:\\.\\d+)?)z`);
  if (at) return place(at[0], at[1], at[2]);
  at = find(`@${N},${N},(\\d+(?:\\.\\d+)?)m`);
  if (at) return place(at[0], at[1], Math.log2(160_000_000 / Math.max(100, at[2])));
  at = find(`map=(\\d+(?:\\.\\d+)?)/${N}/${N}`);
  if (at) return place(at[1], at[2], at[0]);
  at = find(`(?:^geo:|[?&](?:q|query|ll|center)=)${N}(?:,|%2C)${N}`);
  if (at) return place(at[0], at[1]);
  if (/^[a-z]+:/i.test(text.trim())) return undefined;
  // Only numbers and the signs that go with them; a house number is no place.
  const plain = text.replace(/(\d),(\d)/g, "$1.$2").replace(/[°º'’′"”″,;]/g, " ");
  if (!/^[-+\d.\sNSEWO]+$/i.test(plain)) return undefined;
  const parts = plain.toUpperCase().match(/[-+]?\d+(?:\.\d+)?|[NSEWO]/g) ?? [];
  const signs = parts.filter((p) => /[NSEWO]/.test(p));
  const numbers = parts.filter((p) => !/[NSEWO]/.test(p));
  const half = numbers.length / 2;
  if (![1, 2, 3].includes(half) || ![0, 2].includes(signs.length)) return undefined;
  if (half === 1 && signs.length === 0 && !/\d[.,]\d/.test(text)) return undefined;
  const angle = (part: string[]) =>
    part.map(Number).reduce((sum, v, i) => sum + Math.abs(v) / 60 ** i, 0) *
    (part[0].startsWith("-") ? -1 : 1);
  let [lat, lon] = [angle(numbers.slice(0, half)), angle(numbers.slice(half))];
  if (signs.length === 2) {
    if (signs[0] === "S" || signs[0] === "W") lat = -lat;
    if (signs[1] === "S" || signs[1] === "W") lon = -lon;
    if (/[EWO]/.test(signs[0])) [lat, lon] = [lon, lat];
  }
  return place(lat, lon);
}

// ---- Routes ----------------------------------------------------------------------------

export interface Route {
  name: string;
  /** Its stretches, x and y in turn as shares of the world. */
  lines: number[][];
}

/** The way that was recorded or planned in a GPX file; undefined if there is none. */
export function routeIn(text: string): Route | undefined {
  const lines: number[][] = [];
  const number = (tag: string, key: string) => {
    const found = new RegExp(`\\s${key}\\s*=\\s*["']\\s*([-+.\\deE]+)`).exec(tag);
    return found ? Number(found[1]) : NaN;
  };
  // Every beginning of a stretch, and every point. Points without a stretch are only places.
  for (const [tag, what] of text.matchAll(/<(?:[\w-]+:)?(trkseg|rte|trkpt|rtept)\b[^<>]*>/g)) {
    if (what === "trkseg" || what === "rte") {
      lines.push([]);
      continue;
    }
    const [lat, lon] = [number(tag, "lat"), number(tag, "lon")];
    if (!(Math.abs(lat) <= 85 && Math.abs(lon) <= 180)) continue;
    const { x, y } = spotOf(lon, lat);
    lines.at(-1)?.push(x, y);
  }
  const good = lines.filter((l) => l.length >= 4);
  if (good.length === 0) return undefined;
  const called =
    /<(?:trk|rte|metadata)>\s*<name>\s*(?:<!\[CDATA\[)?([^<\]]+)/.exec(text)?.[1] ?? "";
  const signs: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  const name = called.replace(/&(amp|lt|gt|quot|apos);/g, (_, k: string) => signs[k]).trim();
  return { name: name.slice(0, 60), lines: thinned(good) };
}

/** Leaves out points that hardly change the way, until few enough are left. */
function thinned(lines: number[][]): number[][] {
  const b = boundsOf(lines);
  const wide = Math.max(b.right - b.left, b.bottom - b.top, 1e-7);
  const count = (all: number[][]) => all.reduce((n, l) => n + l.length / 2, 0);
  for (let near = wide / 4000; ; near *= 1.6) {
    let out = lines.map((l) => straightened(l, near));
    // A recorder that was often switched off leaves many short stretches.
    if (near > wide / 20) out = out.sort((p, q) => q.length - p.length).slice(0, ROUTE_POINTS / 2);
    if (count(out) <= ROUTE_POINTS || near > wide)
      return out.map((l) => l.map((v) => Math.round(v * 1e9) / 1e9));
  }
}

/** Douglas and Peucker's way to say a line with fewer points. */
function straightened(l: number[], near: number): number[] {
  const n = l.length / 2;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const todo: [number, number][] = [[0, n - 1]];
  for (let part = todo.pop(); part; part = todo.pop()) {
    const [a, b] = part;
    const [ax, ay] = [l[a * 2], l[a * 2 + 1]];
    const [dx, dy] = [l[b * 2] - ax, l[b * 2 + 1] - ay];
    const long = dx * dx + dy * dy;
    let [far, at] = [near * near, -1];
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [l[i * 2] - ax, l[i * 2 + 1] - ay];
      const t = long > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / long)) : 0;
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > far) [far, at] = [d, i];
    }
    if (at < 0) continue;
    keep[at] = 1;
    todo.push([a, at], [at, b]);
  }
  return l.filter((_, i) => keep[i >> 1] === 1);
}

function boundsOf(lines: readonly number[][]) {
  const out = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const l of lines)
    for (let i = 0; i < l.length; i += 2) {
      out.left = Math.min(out.left, l[i]);
      out.right = Math.max(out.right, l[i]);
      out.top = Math.min(out.top, l[i + 1]);
      out.bottom = Math.max(out.bottom, l[i + 1]);
    }
  return out;
}

/** The view that shows all of a route with some land around it. */
export function viewOf(lines: readonly number[][], tall: number): MapView {
  const { left, right, top, bottom } = boundsOf(lines);
  const wide = Math.max(right - left, (bottom - top) / tall) * 1.25;
  return { x: (left + right) / 2, y: (top + bottom) / 2, wide, tall };
}

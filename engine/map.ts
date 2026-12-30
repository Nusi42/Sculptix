// A piece of the world: from map tiles and measured heights to a picture, its depth and layers.
import type { MapOrigin } from "./design.ts";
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
}

const AROUND = 40_075_016.7;
export const spotOf = (lon: number, lat: number): Spot => ({
  x: (lon + 180) / 360,
  y: 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI),
});
export const latitudeOf = (y: number): number => Math.atan(Math.sinh((0.5 - y) * 2 * Math.PI));
export const metresAcross = (v: MapView): number => v.wide * AROUND * Math.cos(latitudeOf(v.y));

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
export const MAP_COLOURS = [
  "#cfc8bb",
  "#5a9136",
  "#86b1dc",
  "#f4f4f0",
  "#c4622d",
  "#e6eef4",
] as const;
export const MAP_LAYERS = new Set([
  ...["landcover", "landuse", "park", "water", "waterway", "transportation", "building"],
  ...["place", "mountain_peak", "water_name", "transportation_name"],
]);

const GREENS = new Set(["wood", "grass", "wetland", "cemetery", "pitch", "park"]);
export const isGreen = (layer: string, f: Feature): boolean =>
  layer === "park" ? false : GREENS.has(String(f.is.class));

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

/** Takes the steps of the measurements out of water, which may still run downhill. */
function levelled(ground: Grid, labels: Uint8Array, reach: number): void {
  const { width, height, at } = ground;
  if (!labels.includes(WATER)) return;
  const share = grid(width, height);
  const wet = grid(width, height);
  for (let i = 0; i < at.length; i++)
    if (labels[i] === WATER) {
      share.at[i] = 1;
      // The bottom of the sea is measured, too, but not wanted.
      wet.at[i] = Math.max(0, at[i]);
    }
  const by = Math.min(60, Math.max(4, reach));
  const [sum, count] = [blur(wet, by), blur(share, by)];
  for (let i = 0; i < at.length; i++)
    if (share.at[i] > 0) at[i] = sum.at[i] / Math.max(1e-6, count.at[i]);
}

/** What is looked at in a part of a view, given in points of its picture. */
export const partOf = (
  v: MapView,
  part: { x: number; y: number; width: number; height: number },
  width: number,
  height: number,
): MapView => ({
  x: v.x + ((part.x + part.width / 2) / width - 0.5) * v.wide,
  y: v.y + ((part.y + part.height / 2) / height - 0.5) * v.wide * v.tall,
  wide: (v.wide * part.width) / width,
  tall: ((part.height / height) * v.tall) / (part.width / width),
});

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

/** Draws a view `points` wide for a print that is `mm` wide. */
export function drawMap(v: MapView, from: MapSource, points: number, mm: number): MapPiece {
  const long = Math.max(1, v.tall);
  const width = Math.round(points / long);
  const height = Math.round((points / long) * v.tall);
  const metres = metresAcross(v) / width;
  const [left, top] = [v.x - v.wide / 2, v.y - (v.wide * v.tall) / 2];
  const each = v.wide / width;
  const labels = new Uint8Array(width * height);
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
      if (f.kind === 3 && isGreen(layer, f)) area(GREEN, lines);
      else if (f.kind === 3 && f.is.class === "ice") area(ICE, lines);
    });
  all("water", (f, lines) => {
    if (f.is.brunnel !== "tunnel") area(WATER, lines);
  });
  // What is thinner than a nozzle's line is not printed; main roads are made as wide.
  const thin = (0.9 * metres * width) / mm;
  for (const [layer, label] of [
    ["waterway", WATER],
    ["transportation", ROAD],
  ] as const)
    all(layer, (f, lines) => {
      const w = widthOf(layer, f);
      if (!w || (w.wide < thin * 0.6 && !w.main)) return;
      for (const l of lines)
        stroke(l, Math.max(w.wide, thin) / metres, width, height, (at) => {
          labels[at] = label;
        });
    });
  levelled(ground, labels, 40 / metres);
  const high = grid(width, height, ground.at.slice());
  all("building", (f, lines) => {
    if (f.kind !== 3 || f.is.hide_3d === true) return;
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
  let [low, most] = [Infinity, -Infinity];
  for (const h of high.at) {
    low = Math.min(low, h);
    most = Math.max(most, h);
  }
  const scale = mm / (metres * width);
  const range = Math.max(1, most - low);
  // To scale if that can be felt and printed; flat land is made higher, high mountains lower.
  const exact = range * scale;
  const real = Math.max(
    1.5,
    exact < LOWEST ? Math.min(LOWEST, exact * 5) : Math.min(HIGHEST, exact),
  );
  // Water lies a little lower, so that it can be felt, even where it is the lowest.
  const sunk = 0.6;
  const deep = real + sunk;
  const depth = grid(width, height);
  for (let i = 0; i < depth.at.length; i++)
    depth.at[i] = (sunk + ((high.at[i] - low) / range) * real) / deep;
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
    map: { ...v, rise: (deep * width) / mm, sunk: sunk / deep },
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

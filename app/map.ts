// Choosing a piece of the map. Only this loads anything from elsewhere, and only once
// somebody asks for it.
import {
  MAP_SHOW,
  NAME_GIVEN,
  type MapOrigin,
  type MapShow,
  type RouteAbout,
} from "../engine/design.ts";
import {
  BUILDING,
  coverOf,
  drawMap,
  GREEN,
  ICE,
  isGreen,
  isSea,
  isWhole,
  MAP_COLOURS,
  MAP_LAYERS,
  metresAcross,
  placeIn,
  readTile,
  ROAD,
  ROUTE,
  routeIn,
  latitudeOf,
  spotOf,
  tilesFor,
  viewOf,
  WATER,
  widthOf,
  type Feature,
  type MapPiece,
  type MapView,
  type Route,
  type TileName,
  type VectorTile,
} from "../engine/map.ts";
import { buildingsIn, buildingsQuery, type Building } from "../engine/osm.ts";
import { extentOf, finder, held, placer, type Projection } from "../engine/projection.ts";
import { USUAL_SIDE } from "../engine/project.ts";
import { grid, type Grid } from "../engine/raster.ts";
import { unzip } from "../kit/print/zip.ts";
import { button, h } from "../kit/ui/dom.ts";
import { openFile } from "../kit/ui/files.ts";
import { canvasOf } from "../kit/ui/pictures.ts";
import { does, icon } from "./icons.ts";
import { language, t } from "./lang.ts";
import { calledBy } from "./platform.ts";
import { length as printed, sizes } from "./units.ts";

const TILES = "https://tiles.openfreemap.org/planet";
const HEIGHTS = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
/** Finer, but without the floor of the sea, and not everywhere. */
const FINE = "https://tiles.mapterhorn.com";
/** Answers questions about OpenStreetMap; only asked for roofs. Everybody shares it, so not for much. */
const ROOFS = "https://overpass-api.de/api/interpreter";
const PLACES = "https://photon.komoot.io/api/";

/** Whose data a map is made of. */
export const credits = (): HTMLElement =>
  h(
    "span",
    { dir: "ltr" },
    "© ",
    ...(
      [
        ["OpenStreetMap", "https://www.openstreetmap.org/copyright"],
        ["OpenMapTiles", "https://www.openmaptiles.org/"],
        ["OpenFreeMap", "https://openfreemap.org"],
        ["Mapterhorn", "https://mapterhorn.com/attribution"],
        ["Overpass API", "https://overpass-api.de"],
        ["Photon", "https://photon.komoot.io"],
        ["Terrain Tiles", "https://github.com/tilezen/joerd/blob/master/docs/attribution.md"],
      ] as const
    ).flatMap(([name, href], i) => [
      i > 0 ? " · " : "",
      h("a", { href, target: "_blank", rel: "noopener noreferrer" }, name),
    ]),
  );

// ---- What is loaded --------------------------------------------------------------------

/** What was loaded last stays; a tile is some 100 KB. */
const KEPT = 300;
const loaded = new Map<string, Promise<unknown>>();
/** Loads once; what failed may be tried again. What something else can stand in for waits only `within` ms. */
function once<T>(url: string, read: (r: Response) => Promise<T>, within?: number): Promise<T> {
  let found = loaded.get(url) as Promise<T> | undefined;
  if (!found) {
    const signal = within === undefined ? null : AbortSignal.timeout(within);
    found = fetch(url, { referrerPolicy: "no-referrer", credentials: "omit", signal }).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return read(r);
    });
    found.catch(() => loaded.delete(url));
  }
  loaded.delete(url);
  loaded.set(url, found);
  for (const old of loaded.keys()) {
    if (loaded.size <= KEPT) break;
    loaded.delete(old);
  }
  return found;
}
const around = (x: number, z: number) => ((x % 2 ** z) + 2 ** z) % 2 ** z;
async function vectors({ z, x, y }: TileName): Promise<VectorTile> {
  const { tiles } = await once(TILES, (r) => r.json() as Promise<{ tiles: string[] }>);
  const url = tiles[0]
    .replace("{z}", String(z))
    .replace("{x}", String(around(x, z)))
    .replace("{y}", String(y));
  return once(url, async (r) => readTile(new Uint8Array(await r.arrayBuffer()), MAP_LAYERS));
}
const heights = (one: TileName): Promise<Grid> => measured(HEIGHTS, "png", one);
const measured = (
  from: string,
  kind: string,
  { z, x, y }: TileName,
  within?: number,
): Promise<Grid> =>
  once(
    `${from}/${z}/${around(x, z)}/${y}.${kind}`,
    async (r) => {
      // Its colours are numbers: nothing may adapt them to the screen.
      const image = await createImageBitmap(await r.blob(), {
        colorSpaceConversion: "none",
        premultiplyAlpha: "none",
      });
      const { width, height } = image;
      const { to } = canvasOf(width, height);
      to.drawImage(image, 0, 0);
      const { data } = to.getImageData(0, 0, width, height);
      const out = grid(width, height);
      for (let i = 0; i < out.at.length; i++)
        out.at[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
      return out;
    },
    within,
  );

/** Tiles of the whole world hold every name in it and are large: few of them do. */
const FAR = 0.2;
const drawn = (v: MapView, most: number) => {
  const cover = coverOf(v);
  return tilesFor(cover, cover.wide > FAR ? 2 : most, 14);
};
/** From so far on, in m, the finer heights tell nothing more, and roofs are too many to ask for. */
const [FINE_TO, ROOFS_TO] = [100_000, 4000];
type Heights = { name: TileName; at: Grid }[];
/** The heights for the print: all from one source, as two would meet in a step. */
async function groundOf(v: MapView, sea: boolean): Promise<Heights> {
  const all = (finest: number, get: (one: TileName) => Promise<Grid>): Promise<Heights> =>
    Promise.all(
      tilesFor(coverOf(v), 4, finest).map(async (name) => ({ name, at: await get(name) })),
    );
  if (!sea && metresAcross(v) <= FINE_TO)
    for (const finest of [14, 12])
      try {
        return await all(finest, (one) => measured(FINE, "webp", one, 15_000));
      } catch {
        // There are none so fine, or none at all: the others are everywhere.
      }
  return all(14, heights);
}
/** The buildings with their roofs; undefined if they cannot be had. */
async function roofsOf(v: MapView): Promise<Building[] | undefined> {
  const [west, east] = [v.x - v.wide / 2, v.x + v.wide / 2].map((x) => x * 360 - 180);
  const [north, south] = [v.y - (v.wide * v.tall) / 2, v.y + (v.wide * v.tall) / 2].map(
    (y) => (latitudeOf(y) * 180) / Math.PI,
  );
  const query = buildingsQuery(south, west, north, east);
  try {
    return await once(
      `${ROOFS}?data=${encodeURIComponent(query)}`,
      async (r) => {
        const found = buildingsIn(await r.json(), spotOf);
        if (!found) throw new Error("no answer");
        return found;
      },
      20_000,
    );
  } catch {
    return undefined;
  }
}

/** The tiles for the print. */
async function pieceOf(
  v: MapView,
  mm: number,
  show: MapShow,
  route: number[][],
  lowest?: number,
): Promise<{ piece: MapPiece; flat: boolean }> {
  const wanted = show.roofs && show.buildings && metresAcross(v) <= ROOFS_TO;
  const [tiles, high, buildings] = await Promise.all([
    Promise.all(drawn(v, 4).map(async (name) => ({ name, tile: await vectors(name) }))),
    groundOf(v, show.sea),
    wanted ? roofsOf(v) : undefined,
  ]);
  const from = { tiles, heights: high, buildings };
  const piece = drawMap(v, from, USUAL_SIDE, mm, { show, route, ...(lowest && { lowest }) });
  return { piece, flat: wanted && !buildings };
}

/** The route in a file, which is called as the file is if it has no name. */
export async function routeFrom(file: File): Promise<Route | undefined> {
  const text = file.size > MOST_BYTES ? undefined : await routeText(file);
  const found = text === undefined ? undefined : routeIn(text);
  return found && { ...found, name: found.name || calledBy(file) };
}
/** A longer recording than anybody makes. */
const MOST_BYTES = 60e6;
/** What is in a GPX or KML file, or in a KMZ, which is a ZIP with a KML in it. */
async function routeText(file: File): Promise<string | undefined> {
  if (!/\.kmz$/i.test(file.name)) return file.text();
  try {
    const inside = await unzip(new Uint8Array(await file.arrayBuffer()));
    const kml = [...inside].find(([name]) => /\.kml$/i.test(name))?.[1];
    return kml && new TextDecoder().decode(kml);
  } catch {
    return undefined;
  }
}

const [DRY, DEEP] = [
  new WeakMap<Grid, HTMLCanvasElement>(),
  new WeakMap<Grid, HTMLCanvasElement>(),
];
/** Light from the upper left on the heights of a tile, to lie over the map. */
function shadeOf(high: Grid, { z, y }: TileName, sea: boolean): HTMLCanvasElement | undefined {
  const shades = sea ? DEEP : DRY;
  const known = shades.get(high);
  if (known) return known;
  const { width, height, at } = high;
  const canvas = h("canvas", { width, height });
  const to = canvas.getContext("2d");
  if (!to) return undefined;
  const metre = metresAcross({ x: 0, y: (y + 0.5) / 2 ** z, wide: 1 / 2 ** z, tall: 1 }) / width;
  // From far away, slopes are less steep than they are.
  const steep = (1.2 * Math.max(1, metre / 25) ** 0.45) / (2 * metre);
  const out = to.createImageData(width, height);
  const h0 = (x: number, y: number) =>
    Math.max(
      sea ? -Infinity : 0,
      at[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))],
    );
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      // At the edge of a tile only one side is known.
      const dx = (h0(i + 1, j) - h0(i - 1, j)) * steep * (i === 0 || i === width - 1 ? 2 : 1);
      const dy = (h0(i, j + 1) - h0(i, j - 1)) * steep * (j === 0 || j === height - 1 ? 2 : 1);
      const light = (0.5 * dx + 0.5 * dy + 0.707) / Math.hypot(dx, dy, 1) - 0.707;
      const k = (j * width + i) * 4;
      const v = light > 0 ? 255 : 0;
      out.data.set([v, v, v, Math.min(light > 0 ? 150 : 115, Math.abs(light) * 260)], k);
    }
  to.putImageData(out, 0, 0);
  shades.set(high, canvas);
  return canvas;
}

// ---- Places ----------------------------------------------------------------------------

interface Found {
  geometry: { coordinates: [number, number] };
  properties: Partial<
    Record<"name" | "street" | "housenumber" | "city" | "county" | "state" | "country", string>
  > & { osm_key?: string; osm_value?: string; extent?: [number, number, number, number] };
}
interface PlaceFound {
  name: string;
  where: string;
  glyph: "peak" | "water" | "road" | "town" | "house";
  lon: number;
  lat: number;
  wide: number;
}
const KM = 1 / 40_075;
/** How many km are shown of a place, at least and at most. */
const SHOWN = {
  peak: [8, 8],
  water: [2, 8000],
  road: [1, 3],
  town: [1.5, 8000],
  house: [0.8, 500],
} as const;
/** The same for places whose size the service does not know. */
const USUAL: Record<string, number> = {
  ...{ continent: 6000, country: 900, state: 250, region: 150, county: 40, island: 30, city: 12 },
  ...{ ocean: 6000, sea: 900, mountain_range: 150 },
};

/** One of each place: the service has many of them twice, as a town and as its border. */
export function placesOf(all: readonly Found[], asked: string): PlaceFound[] {
  const out: PlaceFound[] = [];
  for (const { geometry, properties: p } of all) {
    const [lon, lat] = geometry.coordinates;
    const [key, kind] = [p.osm_key ?? "", p.osm_value ?? ""];
    const glyph =
      kind === "peak" || kind === "volcano" || kind === "mountain_range"
        ? "peak"
        : key === "waterway" || kind === "water" || kind === "bay"
          ? "water"
          : key === "highway"
            ? "road"
            : key === "place" || key === "boundary"
              ? "town"
              : "house";
    const street = [p.street, p.housenumber].filter(Boolean).join(" ");
    const name = p.name ?? (street || asked);
    const where = [...new Set([p.name && street, p.city ?? p.county, p.state, p.country])]
      .filter((s) => s && s !== name)
      .join(", ");
    const near = (o: PlaceFound) =>
      o.name === name &&
      (o.where === where ||
        Math.hypot((o.lon - lon) * Math.cos((lat * Math.PI) / 180), o.lat - lat) < 0.03);
    if (out.some(near)) continue;
    const e = p.extent;
    const [least, most] = SHOWN[glyph];
    const across = Math.cos((lat * Math.PI) / 180);
    // [west, north, east, south]
    const long = e && Math.max(Math.abs(e[2] - e[0]) * across, Math.abs(e[3] - e[1])) * 111 * 1.1;
    const usual = USUAL[kind] ?? (glyph === "town" ? 3 : 1);
    const km =
      kind === "mountain_range" ? (long ?? usual) : Math.min(most, Math.max(least, long ?? usual));
    out.push({ name, where, glyph, lon, lat, wide: (km * KM) / Math.cos((lat * Math.PI) / 180) });
  }
  return out.slice(0, 5);
}

// ---- The map ---------------------------------------------------------------------------

/** What a frame may be: its height as a share of its width. */
const FRAMES = [
  [1, "square", () => t("Square")],
  [0.75, "wide", () => t("Landscape format")],
  [4 / 3, "tall", () => t("Portrait format")],
] as const;
const NEAREST = 0.15 * KM;
const length = (m: number): string => {
  const [v, unit] = m < 1000 ? [m, "m"] : [m / 1000, "km"];
  return `${new Intl.NumberFormat(language, { maximumSignificantDigits: v < 100 ? 2 : 3 }).format(v)} ${unit}`;
};

interface Tiles {
  tiles: { name: TileName; tile: VectorTile }[];
  heights: { name: TileName; at: Grid }[];
}

/** Where a place is on a canvas, if it can be seen. */
type Place = (x: number, y: number) => [number, number] | undefined;
const placeOn = (v: MapView, { width, height }: { width: number; height: number }): Place => {
  const each = v.wide / width;
  const put = placer(v.projection ?? "web", v);
  return (x, y) => {
    const at = put(x, y);
    return at && [at[0] / each + width / 2, at[1] / each + height / 2];
  };
};
/** Beyond the world there is nothing. */
const NOTHING = "#3a3e45";

/** Draws the land as on the web; `each` is the world's share of a point. */
function paintGround(
  to: CanvasRenderingContext2D,
  v: MapView,
  have: Tiles,
  dense: number,
  show: MapShow,
): void {
  const { width: w, height: high } = to.canvas;
  const each = v.wide / w;
  const [x0, y0] = [v.x - v.wide / 2, v.y - (high * each) / 2];
  const metre = w / metresAcross(v);
  const place = (one: TileName, x: number, y: number): [number, number] => {
    const n = 2 ** one.z;
    return [((one.x + x) / n - x0) / each, ((one.y + y) / n - y0) / each];
  };
  to.fillStyle = NOTHING;
  to.fillRect(0, 0, w, high);
  to.fillStyle = MAP_COLOURS[0];
  to.fillRect(0, -y0 / each, w, 1 / each);
  const path = (one: TileName, lines: readonly Float32Array[]) => {
    to.beginPath();
    for (const l of lines)
      for (let i = 0; i < l.length; i += 2) {
        const [x, y] = place(one, l[i], l[i + 1]);
        if (i === 0) to.moveTo(x, y);
        else to.lineTo(x, y);
      }
  };
  const all = (layer: string, on: (f: Feature, one: TileName) => void) => {
    for (const { name, tile } of have.tiles) for (const f of tile[layer] ?? []) on(f, name);
  };
  const areas = (layer: string, colour: (f: Feature) => number | undefined) => {
    all(layer, (f, one) => {
      const c = f.kind === 3 ? colour(f) : undefined;
      if (c === undefined) return;
      to.fillStyle = MAP_COLOURS[c];
      path(one, f.lines);
      to.fill("evenodd");
    });
  };
  for (const layer of ["landcover", "landuse"])
    areas(layer, (f) => {
      if (isGreen(layer, f)) return show.green ? GREEN : undefined;
      return show.water && f.is.class === "ice" ? ICE : undefined;
    });
  const water = () => {
    if (show.water) areas("water", (f) => (f.is.brunnel === "tunnel" ? undefined : WATER));
  };
  // The bottom of the sea is seen through it.
  if (show.sea) water();
  for (const { name, at } of have.heights) {
    const shade = shadeOf(at, name, show.sea);
    const [x, y] = place(name, 0, 0);
    const [right, below] = place(name, 1, 1);
    // Whole points, or a line would be left between the tiles.
    const [a, b] = [Math.round(x), Math.round(y)];
    if (shade) to.drawImage(shade, a, b, Math.round(right) - a, Math.round(below) - b);
  }
  if (!show.sea) water();
  for (const [layer, c, shown] of [
    ["waterway", WATER, show.water],
    ["transportation", ROAD, show.roads],
  ] as const)
    all(layer, (f, one) => {
      const wide = shown && widthOf(layer, f);
      if (!wide) return;
      to.strokeStyle = MAP_COLOURS[c];
      to.lineWidth = Math.max(wide.wide * metre, (wide.main ? 1.5 : 0.6) * dense);
      to.lineCap = "round";
      path(one, f.lines);
      to.stroke();
    });
  if (show.buildings) areas("building", () => BUILDING);
}

/** Draws the ground in another projection, from a copy as on the web that is kept for a while. */
class Reshaper {
  private copy: { v: MapView; data: Uint32Array; width: number; height: number } | undefined;
  private readonly canvas = h("canvas");
  /** What the copy shows has changed. */
  changed(): void {
    this.copy = undefined;
  }
  paint(to: CanvasRenderingContext2D, v: MapView, have: Tiles, dense: number, show: MapShow): void {
    const { width: w, height: high } = to.canvas;
    const cover = coverOf(v);
    const fine = (cover.wide / v.wide) * w;
    const c = this.copy;
    const within =
      c !== undefined &&
      c.width / c.v.wide > (Math.min(2048, fine) / cover.wide) * 0.6 &&
      (c.v.wide === 1 || Math.abs(cover.x - c.v.x) + cover.wide / 2 <= c.v.wide / 2 + 1e-9) &&
      Math.abs(cover.y - c.v.y) + (cover.wide * cover.tall) / 2 <= (c.v.wide * c.v.tall) / 2 + 1e-9;
    const copy = within ? c : this.drawn(cover, fine, have, dense, show);
    if (!copy) return;
    this.copy = copy;
    const image = to.createImageData(w, high);
    const out = new Uint32Array(image.data.buffer);
    const find = finder(v.projection ?? "web", v);
    const each = v.wide / w;
    const by = copy.width / copy.v.wide;
    const [left, top] = [copy.v.x - copy.v.wide / 2, copy.v.y - (copy.v.wide * copy.v.tall) / 2];
    const nothing = 0xff453e3a;
    for (let j = 0; j < high; j++)
      for (let i = 0; i < w; i++) {
        const at = find((i + 0.5 - w / 2) * each, (j + 0.5 - high / 2) * each);
        let colour = nothing;
        if (at) {
          let x = Math.floor((at[0] - left) * by);
          if (copy.v.wide === 1) x = ((x % copy.width) + copy.width) % copy.width;
          x = Math.max(0, Math.min(copy.width - 1, x));
          const y = Math.max(0, Math.min(copy.height - 1, Math.floor((at[1] - top) * by)));
          colour = copy.data[y * copy.width + x];
        }
        out[j * w + i] = colour;
      }
    to.putImageData(image, 0, 0);
  }
  /** A little more than is needed, so that not every move draws it again. */
  private drawn(cover: MapView, fine: number, have: Tiles, dense: number, show: MapShow) {
    const wide = Math.min(1, cover.wide * 1.3);
    const [low, high] = [
      Math.max(0, cover.y - (cover.wide * cover.tall * 1.3) / 2),
      Math.min(1, cover.y + (cover.wide * cover.tall * 1.3) / 2),
    ];
    const v: MapView = {
      x: cover.x,
      y: (low + high) / 2,
      wide: wide > 0.85 ? 1 : wide,
      tall: (high - low) / (wide > 0.85 ? 1 : wide),
    };
    const width = Math.round(
      Math.min(2048, 2048 / v.tall, Math.max(64, (fine / cover.wide) * v.wide)),
    );
    const height = Math.max(1, Math.round(width * v.tall));
    Object.assign(this.canvas, { width, height });
    const to = this.canvas.getContext("2d", { willReadFrequently: true });
    if (!to) return undefined;
    paintGround(to, v, have, dense, show);
    const { data } = to.getImageData(0, 0, width, height);
    return { v, data: new Uint32Array(data.buffer), width, height };
  }
}

function paintRoute(
  to: CanvasRenderingContext2D,
  v: MapView,
  route: readonly number[][],
  dense: number,
): void {
  const place = placeOn(v, to.canvas);
  const round = v.projection !== undefined && v.projection !== "web";
  to.beginPath();
  for (const l of route)
    for (const turn of round ? [0] : [-1, 0, 1]) {
      let last: [number, number] | undefined;
      for (let i = 0; i < l.length; i += 2) {
        const at = place(l[i] + turn, l[i + 1]);
        // From one edge of the map to the other is no way.
        const goesOn = last && at && !(round && Math.abs(at[0] - last[0]) > to.canvas.width / 3);
        if (at && goesOn) to.lineTo(...at);
        else if (at) to.moveTo(...at);
        last = at;
      }
    }
  to.lineJoin = "round";
  to.lineCap = "round";
  for (const [colour, wide] of [
    ["#ffffff", 6.5],
    [MAP_COLOURS[ROUTE], 3.5],
  ] as const) {
    to.strokeStyle = colour;
    to.lineWidth = wide * dense;
    to.stroke();
  }
}

function paintNames(to: CanvasRenderingContext2D, v: MapView, have: Tiles, dense: number): void {
  const { width: w, height: high } = to.canvas;
  const on = placeOn(v, to.canvas);
  // As on the web a tile may be seen twice, to the left and to the right of the world.
  const round = v.projection !== undefined && v.projection !== "web";
  const place = (one: TileName, x: number, y: number): [number, number] => {
    const n = 2 ** one.z;
    if (round && (one.y + y) / n > 1) return [-1, -1];
    const at = on((one.x + x) / n, (one.y + y) / n) ?? [-1, -1];
    // Near the rim of the globe names would hang over it.
    const rim = extentOf("globe").wide / 2 / (v.wide / w);
    if (v.projection === "globe" && Math.hypot(at[0] - w / 2, at[1] - high / 2) > rim * 0.82)
      return [-1, -1];
    return at;
  };
  const all = (layer: string, act: (f: Feature, one: TileName) => void) => {
    for (const { name, tile } of have.tiles) for (const f of tile[layer] ?? []) act(f, name);
  };
  // Names, the important ones first, and none over another.
  const names: {
    say: string;
    x: number;
    y: number;
    size: number;
    bold: boolean;
    rank: number;
    turn: number;
  }[] = [];
  const named = (f: Feature) => String(f.is[`name:${language}`] ?? f.is.name ?? "");
  const ranks: Record<string, number> = { country: 0, state: 1, city: 2, town: 3, village: 4 };
  const point = (f: Feature, one: TileName, rank: number, size: number, before = "") => {
    const say = named(f);
    if (!say || f.kind !== 1) return;
    const [x, y] = place(one, f.lines[0][0], f.lines[0][1]);
    names.push({ say: before + say, x, y, size, bold: rank < 3, rank, turn: 0 });
  };
  const km = metresAcross(v) / 1000;
  const far = km > 9000;
  all("place", (f, one) => {
    const kind = String(f.is.class);
    // Of a continent the countries are enough, or the names of their parts lie over them.
    const rank = far && kind === "state" ? 99 : (ranks[kind] ?? (km < 25 ? 6 : 99));
    if (rank < 99) point(f, one, rank + Number(f.is.rank ?? 50) / 100, rank < 3 ? 14 : 12);
  });
  all("mountain_peak", (f, one) => {
    point(f, one, 3 + Number(f.is.rank ?? 50) / 100, 12, "▲ ");
  });
  all("water_name", (f, one) => {
    point(f, one, 5, 12);
  });
  if (km < 3)
    all("transportation_name", (f, one) => {
      const say = named(f);
      const l = f.lines.reduce((a, b) => (b.length > a.length ? b : a), f.lines[0]);
      if (!say || f.kind !== 2 || l.length < 4) return;
      const m = Math.floor(l.length / 4) * 2;
      const [ax, ay] = place(one, l[Math.max(0, m - 2)], l[Math.max(1, m - 1)]);
      const [bx, by] = place(one, l[Math.min(l.length - 2, m)], l[Math.min(l.length - 1, m + 1)]);
      let turn = Math.atan2(by - ay, bx - ax);
      if (Math.abs(turn) > Math.PI / 2) turn += Math.PI;
      names.push({ say, x: (ax + bx) / 2, y: (ay + by) / 2, size: 11, bold: false, rank: 8, turn });
    });
  names.sort((a, b) => a.rank - b.rank);
  const taken: { x: number; y: number; w: number; h: number; say: string }[] = [];
  Object.assign(to, { textAlign: "center", textBaseline: "middle", lineJoin: "round" });
  for (const { say, x, y, size, bold, turn } of names) {
    if (x < 0 || y < 0 || x > w || y > high) continue;
    to.font = `${bold ? 600 : 400} ${size * dense}px system-ui, sans-serif`;
    const long = to.measureText(say).width;
    const box = {
      ...{ x, y, say },
      w: Math.abs(Math.cos(turn)) * long + 16 * dense,
      h: Math.abs(Math.sin(turn)) * long + 18 * dense,
    };
    const over = (o: typeof box) =>
      (Math.abs(o.x - x) < (o.w + box.w) / 2 && Math.abs(o.y - y) < (o.h + box.h) / 2) ||
      (o.say === say && Math.hypot(o.x - x, o.y - y) < 250 * dense);
    if (taken.some(over)) continue;
    taken.push(box);
    to.save();
    to.translate(x, y);
    to.rotate(turn);
    to.lineWidth = 3 * dense;
    to.strokeStyle = "#ffffffd9";
    to.strokeText(say, 0, 0);
    to.fillStyle = "#14161a";
    to.fillText(say, 0, 0);
    to.restore();
  }
}

/** From here on, in m across, a flat map of the round world shows; below, all look alike. */
const BROAD = 2.5e6;
const WAYS = [
  ["web", "way-web", () => "Mercator", () => t("As on the web; large in the north and south")],
  ["equal", "way-equal", () => "Equal Earth", () => t("All lands in their true size")],
  ["plate", "way-plate", () => "Plate carrée", () => t("A full rectangle")],
  ["globe", "way-globe", () => t("Globe"), () => t("One side of the earth, as from space")],
  ["ball", "way-ball", () => t("Ball"), () => t("All around, printed as two halves")],
] as const;
type Way = (typeof WAYS)[number][0];

export interface ChosenMap {
  ball: boolean;
  name: string;
  piece: MapPiece;
  /** Roofs were wanted, but could not be had. */
  flat: boolean;
  about: RouteAbout | null;
}

/**
 * Lets somebody choose a piece of the world for a print `mm` wide, or a ball `across` mm wide;
 * `last` is the present one.
 */
export function askMap(
  { mm, across }: { mm: number; across: number },
  last?: { name: string; map: MapOrigin; ball: boolean },
  gpx?: Route,
): Promise<ChosenMap | undefined> {
  const canvas = h("canvas", { tabindex: 0, role: "application", "aria-label": t("Map") });
  const field = h("input", {
    ...{ type: "search", enterkeyhint: "search", autocomplete: "off", spellcheck: "false" },
    ...{ placeholder: t("Town, mountain, address…"), "aria-label": t("Search for a place") },
  });
  const list = h("div", { class: "places", hidden: true });
  const size = h("output", { dir: "ltr" });
  const scale = h("span", { class: "scale", dir: "ltr", "aria-hidden": "true" });
  const notice = h("div", { class: "notice", role: "status", hidden: true });
  const frame = h("div", { class: "frame", "aria-hidden": "true" });
  const bar = h("div", { class: "loading", "aria-hidden": "true" });
  let name = last?.name ?? t("Map");
  /** What is printed. The map around it is only to find one's way. */
  let v: MapView = last?.map
    ? {
        ...{ x: last.map.x, y: last.map.y, wide: last.map.wide, tall: last.map.tall },
        projection: last.map.projection,
      }
    : { ...spotOf(8.7095, 49.4125), wide: 2.2 * KM, tall: 1, projection: "web" };
  /** How the world is laid flat where that can be seen. */
  let laid: Way = last?.ball ? "ball" : isWhole(v) || last ? (v.projection ?? "web") : "equal";
  // From near by all look like the web's: that says nothing about what is wanted from afar.
  if (last && laid === "web" && metresAcross(v) < BROAD) laid = "equal";
  /** The frame that was chosen; the world's own is taken where all of it is seen. */
  let format: number = FRAMES.reduce(
    (a, [f]) => (Math.abs(f - v.tall) < Math.abs(a - v.tall) ? f : a),
    1,
  );
  /** Makes the view one that there is. */
  function settle(): void {
    const long = metresAcross(v);
    const want: Projection =
      laid === "ball" ? "globe" : laid !== "web" && long >= BROAD ? laid : "web";
    if (want !== (v.projection ?? "web")) {
      v = { ...v, projection: want };
      v.wide = long / metresAcross({ ...v, wide: 1 });
    }
    const all = extentOf(want);
    v.wide = laid === "ball" ? all.wide : Math.min(all.wide, Math.max(NEAREST, v.wide));
    // From farthest away all of the world is in the frame, whatever format was chosen.
    v.tall = v.wide >= all.wide * 0.999 ? all.high / all.wide : Math.min(format, all.high / v.wide);
    v.x -= Math.floor(v.x);
    v.y = held(want, v.y, v.wide * v.tall);
  }
  settle();
  /** The place that gave the name; far from it, the name is no longer right. */
  let home = { x: v.x, y: v.y };
  const show: MapShow = { ...(last?.map.show ?? MAP_SHOW) };
  let route: number[][] = last?.map.route ?? [];
  /** What the file of the route says about it; a map that is opened again has only its line. */
  let about: Omit<RouteAbout, "titled"> | undefined = last?.map.about ?? undefined;
  let titled = last?.map.about?.titled ?? false;
  let making = false;
  let closed = false;

  /** The frame as large as it fits, in points of the page. */
  function framed(): { w: number; h: number } {
    const [w, high] = [canvas.clientWidth, canvas.clientHeight];
    const wide = Math.max(40, Math.min(w - 32, (high - 32) / v.tall));
    return { w: wide, h: wide * v.tall };
  }
  /** Everything that is seen, with the frame in its middle. */
  const seen = (): MapView => {
    const wide = (v.wide * canvas.clientWidth) / framed().w;
    const tall = canvas.clientHeight / Math.max(1, canvas.clientWidth);
    return { x: v.x, y: v.y, wide, tall, projection: v.projection };
  };

  /** Whether the notice is about tiles that are missing; only then do tiles take it away. */
  let missing = false;
  function say(text: string, again?: () => void, glyph?: "offline" | "warning"): void {
    missing = false;
    notice.hidden = text === "";
    notice.replaceChildren(
      ...(glyph ? [icon(glyph)] : []),
      h("span", {}, text),
      ...(again ? [does("reset", t("Try again"), again)] : []),
    );
  }

  const reshaper = new Reshaper();
  let asked = 0;
  const have: Tiles = { tiles: [], heights: [] };
  let waiting = false;
  /** Draws at most once for each picture of the screen. */
  function paint(): void {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      if (closed || canvas.clientWidth === 0) return;
      const dense = Math.min(2, devicePixelRatio);
      const [w, high] = [canvas.clientWidth, canvas.clientHeight].map((c) => Math.round(c * dense));
      if (canvas.width !== w || canvas.height !== high)
        Object.assign(canvas, { width: w, height: high });
      const to = canvas.getContext("2d");
      const s = seen();
      if (to) {
        if (s.projection === "web") paintGround(to, s, have, dense, show);
        else reshaper.paint(to, s, have, dense, show);
        paintRoute(to, s, route, dense);
        paintNames(to, s, have, dense);
      }
      const f = framed();
      const round = v.projection === "globe" && isWhole(v);
      Object.assign(frame.style, {
        ...{ width: `${f.w}px`, height: `${f.h}px`, borderRadius: round ? "50%" : "0" },
      });
      const m = metresAcross(v);
      const says =
        laid === "ball"
          ? `Ø ${length(m)} → Ø ${printed(across)}`
          : `${length(m)} × ${length(m * v.tall)} → ${sizes([mm, Math.round(mm * v.tall)])}`;
      // It takes another line only at the arrow.
      size.textContent = says.replaceAll(" ", "\u00a0").replace("\u00a0→", " →");
      const point = m / f.w;
      const most = 10 ** Math.floor(Math.log10(point * 120));
      const bar = [5, 2, 1].find((k) => k * most <= point * 120) ?? 1;
      scale.textContent = length(bar * most);
      scale.style.width = `${(bar * most) / point}px`;
    });
  }
  async function draw(): Promise<void> {
    const turn = ++asked;
    paint();
    const s = coverOf(seen());
    const names = tilesFor(s, s.wide > FAR ? 6 : 3, 14);
    const drawings = drawn(seen(), 3);
    const failed: unknown[] = [];
    // What was drawn before stays until the new is there; at a new place there is nothing yet,
    // and each tile shows as it comes.
    const empty = !have.tiles.some(({ name: { z, x, y } }) => {
      const n = 2 ** z;
      return (
        Math.abs((x + 0.5) / n - s.x) < (s.wide + 1 / n) / 2 &&
        Math.abs((y + 0.5) / n - s.y) < (s.wide * s.tall + 1 / n) / 2
      );
    });
    const fresh: Tiles = { tiles: [], heights: [] };
    const done = () => {
      if (turn !== asked) return;
      have.tiles = fresh.tiles;
      have.heights = fresh.heights;
      reshaper.changed();
      offer();
      paint();
    };
    bar.classList.add("on");
    await Promise.all([
      ...drawings.map(async (one) => {
        try {
          fresh.tiles.push({ name: one, tile: await vectors(one) });
          if (empty) done();
        } catch (e) {
          failed.push(e);
        }
      }),
      ...names.map(async (one) => {
        try {
          fresh.heights.push({ name: one, at: await heights(one) });
          if (empty) done();
        } catch (e) {
          failed.push(e);
        }
      }),
    ]);
    if (turn !== asked) return;
    bar.classList.remove("on");
    if (fresh.tiles.length > 0 || empty) done();
    if (failed.length > 0) {
      unreachable(() => void draw());
      missing = true;
    } else if (missing) say("");
  }
  const unreachable = (again: () => void) => {
    say(
      navigator.onLine ? t("The map cannot be loaded.") : t("No connection"),
      () => {
        say("");
        again();
      },
      "offline",
    );
  };

  let later = 0;
  interface Move {
    x?: number;
    y?: number;
    wide?: number;
    /** By how much the middle moves on the map. */
    by?: [number, number];
  }
  const look = (next: Move, at = 0) => {
    if (making) return;
    // Whoever goes on has read what was said.
    if (!missing && !notice.hidden) say("");
    const to = next.by && finder(v.projection ?? "web", v)(...next.by);
    v = {
      ...v,
      x: next.x ?? to?.[0] ?? v.x,
      y: next.y ?? to?.[1] ?? v.y,
      wide: next.wide ?? v.wide,
    };
    settle();
    press();
    paint();
    clearTimeout(later);
    later = window.setTimeout(() => void draw(), at);
  };
  /** Nearer or farther, with the place at a point of the page kept where it is. */
  const zoom = (by: number, e?: { clientX: number; clientY: number }) => {
    // All of it is printed.
    if (laid === "ball") return;
    const box = canvas.getBoundingClientRect();
    const [cx, cy] = e
      ? [e.clientX - box.x - box.width / 2, e.clientY - box.y - box.height / 2]
      : [0, 0];
    const most = extentOf(v.projection ?? "web").wide;
    const wide = Math.min(most, Math.max(NEAREST, v.wide * by));
    const less = (v.wide - wide) / framed().w;
    look({ wide, by: [cx * less, cy * less] }, 120);
  };

  // ---- The hand on the map
  const down = new Map<number, { clientX: number; clientY: number }>();
  let tapped = { at: 0, clientX: 0, clientY: 0 };
  let moved = 0;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    moved = down.size > 1 ? 99 : 0;
    list.hidden = true;
    ways.hidden = true;
  });
  canvas.addEventListener("pointermove", (e) => {
    const from = down.get(e.pointerId);
    if (!from) return;
    const to = { clientX: e.clientX, clientY: e.clientY };
    const other = [...down].find(([id]) => id !== e.pointerId)?.[1];
    const each = v.wide / framed().w / (other ? 2 : 1);
    moved += Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY);
    look(
      {
        by: [-(to.clientX - from.clientX) * each, -(to.clientY - from.clientY) * each],
      },
      120,
    );
    if (other) {
      const far = (p: typeof to) =>
        Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
      if (far(to) > 10)
        zoom(far(from) / far(to), {
          clientX: (to.clientX + other.clientX) / 2,
          clientY: (to.clientY + other.clientY) / 2,
        });
    }
    down.set(e.pointerId, to);
  });
  for (const end of ["pointerup", "pointercancel"] as const)
    canvas.addEventListener(end, (e) => {
      down.delete(e.pointerId);
      if (end !== "pointerup" || moved > 8 || down.size > 0) return;
      const now = { at: performance.now(), clientX: e.clientX, clientY: e.clientY };
      const twice =
        now.at - tapped.at < 350 &&
        Math.hypot(now.clientX - tapped.clientX, now.clientY - tapped.clientY) < 25;
      if (twice) zoom(0.5, e);
      tapped = twice ? { ...now, at: 0 } : now;
    });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom(2 ** (Math.max(-100, Math.min(100, e.deltaY)) / 250), e);
    },
    { passive: false },
  );
  canvas.addEventListener("keydown", (e) => {
    const ways: Record<string, [number, number]> = {
      ArrowLeft: [-0.1, 0],
      ArrowRight: [0.1, 0],
      ArrowUp: [0, -0.1],
      ArrowDown: [0, 0.1],
    };
    const way = ways[e.key] as [number, number] | undefined;
    if (way) look({ by: [way[0] * v.wide, way[1] * v.wide] }, 120);
    else if (e.key === "+" || e.key === "=") zoom(0.7);
    else if (e.key === "-") zoom(1 / 0.7);
    else return;
    e.preventDefault();
  });

  // ---- Looking for a place
  const goTo = (to: { x: number; y: number }, wide: number, called: string) => {
    name = called.slice(0, NAME_GIVEN);
    home = to;
    list.hidden = true;
    say("");
    // What is said about its width is meant for the web's map.
    if (laid !== "ball") v = { ...v, projection: "web" };
    look({ ...to, wide });
    canvas.focus();
  };
  let searches = 0;
  async function search(): Promise<void> {
    const q = field.value.trim().slice(0, 200);
    const turn = ++searches;
    list.hidden = true;
    say("");
    if (!q) return;
    const at = placeIn(q);
    if (at) {
      goTo({ x: at.x, y: at.y }, at.wide ?? 2 * KM, t("Map"));
      return;
    }
    // An address of the web is nobody's business but the user's.
    if (/^[a-z]+:|^[\w.-]+\.[a-z]{2,}\//i.test(q)) {
      say(
        t("There is no place in this link. Open it, and copy the long address."),
        undefined,
        "warning",
      );
      return;
    }
    const lang = ["de", "en", "fr"].includes(language) ? { lang: language } : undefined;
    bar.classList.add("on");
    try {
      const { features } = await once(
        `${PLACES}?${new URLSearchParams({ q, limit: "15", ...lang }).toString()}`,
        (r) => r.json() as Promise<{ features: Found[] }>,
      );
      if (turn !== searches || closed) return;
      const all = placesOf(features, q);
      if (all.length === 0) {
        say(t("Nothing was found."));
        return;
      }
      list.replaceChildren(
        ...all.map((p) =>
          button(
            h(
              "span",
              {},
              icon(p.glyph),
              h("span", {}, h("b", {}, p.name), h("small", {}, p.where)),
            ),
            () => {
              goTo(spotOf(p.lon, p.lat), p.wide, p.name);
            },
          ),
        ),
      );
      list.hidden = false;
    } catch {
      if (turn === searches) unreachable(() => void search());
    } finally {
      if (turn === searches) bar.classList.remove("on");
    }
  }
  const form = h("form", { class: "search", role: "search" }, icon("search"), field);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void search();
  });
  field.addEventListener("input", () => {
    list.hidden = true;
  });
  // The arrow keys go from the field into the list and through it.
  const steps = (e: KeyboardEvent) => {
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by === 0 || list.hidden) return;
    const all = [field, ...list.querySelectorAll("button")];
    const next = all[all.indexOf(document.activeElement as HTMLButtonElement) + by] as
      HTMLElement | undefined;
    next?.focus();
    e.preventDefault();
  };
  form.addEventListener("keydown", steps);
  list.addEventListener("keydown", steps);

  const here = does("here", t("My location"), () => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!closed) goTo(spotOf(coords.longitude, coords.latitude), 2 * KM, t("Map"));
      },
      () => {
        say(t("Your location is not known."), undefined, "warning");
      },
      { timeout: 10_000 },
    );
  });

  // ---- The frame
  const formats = FRAMES.map(([tall, glyph, called]) => {
    const b = does(glyph, called(), () => {
      if (making) return;
      if (b.ariaDisabled === "true") {
        say(t("The whole world is in the frame."));
        return;
      }
      format = tall;
      look({});
    });
    return { tall, b };
  });
  const ways = h("div", { class: "ways", hidden: true, role: "group" });
  const wayButton = does("way-web", t("How the world is laid flat"), () => {
    if (making) return;
    ways.hidden = !ways.hidden;
    list.hidden = true;
    if (!ways.hidden) ways.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  });
  wayButton.ariaHasPopup = "true";
  const layings = WAYS.map(([way, glyph, called, what]) => {
    const inside = h("span", {}, h("b", {}, called()), h("small", {}, what()));
    const b = button(h("span", {}, icon(glyph), inside), () => {
      ways.hidden = true;
      if (way === laid && (way === "web" || v.projection !== "web")) return;
      // From near by nothing would change: whoever wants a globe wants all of it.
      const all = isWhole(v) || (way !== "web" && metresAcross(v) < BROAD);
      laid = way;
      if (all) {
        const projection = way === "ball" ? "globe" : way;
        v = { ...v, projection, wide: extentOf(projection).wide };
      }
      look({});
      wayButton.focus();
    });
    return { way, glyph, b };
  });
  ways.append(...layings.map((l) => l.b));
  // ---- What is printed
  const kinds = (
    [
      ["green", "tree", t("Green")],
      ["water", "water", t("Water")],
      ["roads", "road", t("Roads")],
      ["buildings", "town", t("Buildings")],
      ["roofs", "house", t("Roof shapes")],
      ["sea", "seafloor", t("Sea floor")],
    ] as const
  ).map(([kind, glyph, called]) => {
    const b = does(glyph, called, () => {
      if (making) return;
      if (b.ariaDisabled === "true") {
        say(b.title);
        return;
      }
      show[kind] = !show[kind];
      // On a phone nothing else says what the picture on the button means.
      say(
        kind === "roofs" && show.roofs ? `${called}: ${t("They come with the relief.")}` : called,
      );
      reshaper.changed();
      offer();
      paint();
    });
    return { kind, called, b };
  });
  /** What there is none of cannot be chosen, but stays as it was for the next place. */
  function offer(): void {
    const some = (layer: string, is: (f: Feature) => boolean) =>
      have.tiles.some(({ tile }) => (tile[layer] ?? []).some(is));
    // The print is made of finer tiles than what is seen here; these begin with such things.
    const finest = drawn(v, 4)[0].z;
    const there: Record<keyof MapShow, boolean> = {
      green: finest >= 7,
      water:
        some("water", () => true) ||
        some("waterway", () => true) ||
        some("landcover", (f) => f.is.class === "ice"),
      roads: finest >= 5,
      buildings: finest >= 13,
      roofs: finest >= 13 && show.buildings && metresAcross(v) <= ROOFS_TO,
      sea: some("water", isSea),
    };
    for (const { kind, called, b } of kinds) {
      const here = have.tiles.length === 0 || there[kind];
      b.ariaPressed = String(show[kind] && here);
      b.ariaDisabled = String(!here);
      const why =
        kind !== "roofs"
          ? t("There is none here.")
          : metresAcross(v) > ROOFS_TO
            ? t("Only for a piece of up to {0}.", length(ROOFS_TO))
            : t("Switch on “{0}” first.", t("Buildings"));
      b.title = here ? called : `${called}: ${why}`;
    }
  }
  const toRoute = t("Route from a GPX or KML file…");
  const way = does("route", toRoute, () => {
    if (making) return;
    if (route.length > 0) {
      route = [];
      about = undefined;
      press();
      paint();
      return;
    }
    // Android knows no GPX files and would grey them out.
    void openFile("").then(async (file) => {
      if (!file || closed) return;
      const found = await routeFrom(file);
      if (found) follow(found);
      else say(t("There is no route in this file."), undefined, "warning");
    });
  });
  const titling = t("Title with the facts of the route");
  const title = does("text", titling, () => {
    if (making) return;
    if (title.ariaDisabled === "true") {
      say(title.title);
      return;
    }
    titled = !titled;
    say(title.title);
    press();
  });
  const follow = ({ name: called, lines, metres, climb, when }: Route) => {
    route = lines;
    about = { name: called, metres, climb, when };
    press();
    const { x, y, wide } = viewOf(route, format);
    goTo({ x, y }, wide, called || t("Route"));
  };
  const press = () => {
    const name = route.length > 0 ? t("Remove the route") : toRoute;
    way.setAttribute("aria-label", name);
    way.title = name;
    way.ariaPressed = String(route.length > 0);
    const why =
      laid === "ball"
        ? t("A ball has no flat side for texts and pictures.")
        : about
          ? undefined
          : t("Open the file of the route again for this.");
    title.hidden = route.length === 0;
    title.ariaPressed = String(titled && !why);
    title.ariaDisabled = String(why !== undefined);
    title.title = why ? `${titling}: ${why}` : titling;
    const whole = isWhole(v);
    for (const { tall, b } of formats) {
      b.ariaPressed = String(tall === format && !whole);
      b.ariaDisabled = String(whole);
    }
    const now = laid === "ball" ? "ball" : (v.projection ?? "web");
    for (const { way, glyph, b } of layings) {
      b.ariaPressed = String(way === now);
      if (way === now) wayButton.replaceChildren(icon(glyph));
    }
    for (const b of [nearer, farther]) b.ariaDisabled = String(laid === "ball");
  };
  const nearer = does("plus", t("Zoom in"), () => {
    if (laid === "ball") say(t("The whole world is in the frame."));
    else zoom(0.5);
  });
  const farther = does("minus", t("Zoom out"), () => {
    if (laid === "ball") say(t("The whole world is in the frame."));
    else zoom(2);
  });
  press();
  offer();

  const dialog = h("dialog", { id: "map", "aria-label": t("Map") });
  return new Promise((done) => {
    let out: ChosenMap | undefined;
    const take = button(t("Make a relief"), () => void make(), { class: "main" });
    async function make(): Promise<void> {
      if (making) return;
      making = true;
      dialog.classList.add("making");
      take.setAttribute("aria-disabled", "true");
      say("");
      bar.classList.add("on");
      try {
        const ball = laid === "ball";
        const all: MapView = { x: v.x, y: 0.5, wide: 1, tall: 0.5, projection: "plate" };
        const { piece, flat } = ball
          ? await pieceOf(all, across * Math.PI, show, route, 4)
          : await pieceOf(v, mm, show, route);
        const strayed = Math.hypot(v.x - home.x, v.y - home.y) > v.wide;
        out = {
          ...{ name: isWhole(v) ? t("World") : strayed ? t("Map") : name, piece, ball },
          ...{ flat, about: about && route.length > 0 ? { ...about, titled } : null },
        };
        if (!closed) dialog.close();
        else out = undefined;
      } catch {
        unreachable(() => void make());
      } finally {
        making = false;
        dialog.classList.remove("making");
        bar.classList.remove("on");
        take.removeAttribute("aria-disabled");
      }
    }
    dialog.append(
      h(
        "div",
        { class: "head" },
        form,
        does("cross", t("Close"), () => {
          dialog.close();
        }),
      ),
      h(
        "div",
        { class: "sheet" },
        canvas,
        frame,
        bar,
        list,
        ways,
        notice,
        h(
          "div",
          { class: "near panel" },
          ...("geolocation" in navigator ? [here] : []),
          nearer,
          farther,
        ),
        scale,
      ),
      h(
        "p",
        { class: "credit" },
        icon("globe"),
        h("span", {}, t("The map and the search come from the internet."), " ", credits()),
      ),
      h(
        "div",
        { class: "foot" },
        h(
          "div",
          { class: "formats", role: "group", "aria-label": t("Format") },
          ...formats.map((f) => f.b),
          wayButton,
        ),
        size,
        h(
          "div",
          { class: "formats", role: "group", "aria-label": t("What is printed") },
          ...kinds.map((k) => k.b),
          way,
          title,
        ),
        take,
      ),
    );
    const again = () => void draw();
    const resized = new ResizeObserver(again);
    dialog.addEventListener("keydown", (e) => {
      // Escape first closes the list.
      if (e.key !== "Escape" || (list.hidden && ways.hidden)) return;
      e.preventDefault();
      (list.hidden ? wayButton : field).focus();
      list.hidden = true;
      ways.hidden = true;
    });
    dialog.addEventListener("close", () => {
      closed = true;
      clearTimeout(later);
      resized.disconnect();
      removeEventListener("online", again);
      dialog.remove();
      done(out);
    });
    addEventListener("online", again);
    document.body.append(dialog);
    dialog.showModal();
    // On a phone the keyboard would cover the map at once.
    if (matchMedia("(pointer: coarse)").matches) canvas.focus();
    resized.observe(canvas);
    if (gpx) follow(gpx);
  });
}

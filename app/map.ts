// Choosing a piece of the map. Only this loads anything from elsewhere, and only once
// somebody asks for it.
import { MAP_SHOW, type MapOrigin, type MapShow } from "../engine/design.ts";
import {
  BUILDING,
  drawMap,
  GREEN,
  ICE,
  isGreen,
  isSea,
  MAP_COLOURS,
  MAP_LAYERS,
  metresAcross,
  placeIn,
  readTile,
  ROAD,
  ROUTE,
  routeIn,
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
import { grid, type Grid } from "../engine/raster.ts";
import { button, h } from "../kit/ui/dom.ts";
import { openFile } from "../kit/ui/files.ts";
import { does, icon } from "./icons.ts";
import { language, t } from "./lang.ts";

const TILES = "https://tiles.openfreemap.org/planet";
const HEIGHTS = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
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
/** Loads once; what failed may be tried again. */
function once<T>(url: string, read: (r: Response) => Promise<T>): Promise<T> {
  let found = loaded.get(url) as Promise<T> | undefined;
  if (!found) {
    found = fetch(url, { referrerPolicy: "no-referrer", credentials: "omit" }).then((r) => {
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
const heights = ({ z, x, y }: TileName): Promise<Grid> =>
  once(`${HEIGHTS}/${z}/${around(x, z)}/${y}.png`, async (r) => {
    // Its colours are numbers: nothing may adapt them to the screen.
    const image = await createImageBitmap(await r.blob(), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const { width, height } = image;
    const to = h("canvas", { width, height }).getContext("2d", { willReadFrequently: true });
    if (!to) throw new Error("no canvas");
    to.drawImage(image, 0, 0);
    const { data } = to.getImageData(0, 0, width, height);
    const out = grid(width, height);
    for (let i = 0; i < out.at.length; i++)
      out.at[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768;
    return out;
  });

/** Tiles of the whole world hold every name in it and are large: few of them do. */
const FAR = 0.2;
const drawn = (v: MapView, most: number) => tilesFor(v, v.wide > FAR ? 2 : most, 14);
/** The tiles for the print. */
async function pieceOf(
  v: MapView,
  mm: number,
  show: MapShow,
  route: number[][],
): Promise<MapPiece> {
  const names = tilesFor(v, 4, 14);
  const [tiles, high] = await Promise.all([
    Promise.all(drawn(v, 4).map(async (name) => ({ name, tile: await vectors(name) }))),
    Promise.all(names.map(async (name) => ({ name, at: await heights(name) }))),
  ]);
  return drawMap(v, { tiles, heights: high }, 1100, mm, show, route);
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
/** How many km are shown of a place when its size is not known, at least and at most. */
const SHOWN = {
  peak: [8, 8],
  water: [2, 40],
  road: [1, 3],
  town: [1.5, 5],
  house: [0.8, 3],
} as const;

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
    const long = e ? Math.abs(e[2] - e[0]) * 111 * Math.cos((lat * Math.PI) / 180) * 1.1 : least;
    const km =
      e || glyph === "peak" ? Math.min(most, Math.max(least, long)) : glyph === "town" ? 3 : 1;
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
const NEAREST = 0.4 * KM;
const length = (m: number): string => {
  const [v, unit] = m < 1000 ? [m, "m"] : [m / 1000, "km"];
  return `${new Intl.NumberFormat(language, { maximumSignificantDigits: v < 100 ? 2 : 3 }).format(v)} ${unit}`;
};

interface Tiles {
  tiles: { name: TileName; tile: VectorTile }[];
  heights: { name: TileName; at: Grid }[];
}

/** Draws what lies around the frame; `each` is the world's share of a point. */
function paintMap(
  to: CanvasRenderingContext2D,
  v: MapView,
  have: Tiles,
  dense: number,
  show: MapShow,
  route: readonly number[][],
): void {
  const { width: w, height: high } = to.canvas;
  const each = v.wide / w;
  const [x0, y0] = [v.x - v.wide / 2, v.y - (high * each) / 2];
  const metre = w / metresAcross(v);
  const place = (one: TileName, x: number, y: number): [number, number] => {
    const n = 2 ** one.z;
    return [((one.x + x) / n - x0) / each, ((one.y + y) / n - y0) / each];
  };
  // Beyond the poles there is nothing.
  to.fillStyle = "#3a3e45";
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
  to.beginPath();
  for (const l of route)
    for (const turn of [-1, 0, 1])
      for (let i = 0; i < l.length; i += 2) {
        const [x, y] = [(l[i] + turn - x0) / each, (l[i + 1] - y0) / each];
        if (i === 0) to.moveTo(x, y);
        else to.lineTo(x, y);
      }
  to.lineJoin = "round";
  for (const [colour, wide] of [
    ["#ffffff", 6.5],
    [MAP_COLOURS[ROUTE], 3.5],
  ] as const) {
    to.strokeStyle = colour;
    to.lineWidth = wide * dense;
    to.stroke();
  }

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
  all("place", (f, one) => {
    const kind = String(f.is.class);
    const rank = ranks[kind] ?? (km < 25 ? 6 : 99);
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

export interface ChosenMap {
  name: string;
  piece: MapPiece;
}

/** Lets somebody choose a piece of the world for a print `mm` wide; `last` is the present one. */
export function askMap(
  mm: number,
  last?: { name: string; map: MapOrigin },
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
  let v: MapView = last?.map ?? { ...spotOf(8.7095, 49.4125), wide: 2.2 * KM, tall: 1 };
  v = {
    ...v,
    tall: FRAMES.reduce((a, [f]) => (Math.abs(f - v.tall) < Math.abs(a - v.tall) ? f : a), 1),
  };
  /** The place that gave the name; far from it, the name is no longer right. */
  let home = { x: v.x, y: v.y };
  const show: MapShow = { ...(last?.map.show ?? MAP_SHOW) };
  let route: number[][] = last?.map.route ?? [];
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
    return { x: v.x, y: v.y, wide, tall: canvas.clientHeight / Math.max(1, canvas.clientWidth) };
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
      if (to) paintMap(to, seen(), have, dense, show, route);
      const f = framed();
      Object.assign(frame.style, { width: `${f.w}px`, height: `${f.h}px` });
      const m = metresAcross(v);
      size.textContent = `${length(m)} × ${length(m * v.tall)} → ${mm} × ${Math.round(mm * v.tall)} mm`;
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
    const names = tilesFor(seen(), v.wide > FAR ? 6 : 3, 14);
    const drawings = drawn(seen(), 3);
    const failed: unknown[] = [];
    // What was drawn before stays until the new is there; at a new place there is nothing yet,
    // and each tile shows as it comes.
    const s = seen();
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

  /** All the world, once around and from pole to pole. */
  const farthest = () => Math.min(1, 1 / v.tall);
  let later = 0;
  const look = (next: Partial<MapView>, at = 0) => {
    if (making) return;
    // Whoever goes on has read what was said.
    if (!missing && !notice.hidden) say("");
    v = { ...v, ...next };
    v.wide = Math.min(farthest(), Math.max(NEAREST, v.wide));
    v.x -= Math.floor(v.x);
    // The frame stays between the poles.
    const half = (v.wide * v.tall) / 2;
    v.y = Math.min(1 - half, Math.max(half, v.y));
    paint();
    clearTimeout(later);
    later = window.setTimeout(() => void draw(), at);
  };
  /** Nearer or farther, with the place at a point of the page kept where it is. */
  const zoom = (by: number, e?: { clientX: number; clientY: number }) => {
    const box = canvas.getBoundingClientRect();
    const [cx, cy] = e
      ? [e.clientX - box.x - box.width / 2, e.clientY - box.y - box.height / 2]
      : [0, 0];
    const wide = Math.min(farthest(), Math.max(NEAREST, v.wide * by));
    const less = (v.wide - wide) / framed().w;
    look({ wide, x: v.x + cx * less, y: v.y + cy * less }, 120);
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
        x: v.x - (to.clientX - from.clientX) * each,
        y: v.y - (to.clientY - from.clientY) * each,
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
    if (way) look({ x: v.x + way[0] * v.wide, y: v.y + way[1] * v.wide }, 120);
    else if (e.key === "+" || e.key === "=") zoom(0.7);
    else if (e.key === "-") zoom(1 / 0.7);
    else return;
    e.preventDefault();
  });

  // ---- Looking for a place
  const goTo = (to: { x: number; y: number }, wide: number, called: string) => {
    name = called.slice(0, 60);
    home = to;
    list.hidden = true;
    say("");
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
      v = { ...v, tall };
      press();
      look({});
    });
    return { tall, b };
  });
  // ---- What is printed
  const kinds = (
    [
      ["green", "tree", t("Green")],
      ["water", "water", t("Water")],
      ["roads", "road", t("Roads")],
      ["buildings", "town", t("Buildings")],
      ["sea", "seafloor", t("Sea floor")],
    ] as const
  ).map(([kind, glyph, called]) => {
    const b = does(glyph, called, () => {
      if (making) return;
      if (b.ariaDisabled === "true") {
        say(`${called}: ${t("There is none here.")}`);
        return;
      }
      show[kind] = !show[kind];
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
      sea: some("water", isSea),
    };
    for (const { kind, called, b } of kinds) {
      const here = have.tiles.length === 0 || there[kind];
      b.ariaPressed = String(show[kind] && here);
      b.ariaDisabled = String(!here);
      b.title = here ? called : `${called}: ${t("There is none here.")}`;
    }
  }
  const way = does("route", t("Route from a GPX file…"), () => {
    if (making) return;
    if (route.length > 0) {
      route = [];
      press();
      paint();
      return;
    }
    // Android knows no GPX files and would grey them out.
    void openFile("").then(async (file) => {
      if (!file || closed) return;
      const found = file.size < 60e6 ? routeIn(await file.text()) : undefined;
      if (found) follow(found, file.name.replace(/\.[^.]+$/, ""));
      else say(t("There is no route in this file."), undefined, "warning");
    });
  });
  const follow = (found: Route, called: string) => {
    route = found.lines;
    press();
    const { x, y, wide } = viewOf(route, v.tall);
    goTo({ x, y }, wide, found.name || called || t("Route"));
  };
  const press = () => {
    const name = route.length > 0 ? t("Remove the route") : t("Route from a GPX file…");
    way.setAttribute("aria-label", name);
    way.title = name;
    way.ariaPressed = String(route.length > 0);
    for (const { tall, b } of formats) b.setAttribute("aria-pressed", String(tall === v.tall));
  };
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
        const piece = await pieceOf(v, mm, show, route);
        const strayed = Math.hypot(v.x - home.x, v.y - home.y) > v.wide;
        out = { name: strayed ? t("Map") : name, piece };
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
        notice,
        h(
          "div",
          { class: "near panel" },
          ...("geolocation" in navigator ? [here] : []),
          does("plus", t("Zoom in"), () => {
            zoom(0.5);
          }),
          does("minus", t("Zoom out"), () => {
            zoom(2);
          }),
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
        ),
        size,
        h(
          "div",
          { class: "formats", role: "group", "aria-label": t("What is printed") },
          ...kinds.map((k) => k.b),
          way,
        ),
        take,
      ),
    );
    const again = () => void draw();
    const resized = new ResizeObserver(again);
    dialog.addEventListener("keydown", (e) => {
      // Escape first closes the list.
      if (e.key !== "Escape" || list.hidden) return;
      e.preventDefault();
      list.hidden = true;
      field.focus();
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
    if (gpx) follow(gpx, "");
  });
}

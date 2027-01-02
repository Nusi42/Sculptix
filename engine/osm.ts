// Buildings with their roofs, as OpenStreetMap has them: what Overpass answers becomes outlines.
import { MM_PER_INCH } from "../kit/print/lengths.ts";
import { inside } from "../kit/print/outline.ts";
import { ridgeOf, tidyTurn, type Roof } from "./houses.ts";
import { clamp, fill } from "./raster.ts";

/** A building, or a part of one that is as high as itself. */
export interface Building {
  /** x and y in turn as shares of the world; the outline first, then its holes. */
  rings: number[][];
  /** With its roof, in m. */
  tall: number;
  roof: Roof;
  /** How much of its height is roof, 0 to 1. */
  rise: number;
  /** Where its ridge points or its slope falls; undefined where nobody says it. */
  turn: number | undefined;
}

/** What is asked for: everything that is built between these degrees. */
export const buildingsQuery = (
  south: number,
  west: number,
  north: number,
  east: number,
): string => {
  const box = `(${[south, west, north, east].map((v) => v.toFixed(5)).join(",")})`;
  const kinds = ['way["building"]', 'way["building:part"]'].map((k) => `${k}${box};`);
  const many = ["building", "building:part"].map(
    (k) => `relation["${k}"]["type"="multipolygon"]${box};`,
  );
  // With "out tags" the relations, which are the houses with a yard, would come without their outlines.
  return `[out:json][timeout:20][maxsize:67108864];(${[...kinds, ...many].join("")});out geom qt;`;
};

/** What a roof is made as; the others are flat. */
const SHAPES: Readonly<Record<string, Roof>> = {
  ...{ gabled: "gabled", gambrel: "gabled", round: "gabled", saltbox: "gabled" },
  ...{ hipped: "hipped", "half-hipped": "hipped", mansard: "hipped", side_hipped: "hipped" },
  ...{ pyramidal: "pyramidal", cone: "pyramidal", skillion: "skillion", lean_to: "skillion" },
  ...{ dome: "dome", onion: "dome" },
};
/** The height of a storey, and of a building that nobody measured, in m. */
const [STOREY, UNKNOWN] = [3, 6];
const COMPASS = "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split(" ");

/** In m. */
const INCH = MM_PER_INCH / 1000;
export const FOOT = 12 * INCH;

type Tags = Readonly<Record<string, string>>;
/** A length in m; feet are written as 12'6". */
function metresIn(text: string | undefined): number | undefined {
  const feet = /^\s*(\d+(?:\.\d+)?)\s*(?:'|ft)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in))?/.exec(text ?? "");
  const v = feet
    ? Number(feet[1]) * FOOT + Number(feet[2] ?? 0) * INCH
    : Number.parseFloat((text ?? "").replace(",", "."));
  return Number.isFinite(v) && v >= 0 ? v : undefined;
}
function directionIn(text: string | undefined): number | undefined {
  const at = COMPASS.indexOf((text ?? "").trim().toUpperCase());
  if (at >= 0) return at * 22.5;
  const v = Number.parseFloat(text ?? "");
  return Number.isFinite(v) ? tidyTurn(v) : undefined;
}

interface Point {
  lat: number;
  lon: number;
}
interface Element {
  type: string;
  tags?: Tags;
  geometry?: (Point | null)[];
  members?: { type: string; role: string; geometry?: (Point | null)[] }[];
}
type Spots = [x: number, y: number][];

/** Ways that follow each other become rings; what does not close is left out. */
function ringsOf(ways: Spots[]): Spots[] {
  const out: Spots[] = [];
  const left = ways.filter((w) => w.length > 1);
  const same = (a: readonly number[], b: readonly number[]) => a[0] === b[0] && a[1] === b[1];
  for (let ring = left.pop(); ring; ring = left.pop()) {
    while (!same(ring[0], ring[ring.length - 1])) {
      const end: readonly [number, number] = ring[ring.length - 1];
      const k = left.findIndex((w) => same(w[0], end) || same(w[w.length - 1], end));
      if (k < 0) break;
      const [next] = left.splice(k, 1);
      ring = [...ring, ...(same(next[0], end) ? next : [...next].reverse()).slice(1)];
    }
    if (ring.length > 3 && same(ring[0], ring[ring.length - 1])) out.push(ring.slice(0, -1));
  }
  return out;
}

/** The buildings in an answer; `spot` says where in the world a place is. */
export function buildingsIn(
  answer: unknown,
  spot: (lon: number, lat: number) => { x: number; y: number },
): Building[] | undefined {
  const { elements, remark } = (answer ?? {}) as { elements?: Element[]; remark?: string };
  // With a remark it gave up half way.
  if (!Array.isArray(elements) || remark !== undefined) return undefined;
  const placed = (line: (Point | null)[] | undefined): Spots =>
    (line ?? []).flatMap((p): Spots => {
      if (!p) return [];
      const { x, y } = spot(p.lon, p.lat);
      return [[x, y]];
    });
  const all = elements.flatMap(({ type, tags = {}, geometry, members }) => {
    const part = (tags["building:part"] ?? "no") !== "no";
    if (!part && (tags.building ?? "no") === "no") return [];
    if (tags.location === "underground" || Number(tags.layer) < 0) return [];
    const of = (role: string) =>
      ringsOf((members ?? []).filter((m) => m.role === role).map((m) => placed(m.geometry)));
    const outer = type === "way" ? ringsOf([placed(geometry)]) : of("outer");
    const holes = type === "way" ? [] : of("inner");
    return outer.map((ring) => ({
      ...{ tags, part, ring },
      holes: holes.filter(([[x, y]]) => inside([ring], x, y)),
    }));
  });
  // What is drawn in parts is not drawn as a whole, too.
  const parts = all.filter((one) => one.part).map(({ ring }) => ({ middle: middleOf(ring), ring }));
  return all.flatMap(({ tags, part, ring, holes }): Building[] => {
    if (!part) {
      const own = parts.filter(({ middle: [x, y] }) => inside([ring], x, y));
      // A few parts on a building need the building below them.
      if (
        own.length > 0 &&
        coveredBy(
          own.map((p) => p.ring),
          ring,
        ) > 0.7
      )
        return [];
    }
    const roof = SHAPES[tags["roof:shape"] ?? ""] ?? "flat";
    const storeys = metresIn(tags["building:levels"]);
    const under = metresIn(tags["roof:levels"]) ?? 0;
    const measured = metresIn(tags.height);
    const tall =
      measured ??
      (storeys === undefined ? UNKNOWN : (storeys + (roof === "flat" ? 0 : under)) * STOREY);
    if (tall <= 0) return [];
    return [
      {
        rings: [ring, ...holes].map((r) => r.flat()),
        ...{ tall, roof },
        ...roofOf(tags, roof, ring, tall),
      },
    ];
  });
}
/** How much of an outline others cover together; what lies below each other counts once. */
function coveredBy(others: readonly Spots[], ring: Spots): number {
  const SIDE = 64;
  const [left, right, top, bottom] = [0, 0, 1, 1].map((axis, i) =>
    (i % 2 === 0 ? Math.min : Math.max)(...ring.map((p) => p[axis])),
  );
  const flat = (one: Spots) =>
    one.flatMap(([x, y]) => [
      ((x - left) / (right - left)) * SIDE,
      ((y - top) / (bottom - top)) * SIDE,
    ]);
  const seen = new Uint8Array(SIDE * SIDE);
  for (const one of others) fill([flat(one)], SIDE, SIDE, (from, to) => seen.fill(1, from, to));
  let [all, covered] = [0, 0];
  fill([flat(ring)], SIDE, SIDE, (from, to) => {
    all += to - from;
    for (let i = from; i < to; i++) covered += seen[i];
  });
  return covered / Math.max(1, all);
}
const middleOf = (ring: Spots): [number, number] => [
  ring.reduce((sum, p) => sum + p[0], 0) / ring.length,
  ring.reduce((sum, p) => sum + p[1], 0) / ring.length,
];

/** How much of a building is its roof, and which way that points. */
function roofOf(
  tags: Tags,
  roof: Roof,
  ring: Spots,
  tall: number,
): Pick<Building, "rise" | "turn"> {
  if (roof === "flat") return { rise: 0, turn: undefined };
  const given = metresIn(tags["roof:height"]);
  const levels = metresIn(tags["roof:levels"]);
  // A share of the height is what most of them come close to.
  const usual = roof === "dome" ? 0.5 : roof === "skillion" ? 0.2 : 0.35;
  const high = given ?? (levels ? levels * STOREY : usual * tall);
  const rise = Math.round(clamp(high / tall, 0.05, 1) * 1000) / 1000;
  const falls = directionIn(tags["roof:direction"]);
  // A ridge lies across the way its slopes fall.
  if (falls !== undefined)
    return { rise, turn: roof === "skillion" ? falls : tidyTurn(falls + 90) };
  if (tags["roof:orientation"] === "across" || roof === "skillion") {
    const along = ridgeOf(ring.flat());
    return { rise, turn: tidyTurn(along + 90) };
  }
  return { rise, turn: undefined };
}

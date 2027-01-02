// A design: everything that is set, without the picture and what was drawn by hand.
import { FINISHES, SPOOL_LIMITS } from "../kit/print/colour.ts";
import { AS_OBJECT, type Holder } from "../kit/work/filaments.ts";
import { plain, SETS, type Filament } from "./filaments.ts";
import { MOST_MARKS, readMark, type Mark } from "./marks.ts";
import { HOUSE_NUMBERS, numbersIn, ROOFS, type House } from "./houses.ts";
import { PROJECTIONS, type Projection } from "./projection.ts";
import { clamp } from "./raster.ts";
import { plainLayer } from "./relief.ts";

export interface Layer {
  name: string;
  /** Added to its height, as a share of the depth. */
  lift: number;
  strength: number;
  detail: number;
  /** How much it bulges towards its middle. */
  round: number;
  shown: boolean;
  /** Printed by itself and put into the pocket it leaves. */
  piece: boolean;
  /** The number of its filament, -1 for what the picture says. */
  filament: number;
}

/** A colour band of a filament painting: from this layer of the print on. */
export interface Band {
  filament: number;
  from: number;
}

const STYLES = ["one", "areas", "bands", "layers", "nozzle", "lithophane"] as const;
const CHANGES = ["printer", "hand"] as const;
const MATERIALS = ["pla", "petg", "asa"] as const;
export const CHOICES = {
  source: ["ai", "brightness", "flat"],
  given: ["no", "file", "model"],
  shape: ["rectangle", "rounded", "circle", "oval", "hexagon", "heart", "arch", "subject"],
  frame: ["none", "flat", "round", "bevel", "stepped"],
  hang: ["none", "keyhole", "magnets", "loop"],
  style: STYLES,
  follow: ["picture", "relief"],
  change: CHANGES,
  split: ["fit", "own", "none"],
  joint: ["keys", "click", "pins", "puzzle", "none"],
  halves: ["pins", "filament", "none"],
  material: MATERIALS,
  nextStyle: ["", ...STYLES],
  nextChange: ["", ...CHANGES],
  nextMaterial: ["", ...MATERIALS],
} as const;

export type Choice<K extends keyof typeof CHOICES> = (typeof CHOICES)[K][number];

/** What of the world is printed; without a kind of thing there is land in its place. */
export interface MapShow {
  green: boolean;
  /** Ice, too. */
  water: boolean;
  roads: boolean;
  buildings: boolean;
  /** Those of the buildings, which are asked for from another service. */
  roofs: boolean;
  /** The bottom of the sea instead of its level. */
  sea: boolean;
}
export const MAP_SHOW: MapShow = {
  ...{ green: true, water: true, roads: true, buildings: true },
  ...{ roofs: false, sea: false },
};
/** The most points of a route that are kept. */
export const ROUTE_POINTS = 4000;

/** The piece of the world that the picture is, if it is one. */
export interface MapOrigin {
  projection: Projection;
  /** Its middle and its width as shares of the world, and its height as a share of its width. */
  x: number;
  y: number;
  wide: number;
  tall: number;
  /** How deep the relief is true to scale, for each point of the picture's width. */
  rise: number;
  /** How far water is let in, as a share of the depth. */
  sunk: number;
  show: MapShow;
  /** The stretches of a route, x and y in turn as shares of the world. */
  route: number[][];
  /** What the route's file says of it; null if there is none or nobody knows. */
  about: RouteAbout | null;
  /** What was done to its picture since: mirrored, and then turned by so many quarters. */
  mirrored: boolean;
  turned: number;
}
/** What can be written on the map about its route. */
export interface RouteAbout {
  name: string;
  metres: number;
  climb: number;
  /** In ms as dates are counted. */
  when: number | null;
  /** Whether it is written there. */
  titled: boolean;
}

export interface Design {
  map: MapOrigin | null;
  /** The houses of a map, which get straight walls; the highest roofs last. */
  houses: House[];
  // The picture
  light: number;
  contrast: number;
  saturation: number;
  // The relief
  source: Choice<"source">;
  /** Where the depth is from that stands for the AI's guess. */
  given: Choice<"given">;
  invert: boolean;
  depth: number;
  /** How much height the front gives away, so that the ground does not take it all. */
  lean: number;
  squash: number;
  detail: number;
  smooth: number;
  curve: number;
  /** Level steps from the lowest to the highest; 0 is none. */
  steps: number;
  /** The first is the background. */
  layers: Layer[];
  // The object
  width: number;
  base: number;
  shape: Choice<"shape">;
  corner: number;
  frame: Choice<"frame">;
  frameWidth: number;
  frameHeight: number;
  /** -1: the filament of the base. */
  frameFilament: number;
  hang: Choice<"hang">;
  magnetWidth: number;
  magnetDepth: number;
  stand: boolean;
  /** -1: that of the base. */
  standFilament: number;
  /** Degrees; 0 is flat. */
  bend: number;
  /** Around a ball that the picture covers from pole to pole; its width is the equator. */
  ball: boolean;
  /** What a lithophane has put aside: the thickness of the base and the depth of the relief. */
  solidBase: number;
  solidDepth: number;
  /** Texts and pictures of one's own on the front and the back. */
  marks: Mark[];
  // The colours
  style: Choice<"style">;
  /** What its filaments are made of, for the weight. */
  material: Choice<"material">;
  /** What somebody has chosen, for the next picture, too; empty while it is the usual. */
  nextStyle: Choice<"nextStyle">;
  nextChange: Choice<"nextChange">;
  nextMaterial: Choice<"nextMaterial">;
  filaments: Filament[];
  bodyFilament: number;
  /** How many colours an area or layer print may show. */
  colours: number;
  /** Patches of a colour smaller than a square of so many mm are left out. */
  smallest: number;
  /** Coloured areas as dots of the filaments, so far apart in mm; 0 is none. */
  dots: number;
  /** How thick coloured areas are, in mm. */
  skin: number;
  /** How many thin layers make a colour. */
  stack: number;
  follow: Choice<"follow">;
  change: Choice<"change">;
  autoBands: boolean;
  bands: Band[];
  /** Metres of a changing filament that are cut off before the print. */
  cutOff: number;
  // The print
  layer: number;
  first: number;
  fineness: number;
  printer: string;
  bedWidth: number;
  bedDepth: number;
  /** The printer does not change the filament by itself: pieces of others get other beds. */
  oneFilament: boolean;
  /** What does not fit the bed, into as many tiles as set, or never. */
  split: Choice<"split">;
  /** How many tiles, when set. */
  across: number;
  down: number;
  joint: Choice<"joint">;
  /** A tray that the pieces of a puzzle lie in. */
  tray: boolean;
  /** What keeps the halves of a ball in their places. */
  halves: Choice<"halves">;
  play: number;
  hideSeams: boolean;
  upright: boolean;
  /** Room at the back of the bed for the tower that a slicer adds for colour changes. */
  tower: boolean;
  copies: number;
  /** No two parts share a plate. */
  apart: boolean;
}

export const DEFAULTS: Design = {
  map: null,
  houses: [],
  light: 0,
  contrast: 0,
  saturation: 0,
  source: "ai",
  given: "no",
  invert: false,
  depth: 7,
  lean: 0.2,
  squash: 0.6,
  detail: 0.45,
  smooth: 0.1,
  curve: 0,
  steps: 0,
  layers: [plainLayer("Background")],
  width: 150,
  base: 2,
  shape: "rectangle",
  corner: 8,
  frame: "none",
  frameWidth: 6,
  frameHeight: 7,
  frameFilament: -1,
  hang: "none",
  magnetWidth: 6,
  magnetDepth: 2,
  stand: false,
  standFilament: -1,
  bend: 0,
  ball: false,
  solidBase: 2,
  solidDepth: 7,
  marks: [],
  style: "one",
  // As before files named one; new work begins with PETG.
  material: "pla",
  nextStyle: "",
  nextChange: "",
  nextMaterial: "",
  filaments: [plain("Stone", "#cfc8bb", 4), ...SETS["Black, grey, white"]],
  bodyFilament: 0,
  colours: 6,
  smallest: 0.8,
  dots: 0,
  skin: 0.8,
  stack: 5,
  follow: "picture",
  change: "printer",
  autoBands: true,
  bands: [],
  cutOff: 0,
  layer: 0.12,
  first: 0.2,
  fineness: 0.4,
  printer: "",
  bedWidth: 250,
  bedDepth: 250,
  oneFilament: false,
  split: "fit",
  across: 2,
  down: 2,
  joint: "keys",
  tray: false,
  halves: "pins",
  play: 0.12,
  hideSeams: true,
  upright: false,
  tower: true,
  copies: 1,
  apart: false,
};

/** Light shines through thin prints only. */
const LITHOPHANE = { base: 0.8, depth: 2.4 };
/** How thick it is in another style; the usual thickness comes back after a lithophane. */
export function thicknessIn(
  style: Design["style"],
  s: Pick<Design, "style" | "base" | "depth" | "solidBase" | "solidDepth">,
): Pick<Design, "base" | "depth" | "solidBase" | "solidDepth"> {
  const { base, depth, solidBase, solidDepth } = s;
  const [to, from] = [style === "lithophane", s.style === "lithophane"];
  if (to === from) return { base, depth, solidBase, solidDepth };
  return to
    ? { ...LITHOPHANE, solidBase: base, solidDepth: depth }
    : { base: solidBase, depth: solidDepth, solidBase, solidDepth };
}

/**
 * The depth of a map that stays as steep as it was when what was `from` wide becomes `to` wide. A
 * lithophane of it is as thick as light needs it, so there the depth changes that it has put aside.
 */
export function asSteep(
  s: Pick<Design, "style" | "depth" | "solidDepth">,
  from: number,
  to: number,
): Partial<Design> {
  const key = s.style === "lithophane" ? "solidDepth" : "depth";
  return { [key]: clamp((s[key] * to) / from, ...LIMITS[key]) };
}

/** What a number may be. */
export const LIMITS = {
  light: [-1, 1],
  contrast: [-1, 1],
  saturation: [-1, 1],
  depth: [0.4, 300],
  lean: [0, 1],
  squash: [0, 1],
  detail: [0, 1.5],
  smooth: [0, 1],
  curve: [-2, 2],
  steps: [0, 60],
  width: [20, 3000],
  base: [0.4, 20],
  corner: [0, 200],
  frameWidth: [1, 60],
  frameHeight: [0.6, 80],
  frameFilament: [-1, 15],
  standFilament: [-1, 15],
  magnetWidth: [2, 30],
  magnetDepth: [0.6, 10],
  bend: [0, 350],
  solidBase: [0.4, 20],
  solidDepth: [0.4, 300],
  bodyFilament: [0, 15],
  colours: [2, 48],
  smallest: [0, 20],
  dots: [0, 20],
  skin: [0.2, 5],
  stack: [2, 8],
  cutOff: [0, 100],
  layer: [0.04, 0.6],
  first: [0.08, 0.8],
  fineness: [0.1, 2],
  bedWidth: [60, 3000],
  bedDepth: [60, 3000],
  across: [1, 20],
  down: [1, 20],
  play: [0, 0.6],
  copies: [1, 50],
} as const satisfies Partial<Record<keyof Design, readonly [number, number]>>;

/** The same for the parts of a design. */
export const PART_LIMITS = {
  "map.x": [0, 1],
  "map.y": [0, 1],
  "map.wide": [1e-6, 1],
  "map.tall": [0.01, 100],
  "map.rise": [0, 1000],
  "map.turned": [0, 3],
  "map.sunk": [0, 1],
  "house.rise": [0, 1],
  "house.turn": [0, 360],
  "filament.distance": [0.1, 30],
  "filament.metres": SPOOL_LIMITS.metres,
  "layer.lift": [-1, 1.5],
  "layer.strength": [0, 3],
  "layer.detail": [0, 3],
  "layer.round": [0, 1.5],
} as const satisfies Record<string, readonly [number, number]>;

/** The name that a file or a place gives to the work is cut to this, to fit where it is shown. */
export const NAME_GIVEN = 60;
/** How many letters a name has at most. */
export const NAME_LIMITS = { work: 100, layer: 60, printer: 80 } as const;
export const MOST_LAYERS = 24;
export const MOST_FILAMENTS = 16;
/** Of the filament, that somebody sets by hand. */
export const MOST_CHANGES = 40;
/** The last layer, counted from 1, before which the filament can change. */
export const LAST_LAYER = 2000;

/** How high it is printed, in mm, with the proportions of its picture. */
export const highOf = (
  s: Pick<Design, "width">,
  picture: { width: number; height: number },
): number => (s.width * picture.height) / picture.width;
/** How far its frame reaches over the picture on each side, in mm. */
export const frameWide = (s: Pick<Design, "frame" | "frameWidth">): number =>
  s.frame === "none" ? 0 : s.frameWidth;

/** Whether it stands on an edge while it prints, so that the layers cross the relief. */
export const standing = (s: Pick<Design, "ball" | "upright" | "bend">): boolean =>
  !s.ball && (s.upright || s.bend > 0);

/** Whether somebody changes the filament while it prints; that works only for what lies flat. */
export const changedByHand = (
  s: Pick<Design, "style" | "change" | "ball" | "upright" | "bend">,
): boolean => s.style === "bands" && s.change === "hand" && !s.ball && !standing(s);

/** Filament changes in which every one changes something, and the first is where the print begins. */
export const tidyBands = (bands: readonly Band[]): Band[] =>
  bands
    .filter((b, i) => b.filament !== bands[i - 1]?.filament)
    .map((b, i) => (i === 0 ? { ...b, from: 0 } : b));

/** Where a design names filaments. */
export const holder: Holder<Design, Filament> = {
  list: (s) => s.filaments,
  put: (s, list, to) => {
    let other = false;
    const at = (n: number, object?: true) => {
      const now = to({ at: n, ...(object && { object }) }).at;
      other ||= now !== n;
      return now;
    };
    const next = {
      ...s,
      filaments: [...list],
      bodyFilament: at(s.bodyFilament, true),
      frameFilament: at(s.frameFilament),
      standFilament: at(s.standFilament),
      layers: s.layers.map((l) => ({ ...l, filament: at(l.filament) })),
      marks: s.marks.map((m) => ({ ...m, filament: at(m.filament) })),
    };
    const bands = s.bands.map((b) => ({ ...b, filament: at(b.filament) }));
    if (!other) return next;
    const left = tidyBands(bands.filter((b) => b.filament !== AS_OBJECT));
    return { ...next, bands: left, autoBands: s.autoBands || left.length === 0 };
  },
  // A lithophane is of one filament already, and too thin for a relief.
  one: (s) => ({
    ...s,
    style: s.style === "lithophane" ? s.style : "one",
    // What is in several filaments becomes several depths.
    marks: s.marks.map((m) => (m.convert === "colours" ? { ...m, convert: "steps" } : m)),
  }),
};

const COLOUR = /^#[0-9a-f]{6}$/;
type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null;
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown, most: number, or: string) =>
  typeof v === "string" && v.trim() !== "" ? v.slice(0, most) : or;
const number = (v: unknown, low: number, high: number, or: number) =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, low, high) : or;

function aboutIn(raw: unknown): RouteAbout | null {
  if (!isObject(raw) || typeof raw.name !== "string") return null;
  const { when } = raw;
  return {
    name: raw.name.slice(0, NAME_LIMITS.work),
    metres: number(raw.metres, 0, 1e9, 0),
    climb: number(raw.climb, 0, 1e7, 0),
    when: typeof when === "number" && Math.abs(when) < 8e15 ? when : null,
    titled: raw.titled === true,
  };
}

/** A design from a file: what is missing or impossible gets its usual value. */
export function readDesign(from: unknown): Design {
  const given = isObject(from) ? from : {};
  const out: Loose = { ...DEFAULTS };
  for (const [key, usual] of Object.entries(DEFAULTS)) {
    const v = given[key];
    if (key in LIMITS) {
      const [low, high] = LIMITS[key as keyof typeof LIMITS];
      out[key] = number(v, low, high, usual as number);
    } else if (key in CHOICES) {
      out[key] = (CHOICES[key as keyof typeof CHOICES] as readonly unknown[]).includes(v)
        ? v
        : usual;
    } else if (typeof usual === "boolean") out[key] = typeof v === "boolean" ? v : usual;
  }
  out.printer =
    typeof given.printer === "string"
      ? given.printer.slice(0, NAME_LIMITS.printer)
      : DEFAULTS.printer;
  let left = ROUTE_POINTS * 2;
  const m = isObject(given.map) ? given.map : undefined;
  out.map = m && {
    projection: PROJECTIONS.find((p) => p === m.projection) ?? "web",
    x: number(m.x, ...PART_LIMITS["map.x"], 0.5),
    y: number(m.y, ...PART_LIMITS["map.y"], 0.5),
    wide: number(m.wide, ...PART_LIMITS["map.wide"], 1e-4),
    tall: number(m.tall, ...PART_LIMITS["map.tall"], 0.75),
    rise: number(m.rise, ...PART_LIMITS["map.rise"], 0.05),
    sunk: number(m.sunk, ...PART_LIMITS["map.sunk"], 0.05),
    show: Object.fromEntries(
      Object.entries(MAP_SHOW).map(([key, usual]) => {
        const v = isObject(m.show) ? m.show[key] : undefined;
        return [key, typeof v === "boolean" ? v : usual];
      }),
    ),
    route: (Array.isArray(m.route) ? m.route : []).flatMap((line: unknown) => {
      if (!Array.isArray(line) || line.length < 4 || line.length % 2 !== 0) return [];
      left -= line.length;
      const good = line.every((v) => typeof v === "number" && v >= 0 && v <= 1);
      return good && left >= 0 ? [line as number[]] : [];
    }),
    about: aboutIn(m.about),
    mirrored: m.mirrored === true,
    turned: Math.round(number(m.turned, ...PART_LIMITS["map.turned"], 0)),
  };
  out.map ??= null;
  let room = HOUSE_NUMBERS;
  out.houses = list(given.houses).flatMap((one): House[] => {
    const rings = (Array.isArray(one.rings) ? one.rings : []) as unknown[];
    const good = rings.every(
      (r): r is number[] =>
        Array.isArray(r) &&
        r.length >= 6 &&
        r.length % 2 === 0 &&
        r.every((v) => typeof v === "number" && Math.abs(v) < 1e5),
    );
    if (!good || rings.length === 0) return [];
    room -= numbersIn({ rings });
    if (room < 0) return [];
    return [
      {
        rings,
        roof: ROOFS.find((r) => r === one.roof) ?? "flat",
        rise: number(one.rise, ...PART_LIMITS["house.rise"], 0),
        turn: number(one.turn, ...PART_LIMITS["house.turn"], 0),
      },
    ];
  });
  const whole = [
    "frameFilament",
    "standFilament",
    "bodyFilament",
    "colours",
    "stack",
    "copies",
    "across",
    "down",
    "steps",
  ];
  for (const key of whole) out[key] = Math.round(out[key] as number);

  const filaments = list(given.filaments)
    .slice(0, MOST_FILAMENTS)
    .filter((f) => typeof f.colour === "string" && COLOUR.test(f.colour))
    .map((f): Filament => {
      const usual = plain(text(f.name, SPOOL_LIMITS.name, ""), f.colour as string);
      const cycle = (Array.isArray(f.cycle) ? f.cycle : []).filter(
        (c): c is string => typeof c === "string" && COLOUR.test(c),
      );
      return {
        ...usual,
        distance: number(f.distance, ...PART_LIMITS["filament.distance"], usual.distance),
        cycle: cycle.length > 1 ? cycle.slice(0, SPOOL_LIMITS.colours) : [],
        metres: number(f.metres, ...PART_LIMITS["filament.metres"], 1),
        finish: FINISHES.find((one) => one === f.finish) ?? usual.finish,
      };
    });
  out.filaments = filaments.length > 0 ? filaments : DEFAULTS.filaments;
  const most = (out.filaments as Filament[]).length - 1;
  out.bodyFilament = Math.min(out.bodyFilament as number, most);
  out.frameFilament = Math.min(out.frameFilament as number, most);
  out.standFilament = Math.min(out.standFilament as number, most);

  const layers = list(given.layers)
    .slice(0, MOST_LAYERS)
    .map((l, i): Layer => {
      const usual = plainLayer(i === 0 ? "Background" : `Layer ${i}`);
      return {
        name: text(l.name, NAME_LIMITS.layer, usual.name),
        lift: number(l.lift, ...PART_LIMITS["layer.lift"], 0),
        strength: number(l.strength, ...PART_LIMITS["layer.strength"], 1),
        detail: number(l.detail, ...PART_LIMITS["layer.detail"], 1),
        round: number(l.round, ...PART_LIMITS["layer.round"], 0),
        shown: l.shown !== false,
        piece: i > 0 && l.piece === true,
        filament: Math.round(number(l.filament, -1, most, -1)),
      };
    });
  out.layers = layers.length > 0 ? layers : DEFAULTS.layers;
  out.marks = list(given.marks)
    .slice(0, MOST_MARKS)
    .map((m) => readMark(m, most + 1));
  out.bands = list(given.bands)
    .slice(0, MOST_CHANGES)
    .map((b) => ({
      filament: Math.round(number(b.filament, 0, most, 0)),
      from: Math.round(number(b.from, 0, LAST_LAYER, 0)),
    }))
    .sort((a, b) => a.from - b.from);
  return out as unknown as Design;
}

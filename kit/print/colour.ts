// Colours: read the way people write them, compared the way eyes do.

/** Red, green and blue from 0 to 255. */
export type Rgb = readonly [number, number, number];

export const hex = (c: Rgb): string =>
  `#${c
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

const NUMBERS = /\d+(\.\d+)?/g;

/**
 * `#e8743b` from `#e8743b`, `e87`, `rgb(232, 116, 59)`, `232 116 59`, or in
 * per cent of ink `cmyk(0, 50, 75, 9)`, `0 50 75 9`, `C0 M50 Y75 K9`.
 * Undefined when it is no colour.
 */
export function parseColour(text: string): string | undefined {
  const t = text.trim().toLowerCase();
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(t)?.[1];
  if (digits) return `#${digits.length === 3 ? digits.replace(/./g, "$&$&") : digits}`;
  // Each number as one 0 and without spaces, so that the form can be read in one way only.
  const form = t.replace(NUMBERS, "0").replace(/\s+/g, "");
  if (!/^(rgb|cmyk)?\(*([cmyk]?0%?[,;/)]*)+$/.test(form)) return undefined;
  const n = (t.match(NUMBERS) ?? []).map(Number);
  const [a = 0, b = 0, c = 0, k = 0] = n;
  if (n.length === 3 && !/[cmyk%]/.test(t) && n.every((v) => v <= 255)) return hex([a, b, c]);
  if (n.length !== 4 || t.startsWith("rgb") || n.some((v) => v > 100)) return undefined;
  const ink = (v: number) => 255 * (1 - v / 100) * (1 - k / 100);
  return hex([ink(a), ink(b), ink(c)]);
}

export function rgbOf(colour: string): Rgb {
  const n = Number.parseInt(colour.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The same for the graphics card, from 0 to 1. */
export function sharesOf(colour: string): [red: number, green: number, blue: number] {
  const [r, g, b] = rgbOf(colour);
  return [r / 255, g / 255, b / 255];
}

/** How much light a share of a colour is, from 0 to 1, and back: light can be added up. */
export const linear = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const unlinear = (v: number): number => {
  const s = Math.min(1, Math.max(0, v));
  return 255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055);
};

/**
 * What the surface of a filament is like; matt unless something is known. "glossy" is plain
 * PLA or PETG, which shines a little.
 */
export const FINISHES = ["matt", "glossy", "silk", "translucent"] as const;
export type Finish = (typeof FINISHES)[number];

/** What is on a spool: one colour, or several in turn. */
export interface Spool {
  colour: string;
  /** The colours along the spool, over and over; fewer than two for a plain filament. */
  cycle: readonly string[];
  /** Metres from one colour of the cycle to the next. */
  metres: number;
}

/**
 * What every program takes of a filament: metres of one colour, colours in turn, letters; and at
 * `most` so many filaments, which is what printers hold.
 */
export const SPOOL_LIMITS = { metres: [0.05, 200], colours: 12, name: 60, most: 16 } as const;

/** What is seen of a spool: its colours in turn, or the only one. */
export const coloursOf = ({ colour, cycle }: Pick<Spool, "colour" | "cycle">): readonly string[] =>
  cycle.length > 1 ? cycle : [colour];

/** The colour of a spool `metres` after its cycle began; one runs into the next. */
export function colourAlong({ colour, cycle, metres: each }: Spool, metres: number): Rgb {
  const n = cycle.length;
  if (n < 2) return rgbOf(colour);
  const at = (((metres / Math.max(0.01, each)) % n) + n) % n;
  const i = Math.floor(at);
  const [a, b] = [rgbOf(cycle[i % n] ?? colour), rgbOf(cycle[(i + 1) % n] ?? colour)];
  const between = (k: 0 | 1 | 2) => unlinear(linear(a[k]) * (1 - at + i) + linear(b[k]) * (at - i));
  return [between(0), between(1), between(2)];
}

/** The mean colour of a spool, for places where one has to do. */
export function usualColour({ colour, cycle }: Spool): string {
  if (cycle.length < 2) return colour;
  const all = cycle.map(rgbOf);
  const mean = (k: 0 | 1 | 2) =>
    unlinear(all.reduce((sum, c) => sum + linear(c[k]), 0) / all.length);
  return hex([mean(0), mean(1), mean(2)]);
}

/** A colour in Oklab. */
export type Lab = readonly [number, number, number];

/** Björn Ottosson's Oklab: equal distances look about equally different. */
export function oklab([r, g, b]: Rgb): Lab {
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** The square of how far two colours are apart. */
export const squared = (a: Lab, b: Lab): number =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export const nearest = (c: Lab, among: readonly Lab[]): number =>
  among.reduce((best, p, i) => (squared(c, p) < squared(c, among[best] ?? p) ? i : best), 0);

/** The colours of a picture, similar ones together: how many points, and their mean. */
function shades(points: readonly Rgb[]): { count: number; rgb: Rgb; lab: Lab }[] {
  const bins = new Map<number, [number, number, number, number]>();
  for (const [r, g, b] of points) {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    bins.set(key, [bin[0] + 1, bin[1] + r, bin[2] + g, bin[3] + b]);
  }
  return [...bins.values()].map(([count, r, g, b]) => {
    const rgb: Rgb = [r / count, g / count, b / count];
    return { count, rgb, lab: oklab(rgb) };
  });
}

/** Those of the given colours, at most `count`, that come closest to the picture together. */
export function bestOf(
  points: readonly Rgb[],
  colours: readonly string[],
  count: number,
): string[] {
  const all = shades(points);
  const labs = colours.map((c) => oklab(rgbOf(c)));
  let left = all.map(() => Infinity);
  const chosen: number[] = [];
  while (chosen.length < Math.min(count, colours.length)) {
    const tries = labs.map((lab) => all.map((s, i) => Math.min(left[i] ?? 0, squared(s.lab, lab))));
    const error = tries.map((t) => t.reduce((sum, e, i) => sum + e * (all[i]?.count ?? 0), 0));
    const before = left.reduce((sum, e, i) => sum + e * (all[i]?.count ?? 0), 0);
    const best = error.reduce((b, e, i) => (e < (error[b] ?? 0) ? i : b), 0);
    // Another colour that is nearest to nothing would only be a needless change of filament.
    if ((error[best] ?? 0) >= before) break;
    chosen.push(best);
    left = tries[best] ?? left;
  }
  return chosen.sort((a, b) => a - b).map((i) => colours[i] ?? "");
}

/** The `count` colours a picture is best drawn with (k-means, always with the same result). */
export function paletteOf(points: readonly Rgb[], count: number): string[] {
  const all = shades(points);
  const first = all.reduce<(typeof all)[number] | undefined>(
    (a, b) => (a && a.count >= b.count ? a : b),
    undefined,
  );
  if (!first) return [];
  let centres: Lab[] = [first.lab];
  while (centres.length < Math.min(count, all.length)) {
    // The next one is far from all before it, and not only a few points.
    const far = all.map((s) => Math.min(...centres.map((c) => squared(s.lab, c))) * s.count);
    const next = all[far.indexOf(Math.max(...far))];
    if (!next || Math.max(...far) <= 0) break;
    centres.push(next.lab);
  }
  let groups: (typeof all)[] = [];
  for (let round = 0; round < 20; round++) {
    groups = centres.map(() => []);
    for (const s of all) groups[nearest(s.lab, centres)]?.push(s);
    centres = groups.map((g, i) => {
      const n = g.reduce((sum, s) => sum + s.count, 0);
      const mean = (k: 0 | 1 | 2) => g.reduce((sum, s) => sum + s.lab[k] * s.count, 0) / n;
      return n === 0 ? (centres[i] ?? [0, 0, 0]) : [mean(0), mean(1), mean(2)];
    });
  }
  const colours = groups.flatMap((g) => {
    const n = g.reduce((sum, s) => sum + s.count, 0);
    const mean = (k: 0 | 1 | 2) => g.reduce((sum, s) => sum + s.rgb[k] * s.count, 0) / n;
    return n === 0 ? [] : [hex([mean(0), mean(1), mean(2)])];
  });
  return [...new Set(colours)];
}

/**
 * What a list of filaments begins with: the object in the opposite of a dark or a light page,
 * so that it stands out from it, and then what stands out from the object.
 */
export const usualFilaments = (dark: boolean): readonly [object: string, other: string] => {
  const [slate, cream] = ["#43484e", "#f4efe6"] as const;
  return dark ? [cream, slate] : [slate, cream];
};

/**
 * The same for an object with a light in it, on every page: one that lets the light through, and
 * a dark one for what is seen against it.
 */
export const USUAL_LIT: readonly [object: FilamentLook, other: FilamentLook] = [
  { colour: usualFilaments(true)[0], finish: "translucent" },
  { colour: usualFilaments(true)[1], finish: "matt" },
];
type FilamentLook = Readonly<{ colour: string; finish: Finish }>;

/**
 * The place of the filament that differs most from the colours something new lies on; the first
 * of equal ones. What is put on an object begins in it, where the printer changes filaments.
 */
export function standsOutFrom(filaments: readonly Spool[], under: readonly string[]): number {
  const below = under.map((c) => oklab(rgbOf(c)));
  const far = filaments.map((f) => {
    const own = oklab(rgbOf(usualColour(f)));
    return Math.min(...below.map((c) => squared(c, own)));
  });
  return Math.max(0, far.indexOf(Math.max(...far)));
}

/** Filaments many people have, those that go with most others first. */
const COMMON_ONES = [
  ...["#ffffff", "#1a1a1a", "#1f7fd1", "#d22630", "#2e9e4f", "#fdd017"],
  ...["#8a8f98", "#f07818", "#7a3fa0", "#e58fb0", "#7a4a2b", "#4fb7b3"],
];
/** Colours closer than this in Oklab are easily taken for each other; the square of it. */
const ALIKE = 0.12 ** 2;

/**
 * The colour a filament has when it is added to these: the first common one that none of them
 * is like, so that a change can be seen; if there is none, the one least like them.
 */
export function addedColour(among: readonly string[]): string {
  const there = among.map((c) => oklab(rgbOf(c)));
  const apart = COMMON_ONES.map((colour) => ({
    colour,
    far: Math.min(...there.map((c) => squared(c, oklab(rgbOf(colour))))),
  }));
  const free = apart.find(({ far }) => far > ALIKE);
  return (free ?? apart.reduce((a, b) => (b.far > a.far ? b : a))).colour;
}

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

/** A colour in Oklab. */
export type Lab = readonly [number, number, number];

/** Björn Ottosson's Oklab: equal distances look about equally different. */
export function oklab([r, g, b]: Rgb): Lab {
  const line = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [lr, lg, lb] = [line(r), line(g), line(b)];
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

/** One of red, green and blue as an amount of light, 0 to 1, and back. */
export const linear = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const unlinear = (v: number): number => {
  const s = Math.min(1, Math.max(0, v));
  return 255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055);
};

/** A thin layer of a filament: what it throws back and what it lets through, for red, green, blue. */
interface Film {
  back: Rgb;
  through: Rgb;
}

/** One colour of light in a layer that scatters it and swallows it, `ks` as much of the one as of the other. */
function light(ks: number, scatter: number): { back: number; through: number } {
  const a = 1 + ks;
  const b = Math.max(1e-3, Math.sqrt(a * a - 1));
  const e = Math.min(60, b * scatter);
  const [sh, ch] = [Math.sinh(e), Math.cosh(e)];
  const d = a * sh + b * ch;
  return { back: sh / d, through: b / d };
}

const films = new Map<string, Film>();
/**
 * Kubelka and Munk's model: each layer swallows some light and scatters some.
 * So yellow over cyan is green, as in print. The transmission distance, where
 * a tenth of the light gets through, says how strongly the filament scatters.
 */
function filmOf(rgb: Rgb, thick: number, distance: number): Film {
  const key = `${rgb.join()} ${thick} ${distance}`;
  let film = films.get(key);
  if (film) return film;
  const ks = rgb.map((v) => {
    const r = Math.min(0.97, Math.max(0.012, linear(v)));
    return (1 - r) ** 2 / (2 * r);
  }) as unknown as Rgb;
  const passed = (scatter: number) =>
    0.2126 * light(ks[0], scatter).through +
    0.7152 * light(ks[1], scatter).through +
    0.0722 * light(ks[2], scatter).through;
  let [low, high] = [0, 40];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (passed(middle) > 0.1) low = middle;
    else high = middle;
  }
  const scatter = (low * thick) / Math.max(0.01, distance);
  const [r, g, b] = ks.map((k) => light(k, scatter));
  film = {
    back: [r.back, g.back, b.back],
    through: [r.through, g.through, b.through],
  };
  if (films.size > 2000) films.clear();
  films.set(key, film);
  return film;
}

/** What is seen when a layer lies on something of another colour. */
export function over(top: Rgb, below: Rgb, thick: number, distance: number): Rgb {
  const { back, through } = filmOf(top, thick, distance);
  const at = (i: 0 | 1 | 2) => {
    // Light goes back and forth between the two.
    const under = linear(below[i]);
    return unlinear(back[i] + (through[i] ** 2 * under) / (1 - back[i] * under));
  };
  return [at(0), at(1), at(2)];
}

/**
 * Filaments melted together, by share (Kubelka and Munk's model for paint):
 * blue and yellow make green, not the grey that light would make.
 */
export function blended(parts: readonly { rgb: Rgb; share: number }[]): Rgb {
  const all = parts.reduce((n, p) => n + p.share, 0) || 1;
  const at = (i: 0 | 1 | 2) => {
    const ks = parts.reduce((sum, { rgb, share }) => {
      const r = Math.max(0.012, linear(rgb[i]));
      return sum + (share / all) * ((1 - r) ** 2 / (2 * r));
    }, 0);
    return unlinear(1 + ks - Math.sqrt(ks * ks + 2 * ks));
  };
  return [at(0), at(1), at(2)];
}

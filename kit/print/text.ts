// Text as outlines: a small font drawn in strokes, so a nozzle can follow it, and the
// outline fonts of fonts.ts. Whose page draws with those shows FONT_LICENSES of
// font-licenses.ts, too; the check of the kit asks for it.
import { CAPITAL, OUTLINES } from "./fonts.ts";
import { boundsOf, signedArea, type Art, type Vec2 } from "./outline.ts";

/** For a choice of fonts; the names are translated in words/. */
export const FONTS = [
  { value: "strokes", label: "Lines, for small text" },
  { value: "rounded", label: "Rounded (Nunito)" },
  { value: "sans", label: "Plain (Inter)" },
  { value: "narrow", label: "Narrow (Oswald)" },
  { value: "slab", label: "With serifs (Roboto Slab)" },
  { value: "hand", label: "Handwriting (Caveat)" },
  { value: "stencil", label: "Stencil (Saira Stencil One)" },
] as const;
export type Font = (typeof FONTS)[number]["value"];

/**
 * The strokes of each letter. A stroke is a row of points, a point two
 * characters: x from 0 to 4, y from 0 (the line) to 6 (a capital's top);
 * `a` and `b` are one and two below the line.
 */
const STROKES: Record<string, string> = {
  A: "00 26 40|12 32",
  B: "00 06 36 45 44 33 03|33 42 41 30 00",
  C: "45 36 16 05 01 10 30 41",
  D: "00 06 26 44 42 20 00",
  E: "46 06 00 40|03 33",
  F: "46 06 00|03 33",
  G: "45 36 16 05 01 10 30 41 43 23",
  H: "00 06|40 46|03 43",
  I: "16 36|26 20|10 30",
  J: "46 41 30 10 01",
  K: "00 06|46 02|13 40",
  L: "06 00 40",
  M: "00 06 23 46 40",
  N: "00 06 40 46",
  O: "16 05 01 10 30 41 45 36 16",
  P: "00 06 36 45 44 33 03",
  Q: "16 05 01 10 30 41 45 36 16|22 40",
  R: "00 06 36 45 44 33 03|23 40",
  S: "45 36 16 05 04 13 33 42 41 30 10 01",
  T: "06 46|26 20",
  U: "06 01 10 30 41 46",
  V: "06 20 46",
  W: "06 10 23 30 46",
  X: "00 46|06 40",
  Y: "06 23 46|23 20",
  Z: "06 46 00 40",
  a: "04 34 43 40 10 01 02 12 42",
  b: "06 00 30 41 43 34 04",
  c: "44 14 03 01 10 40",
  d: "46 40 10 01 03 14 44",
  e: "02 42 43 34 14 03 01 10 40",
  f: "36 26 15 10|04 34",
  g: "44 14 03 01 10 40|44 4a 3b 0b",
  h: "06 00|04 34 43 40",
  i: "24 20|26 26",
  j: "24 2a 1b 0b|26 26",
  k: "06 00|34 02|12 30",
  l: "16 11 20 30",
  m: "00 04 14 23 20|23 34 43 40",
  n: "00 04 34 43 40",
  o: "14 03 01 10 30 41 43 34 14",
  p: "0b 04 34 43 41 30 00",
  q: "4b 44 14 03 01 10 40",
  r: "00 04|02 24 34",
  s: "44 14 03 12 32 41 30 00",
  t: "16 11 20 30|04 34",
  u: "04 01 10 40|44 40",
  v: "04 20 44",
  w: "04 10 23 30 44",
  x: "00 44|04 40",
  y: "04 20|44 20 0b",
  z: "04 44 00 40",
  "0": "16 05 01 10 30 41 45 36 16|11 35",
  "1": "05 26 20|10 30",
  "2": "05 16 36 45 44 00 40",
  "3": "05 16 36 45 44 33 13|33 42 41 30 10 01",
  "4": "30 36 02 42",
  "5": "46 06 03 33 42 41 30 00",
  "6": "46 16 05 01 10 30 41 42 33 03",
  "7": "06 46 10",
  "8": "13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33",
  "9": "00 30 41 45 36 16 05 04 13 43",
  ".": "20 20",
  ",": "21 1a",
  ":": "21 21|24 24",
  ";": "21 1a|24 24",
  "-": "13 33",
  _: "00 40",
  "+": "03 43|25 21",
  "=": "02 42|04 44",
  "/": "00 46",
  "\\": "06 40",
  "(": "36 25 21 30",
  ")": "16 25 21 10",
  "#": "10 16|30 36|02 42|04 44",
  "%": "00 46|06 15|31 40",
  "&": "40 04 05 16 25 24 02 01 10 20 42",
  "'": "26 25",
  '"': "16 15|36 35",
  "!": "26 22|20 20",
  "?": "05 16 36 45 44 22|20 20",
  "*": "13 35|15 33|24 24",
  "<": "45 03 41",
  ">": "05 43 01",
  "°": "16 05 14 25 16",
  Ø: "16 05 01 10 30 41 45 36 16|00 46",
  "×": "11 33|13 31",
  "½": "05 16 13|01 45|33 43 42 30 40",
  "¼": "05 16 13|01 45|43 32 42|41 40",
  Ä: "00 24 40|11 31|06 06|46 46",
  Ö: "14 03 01 10 30 41 43 34 14|16 16|36 36",
  Ü: "04 01 10 30 41 44|16 16|36 36",
  ä: "04 34 43 40 10 01 02 12 42|16 16|36 36",
  ö: "14 03 01 10 30 41 43 34 14|16 16|36 36",
  ü: "04 01 10 40|44 40|16 16|36 36",
  ß: "00 05 16 26 35 34 23 32 31 20 10",
};
/** Drawn for a character the font does not have. */
const UNKNOWN = "00 06 46 40 00";

/** The height of a capital and the step to the next letter, in the font's units. */
const CAP = 6;
const BELOW = 2;
const ADVANCE = 5.6;
/** The width of a stroke, in the font's units. */
const STROKE = 0.95;
/** Segments of a stroke's round end. */
const ROUND = 12;
/** The short lines of one curve. */
const CURVE = 5;
/** Drawn for a letter an outline font does not have: a frame. */
const NO_LETTER = "420m40 0l340 0l0 600l-340 0zm60 60l0 480l220 0l0-480z";

/** The strokes of a line of text as rows of points, the first letter at 0, 0. */
export function strokes(text: string): Vec2[][] {
  return [...text].flatMap((char, i) => {
    if (char === " ") return [];
    return (STROKES[char] ?? UNKNOWN).split("|").map((stroke) =>
      stroke.split(" ").map((point): Vec2 => {
        const y = point[1] ?? "0";
        return [Number(point[0]) + i * ADVANCE, y === "a" ? -1 : y === "b" ? -2 : Number(y)];
      }),
    );
  });
}

/** One stroke's piece from `a` to `b` with round ends, anticlockwise. */
function bar(a: Vec2, b: Vec2): Vec2[] {
  const along = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return Array.from({ length: ROUND + 2 }, (_, i): Vec2 => {
    const second = i > ROUND / 2;
    const turn = along + Math.PI / 2 + ((i - (second ? 1 : 0)) * 2 * Math.PI) / ROUND;
    const [x, y] = second ? b : a;
    return [x + (Math.cos(turn) * STROKE) / 2, y + (Math.sin(turn) * STROKE) / 2];
  });
}

/** The outlines of one letter of a font, their curves as short lines. */
function outline(path: string, from: number): Vec2[][] {
  const loops: Vec2[][] = [];
  let [x, y] = [from, 0];
  for (const [, command, numbers = ""] of path.matchAll(/([mlqcz])([^mlqcz]*)/g)) {
    const n = (numbers.match(/-?\d+/g) ?? []).map(Number);
    const point = (i: number): Vec2 => [x + (n[i] ?? 0), y + (n[i + 1] ?? 0)];
    const loop = loops.at(-1);
    if (command === "m") loops.push([point(0)]);
    else if (command === "l") loop?.push(point(0));
    else if (command === "q" || command === "c") {
      const p: Vec2[] = [[x, y], ...(command === "q" ? [0, 2] : [0, 2, 4]).map(point)];
      const weights = command === "q" ? [1, 2, 1] : [1, 3, 3, 1];
      for (let i = 1; i <= CURVE; i++) {
        const t = i / CURVE;
        const at = (axis: 0 | 1) =>
          p.reduce(
            (sum, q, k) =>
              sum + q[axis] * (weights[k] ?? 0) * t ** k * (1 - t) ** (p.length - 1 - k),
            0,
          );
        loop?.push([at(0), at(1)]);
      }
    }
    if (n.length > 1) [x, y] = point(n.length - 2);
  }
  // Fonts differ in which way round they draw; here what is filled goes anticlockwise.
  const area = loops.reduce((sum, l) => sum + signedArea(l), 0);
  return area < 0 ? loops.map((l) => l.toReversed()) : loops;
}

/**
 * A text as it is drawn. An accent that was typed by itself is part of its letter; a space that
 * keeps words together or is narrow, as copied texts have it, is a plain one; and marks that only
 * say which way to read are not there.
 */
const composed = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\u00a0\u202f\u2009]/g, " ")
    .replace(/[\u200e\u200f\u061c]/g, "");

/**
 * The letters of a text that a font lacks, each once: a frame is drawn for them, which a program
 * has to tell. Like `textArt` and `capitalOf` it needs all outlines, about 440 kB: call them where
 * the solids are made, or the page gets the fonts a second time.
 */
export const missingLetters = (text: string, font: Font): string[] => {
  const known = OUTLINES[font] ?? STROKES;
  return [...new Set(composed(text))].filter((c) => !/[ \r\n]/.test(c) && !(c in known));
};

/** Says which letters of a text are printed as frames, and the values for it; undefined for none. */
export const lettersNote = (
  text: string,
  font: Font,
): [said: string, line: string, letters: string] | undefined => {
  const missing = missingLetters(text, font);
  const [line = ""] = text.trim().split("\n");
  return missing.length === 0
    ? undefined
    : ["The text “{0}” has letters that this font lacks: {1}", line, missing.join(" ")];
};

/** How high a capital is, in the units of the font. */
export const capitalOf = (font: Font): number => (OUTLINES[font] ? CAPITAL : CAP);

/** From line to line, in heights of a capital. */
const LINE = 1.6;

/**
 * A text as outlines, a line for each line of it; undefined when there is nothing to draw.
 * The first line stands on y = 0.
 */
export function textArt(
  text: string,
  font: Font,
  align: "left" | "middle" | "right" = "middle",
): Art | undefined {
  const lines = composed(text)
    .split(/\r?\n/)
    .flatMap((line, i) => {
      const art = lineArt(line, font);
      return art ? [{ art, down: i * LINE * capitalOf(font) }] : [];
    });
  const [first] = lines;
  if (!first || lines.length === 1) return first?.art;
  const wide = Math.max(...lines.map(({ art }) => art.x1 - art.x0));
  const part = { left: 0, middle: 0.5, right: 1 }[align];
  const polygons = lines.flatMap(({ art, down }) => {
    const aside = part * (wide - (art.x1 - art.x0)) - art.x0;
    return art.layers.flatMap((l) =>
      l.polygons.map((p) => p.map(([x, y]): Vec2 => [x + aside, y - down])),
    );
  });
  return {
    layers: [{ polygons, depth: 1 }],
    x0: 0,
    x1: wide,
    y0: Math.min(...lines.map(({ art, down }) => art.y0 - down)),
    y1: Math.max(...lines.map(({ art, down }) => art.y1 - down)),
  };
}

function lineArt(text: string, font: Font): Art | undefined {
  const outlines = OUTLINES[font];
  if (!outlines) {
    const lines = strokes(text);
    if (lines.length === 0) return undefined;
    const polygons = lines.flatMap((line) =>
      line.slice(0, -1).map((a, i) => bar(a, line[i + 1] ?? a)),
    );
    const deep = lines.some((l) => l.some(([, y]) => y < 0)) ? BELOW : 0;
    const r = STROKE / 2;
    return {
      layers: [{ polygons, depth: 1 }],
      x0: -r,
      x1: ([...text].length - 1) * ADVANCE + 4 + r,
      y0: -deep - r,
      y1: CAP + r,
    };
  }
  let x = 0;
  const polygons = [...text].flatMap((letter) => {
    const glyph = outlines[letter] ?? NO_LETTER;
    const at = x;
    x += Number.parseInt(glyph, 10);
    return outline(glyph, at);
  });
  if (polygons.length === 0) return undefined;
  const layers = [{ polygons, depth: 1 }];
  const b = boundsOf(layers);
  // Words with and without umlauts or tails still get letters of one size where they can.
  return { layers, ...b, y0: Math.min(0, b.y0), y1: Math.max(CAPITAL, b.y1) };
}

// For a program's tests: small pictures, written as they look.
import type { Pixels } from "../print/picture.ts";

type Rgba = readonly [r: number, g: number, b: number, a: number];
const INKS: Readonly<Record<string, Rgba>> = {
  "#": [0, 0, 0, 255],
  "+": [128, 128, 128, 255],
  ".": [255, 255, 255, 255],
  " ": [255, 255, 255, 0],
};

/**
 * A picture from rows of characters, each `zoom` pixels wide and high: `#` is black, `+`
 * grey, a point white, a space see-through, or as `colours` says.
 */
export function pixels(
  rows: readonly string[],
  zoom = 1,
  colours: Readonly<Record<string, Rgba>> = {},
): Pixels {
  const inks = { ...INKS, ...colours };
  const [height, width] = [rows.length * zoom, (rows[0] ?? "").length * zoom];
  const data = Array.from({ length: width * height }, (_, i) => {
    const c = rows[Math.floor(Math.floor(i / width) / zoom)]?.[Math.floor((i % width) / zoom)];
    const ink = c === undefined ? undefined : inks[c];
    if (!ink) throw new Error(`no colour for "${c ?? "a row that is too short"}"`);
    return ink;
  }).flat();
  return { width, height, data };
}

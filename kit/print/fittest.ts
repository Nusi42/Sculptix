// Fit tests: a small print of one piece, and its counterpart with five values of a
// setting, each written on it. The program makes the pieces; here is what they share.
// Every solid is made with the kernel of the caller, as those of two cannot be joined.
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { textArt } from "./text.ts";

type Kernel = Pick<ManifoldToplevel, "CrossSection" | "Manifold">;

/** How many values a test has. */
const COUNT = 5;
/** How deep a value is cut into a piece, or how high it stands on a tag, in mm. */
export const FIT_TEXT = 0.4;
/** The flat piece a value stands on, in mm. */
export const FIT_TAG = { wide: 17, deep: 8, high: 1.2 } as const;
/** Between the text of a tag and its ends. */
const EDGE = 0.6;
/** How far the text reaches into its tag, so that both are one solid. */
const OVER = 0.05;

/**
 * Five values, `step` apart, around the one that is set and inside its limits, in
 * hundredths. `step` is what a printer can make a difference of, which may be more than
 * that of the setting.
 */
export function fitValues(o: { value: number; min: number; max: number; step: number }): number[] {
  const { value, min, max, step } = o;
  if (!(step >= 0.01)) throw new Error(`a fit test cannot have steps of ${step}`);
  const all = (COUNT - 1) * step;
  if (max - min < all - 1e-9) throw new Error(`no ${COUNT} steps of ${step} in ${min} to ${max}`);
  const first = Math.min(Math.max(min, value - all / 2), max - all);
  return Array.from({ length: COUNT }, (_, i) => Math.round((first + i * step) * 100) / 100);
}

/** A value to write, `size` high, its middle at 0, 0. */
export function writtenValue(k: Kernel, value: number, size: number): CrossSection {
  const art = textArt(String(value), "strokes");
  if (!art) throw new Error(`nothing to write for ${value}`);
  const text = new k.CrossSection(art.layers.flatMap((l) => l.polygons));
  // The box of the art has room for the whole width of a sign, which a minus does not fill.
  const { min, max } = text.bounds();
  const scale = size / (max[1] - min[1]);
  return text.translate([-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2]).scale([scale, scale]);
}

/**
 * A flat piece on the print bed with a value on it, to join to what is tested. It goes from
 * `x` to the right, with its middle at y = 0; a long value is written smaller.
 */
export function valueTag(k: Kernel, value: number, x: number): Manifold {
  const { wide, deep, high } = FIT_TAG;
  const text = writtenValue(k, value, 5);
  const { min, max } = text.bounds();
  const fits = Math.min(1, (wide - 2 * EDGE) / (max[0] - min[0]));
  return k.Manifold.cube([wide, deep, high])
    .translate([-wide / 2, -deep / 2, 0])
    .add(
      text
        .scale([fits, fits])
        .extrude(FIT_TEXT + OVER)
        .translate([0, 0, high - OVER]),
    )
    .translate([x + wide / 2, 0, 0]);
}

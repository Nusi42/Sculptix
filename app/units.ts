// Millimetres or inches: which of them the page shows and reads. A design always holds mm.
import { roughLength, type LengthUnit } from "../kit/print/lengths.ts";

const STORED = "Sculptix.unit";

const stored = (): LengthUnit => {
  try {
    return localStorage.getItem(STORED) === "in" ? "in" : "mm";
  } catch {
    return "mm";
  }
};
let now = stored();

export const unit = (): LengthUnit => now;
export function chooseUnit(to: LengthUnit): void {
  now = to;
  try {
    localStorage.setItem(STORED, to);
  } catch {
    // It counts until the page is closed.
  }
}

/** A length with its unit. */
export const length = (mm: number): string => roughLength(mm, now);
/** "150 × 112.5 mm" */
export const sizes = (all: readonly number[]): string =>
  all.map((mm, i) => (i < all.length - 1 ? length(mm).replace(/ .*/, "") : length(mm))).join(" × ");

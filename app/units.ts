// Millimetres or inches: which of them the page shows and reads. A design always holds mm.
import { formatLength, roughLength, roughSize, type LengthUnit } from "../kit/print/lengths.ts";
import { keep, kept } from "../kit/work/store.ts";

const STORED = "Sculptix.unit";
let now: LengthUnit = kept(STORED) === "in" ? "in" : "mm";

export const unit = (): LengthUnit => now;
export function chooseUnit(to: LengthUnit): void {
  now = to;
  keep(STORED, to);
}

/** A length with its unit. */
export const length = (mm: number): string => roughLength(mm, now);
/** The same for what is set in parts of a millimetre. */
export const exactly = (mm: number): string => `${formatLength(mm, now)} ${now}`;
/** "150 × 112.5 mm" */
export const sizes = (all: readonly number[]): string => roughSize(all, now);

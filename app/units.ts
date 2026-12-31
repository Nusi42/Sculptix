// Millimetres or inches: which of them the page shows and reads. A design always holds mm.
import { formatLength, roughLength, roughSize } from "../kit/print/lengths.ts";
import { ownUnit } from "../kit/work/unit.ts";

export const units = ownUnit("Sculptix.unit");
export const unit = units.get;

/** A length with its unit. */
export const length = (mm: number): string => roughLength(mm, unit());
/** The same for what is set in parts of a millimetre. */
export const exactly = (mm: number): string => `${formatLength(mm, unit())} ${unit()}`;
/** "150 × 112.5 mm" */
export const sizes = (all: readonly number[]): string => roughSize(all, unit());

// Millimetres or inches: which of them the page shows and reads. A design always holds mm.
import { formatLength, roughLength, roughSize } from "../kit/print/lengths.ts";
import { ownUnit } from "../kit/work/unit.ts";

/** Whether anything is kept under names that begin so. */
function visited(name: string): boolean {
  try {
    return Object.keys(localStorage).some((key) => key.startsWith(name));
  } catch {
    return false;
  }
}

/** What was kept says that somebody was here before; until version 1.4 the page showed mm. */
const before = visited("Sculptix.") ? "mm" : undefined;
let changed = (): void => undefined;
/** Runs after somebody has chosen the other one. */
export const onUnit = (f: () => void): void => {
  changed = f;
};
export const units = ownUnit("Sculptix.unit", {
  before,
  changed: () => {
    changed();
  },
});
/** The work of an earlier visit came to light, which kept nothing else: it was made in mm. */
export const wasHere = (): void => {
  if (before === undefined && unit() === "in") units.put("mm");
};
export const unit = units.get;

/** A length with its unit. */
export const length = (mm: number): string => roughLength(mm, unit());
/** The same for what is set in parts of a millimetre. */
export const exactly = (mm: number): string => `${formatLength(mm, unit())} ${unit()}`;
/** "150 × 112.5 mm" */
export const sizes = (all: readonly number[]): string => roughSize(all, unit());

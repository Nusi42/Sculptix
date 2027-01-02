// Millimetres or inches: which of them the page shows and reads. A design always holds mm.
import { ownLengths, unitBefore } from "../kit/work/unit.ts";

/** Who was here before has seen mm, which the page showed to everybody until version 1.4. */
const own = ownLengths("Sculptix.unit", { before: await unitBefore("Sculptix", "last") });
export const { unit: units, onUnit } = own;
export const unit = units.get;
/** A length with its unit; the other is for what is set in parts of a millimetre. */
export const { rough: length, exact: exactly } = own;
/** "150 × 112.5 mm" */
export const { sizes } = own;

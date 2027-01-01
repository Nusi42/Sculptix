// Millimetres or inches: which of them the page shows and reads. A design always holds mm.
import { browserStore } from "../kit/work/database.ts";
import { visited } from "../kit/work/store.ts";
import { ownLengths } from "../kit/work/unit.ts";

/** Who was here before has seen mm, which the page showed to everybody until version 1.4. */
const before = visited("Sculptix.") || (await browserStore("Sculptix").kept("last")) !== undefined;

const own = ownLengths("Sculptix.unit", { before: before ? "mm" : undefined });
export const { unit: units, onUnit } = own;
export const unit = units.get;
/** A length with its unit; the other is for what is set in parts of a millimetre. */
export const { rough: length, exact: exactly } = own;
/** "150 × 112.5 mm" */
export const { sizes } = own;

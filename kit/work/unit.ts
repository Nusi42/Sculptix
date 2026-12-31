// Whether this user wants millimetres or inches, for `lengthChoice`; it is theirs, not the work's.
import type { LengthUnit } from "../print/lengths.ts";
import { keep, kept } from "./store.ts";

/** Kept in the browser under `storedAs`; `changed` runs after another choice. */
export function ownUnit(
  storedAs: string,
  changed: () => void = () => undefined,
): { get: () => LengthUnit; put: (to: LengthUnit) => void } {
  let now: LengthUnit = kept(storedAs) === "in" ? "in" : "mm";
  return {
    get: () => now,
    put: (to) => {
      now = to;
      keep(storedAs, to);
      changed();
    },
  };
}

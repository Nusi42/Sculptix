// Whether this user wants millimetres or inches, for `lengthChoice`; it is theirs, not the work's.
import type { LengthUnit } from "../print/lengths.ts";
import { keep, kept } from "./store.ts";

/**
 * Kept in the browser under `storedAs`. Until somebody chooses it is `before`, what an earlier
 * visit showed or a version before kept, and for who was never here what their country uses.
 * `changed` runs after another choice.
 */
export function ownUnit(
  storedAs: string,
  o: { before: LengthUnit | undefined; changed: () => void },
): { get: () => LengthUnit; put: (to: LengthUnit) => void } {
  const was = kept(storedAs);
  let now: LengthUnit =
    was === "in" || was === "mm"
      ? was
      : (o.before ?? (/^en-(US|LR)$/i.test(navigator.language) ? "in" : "mm"));
  // The next visit is not the first one any more.
  if (was !== now) keep(storedAs, now);
  return {
    get: () => now,
    put: (to) => {
      now = to;
      keep(storedAs, to);
      o.changed();
    },
  };
}

// What a print takes: of each filament, and altogether.
import { estimate, printedVolume, type Estimate } from "../kit/print/estimate.ts";
import type { Built } from "./build.ts";
import type { Design } from "./design.ts";
import { isChanging } from "./filaments.ts";

/** Whether it is printed without infill: light or the colours would tell. */
const isSolid = (s: Design): boolean =>
  s.style === "lithophane" ||
  s.style === "bands" ||
  (s.style === "one" && isChanging(s.filaments[s.bodyFilament]));

export interface Taken {
  all: Estimate;
  /** For each of `Built.slots`. */
  slots: Estimate[];
}

/** For so many copies, on so many plates. */
export function takenBy(built: Built, s: Design, copies: number, plates: number): Taken {
  const solid = isSolid(s);
  const printed = built.slots.map(() => 0);
  for (const { parts, count } of built.pieces)
    for (const { slot, volume, surface } of parts)
      printed[slot] += (solid ? volume : printedVolume(volume, surface)) * count * copies;
  return {
    all: estimate(
      printed.reduce((a, b) => a + b, 0),
      plates,
    ),
    slots: printed.map((v) => estimate(v, 0)),
  };
}

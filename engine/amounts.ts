// What a print takes: of each filament, and altogether.
import {
  estimate,
  filamentChanges,
  MATERIALS,
  printedVolume,
  type Estimate,
  type Material,
} from "../kit/print/estimate.ts";
import type { Built } from "./build.ts";
import { changedByHand, type Design } from "./design.ts";
import type { changesOf } from "./files.ts";
import type { Layout } from "../kit/print/plates.ts";
import { isChanging } from "../kit/print/spool.ts";

/** Whether it is printed without infill: light or the colours would tell. */
const isSolid = (s: Design): boolean =>
  s.style === "lithophane" ||
  s.style === "bands" ||
  (s.style === "one" && isChanging(s.filaments[s.bodyFilament]));

/** So deep below its surface a relief is solid, in mm, as Bambu Studio slices it. */
const SHELL = 0.85;
/**
 * What is laid down in mm³ per second, by the height of the layers in mm: thin ones take
 * longer, and a ball, with few corners, is quicker than a relief that lies.
 */
const flow = (s: Design): number => (s.ball ? 26 : 18.5) * Math.sqrt(s.layer);

/** As the kit calls it. */
const madeOf = ({ material }: Design): Material =>
  (Object.keys(MATERIALS) as Material[]).find((name) => name.toLowerCase() === material) ?? "PLA";

/** So many metres of filament hold this volume, in mm³. */
export const metresOf = (volume: number): number => estimate(volume, 0, 1, "PLA").metres;

export interface Taken {
  all: Estimate;
  /** For each filament of the print. */
  slots: Estimate[];
}

/** For so many copies, on so many plates. */
export function takenBy(
  built: Built,
  s: Design,
  copies: number,
  plates: number,
  { changes, slots }: ReturnType<typeof changesOf> = { changes: [], slots: built.slots },
): Taken {
  const solid = isSolid(s);
  const printed = slots.map(() => 0);
  for (const { parts, count, bands } of built.pieces)
    if (bands && changes.length > 0)
      bands.forEach((volume, i) => {
        printed[i === 0 ? 0 : changes[i - 1].filament - 1] += volume * count * copies;
      });
    else
      for (const { slot, volume, surface } of parts)
        printed[slot] += (solid ? volume : printedVolume(volume, surface, SHELL)) * count * copies;
  return {
    all: estimate(
      printed.reduce((a, b) => a + b, 0),
      plates,
      flow(s),
      madeOf(s),
    ),
    slots: printed.map((v) => estimate(v, 0, flow(s), madeOf(s))),
  };
}

/** How often the filament is changed on all the plates, by a printer with one nozzle or by hand. */
export function changesIn(built: Built, layout: Pick<Layout, "items">, s: Design): number {
  const byHand = changedByHand(s);
  if (!byHand && built.slots.length < 2) return 0;
  const plates = new Map<number, Set<number>>();
  for (const { plate, thing } of layout.items)
    plates.set(plate, (plates.get(plate) ?? new Set()).add(thing));
  // The same things beside each other change in the same layers, and many plates are alike.
  const known = new Map<string, number>();
  let sum = 0;
  for (const things of plates.values()) {
    if (byHand) {
      // Each change that something on the plate is high enough for.
      sum += Math.max(
        0,
        ...[...things].map((i) => built.pieces[i].bands?.findLastIndex((v) => v > 0) ?? 0),
      );
      continue;
    }
    const key = [...things].sort((a, b) => a - b).join();
    const times =
      known.get(key) ??
      filamentChanges(
        [
          [...things].flatMap((i) =>
            built.pieces[i].parts.map((part) => ({ ...part, filament: part.slot })),
          ),
        ],
        s.layer,
      );
    known.set(key, times);
    sum += times;
  }
  return sum;
}

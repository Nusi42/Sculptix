// What the pieces of a design have to do with the print beds; the kit lays them out.
import { fitsBed, layOut, onPlates, sortOf, type Layout } from "../kit/print/plates.ts";
import type { Bed } from "../kit/print/printers.ts";
import type { Piece } from "./build.ts";
import { changedByHand, frameWide, ofOneFilament, type Design } from "./design.ts";

/** The depth of the strip at the back that a prime tower gets, in mm. */
const TOWER = 45;
/** What a tile leaves free on each side of the bed, in mm. */
export const MARGIN = 4;

/** Whether the printer changes colours by itself, for which a slicer adds a prime tower. */
export const needsTower = (s: Design): boolean =>
  s.filaments.length > 1 && !ofOneFilament(s) && !changedByHand(s);

/** The part of the bed that pieces may use. */
export function bedFor(s: Design): Bed {
  return { bedWidth: s.bedWidth, bedDepth: s.bedDepth - (s.tower && needsTower(s) ? TOWER : 0) };
}

/** Whether something of this size has room on the bed with a margin around it. */
export function fits(s: Design, w: number, h: number): boolean {
  const { bedWidth, bedDepth } = bedFor(s);
  return fitsBed(w, h, { bedWidth: bedWidth - 2 * MARGIN, bedDepth: bedDepth - 2 * MARGIN });
}

/** Whether a print of this height needs no tiles, as far as its picture tells; frames come on top. */
export function inOnePiece(s: Design, high: number): boolean {
  if (s.split !== "fit") return s.split === "none" || s.across * s.down === 1;
  const frames = 2 * frameWide(s);
  return fits(s, s.width + frames, high + frames);
}

/** What lies on each plate, the first plate first. */
export const itemsOn = ({ items }: Pick<Layout, "items">): Layout["items"][] =>
  onPlates(items, (p) => p.plate);

/** The pieces on their plates, as often as the design says. */
export const platesOf = (
  pieces: readonly Pick<Piece, "size" | "count" | "parts">[],
  s: Design,
  { copies, apart }: Pick<Design, "copies" | "apart"> = s,
): Layout =>
  layOut(
    pieces.map(({ size: [w, d], count, parts }) => ({
      ...{ low: [0, 0], high: [w, d], count: count * copies },
      // A mixing nozzle makes all its colours of the same filaments.
      ...(s.oneFilament && s.style !== "nozzle" && { sort: sortOf(parts.map((p) => p.slot)) }),
    })),
    bedFor(s),
    { apart },
  );

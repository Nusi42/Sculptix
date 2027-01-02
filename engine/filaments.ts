// Filaments: plain ones, and those that change their colour along the spool.
import type { Finish, Spool } from "../kit/print/colour.ts";
import { guessedDistance } from "../kit/print/film.ts";
import { isChanging } from "../kit/print/spool.ts";

export interface Filament extends Spool {
  name: string;
  /** Through how many mm a tenth of the light still gets. */
  distance: number;
  finish: Finish;
  /** Empty for a plain filament. */
  cycle: string[];
}

export const plain = (name: string, colour: string, distance?: number): Filament => ({
  name,
  colour,
  distance: distance ?? guessedDistance(colour, "matt"),
  finish: "matt",
  cycle: [],
  metres: 1,
});

/**
 * Those that a picture can be split into, with their places in the list: one that changes along the
 * spool has no colour to count on.
 */
export const steadyIn = (all: readonly Filament[]): (Filament & { i: number })[] =>
  all.map((f, i) => ({ ...f, i })).filter((f) => !isChanging(f));

/** Sets to begin with. */
export const SETS: Readonly<Record<string, readonly Filament[]>> = {
  "Black, grey, white": [
    plain("Black", "#161616", 0.6),
    plain("Grey", "#7d7f82", 1.6),
    plain("White", "#f4f4f0", 5),
  ],
  "Cyan, magenta, yellow, white": [
    plain("White", "#f7f7f3", 5),
    plain("Cyan", "#0086d6", 2.4),
    plain("Magenta", "#ec008c", 2.2),
    plain("Yellow", "#f4ee2a", 5.5),
  ],
  "Red, yellow, blue, white": [
    plain("White", "#f7f7f3", 5),
    plain("Red", "#c12e1f", 1.4),
    plain("Yellow", "#fec600", 4),
    plain("Blue", "#0a2989", 0.9),
  ],
  "Earth and stone": [
    plain("Dark brown", "#3b2418", 0.7),
    plain("Terracotta", "#b15533", 1.6),
    plain("Sand", "#d9b98a", 3.2),
    plain("Ivory", "#f3ead6", 4.6),
  ],
};

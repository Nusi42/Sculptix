// Filaments: plain ones, and those that change their colour along the spool.
import { linear, rgbOf, type Finish, type Spool } from "../kit/print/colour.ts";

export interface Filament extends Spool {
  name: string;
  /** Through how many mm a tenth of the light still gets. */
  distance: number;
  finish: Finish;
  /** Empty for a plain filament. */
  cycle: string[];
}

/** A guess from the colour, for when nothing better is known: dark ones hide more. */
export function guessedDistance(colour: string): number {
  const [r, g, b] = rgbOf(colour);
  const light = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  const strong = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  return Math.round((0.6 + 4.6 * light ** 0.8 + 1.2 * strong * (0.3 + light)) * 10) / 10;
}

export const plain = (name: string, colour: string, distance?: number): Filament => ({
  name,
  colour,
  distance: distance ?? guessedDistance(colour),
  finish: "matt",
  cycle: [],
  metres: 1,
});

export const changing = (name: string, cycle: string[], metres: number): Filament => ({
  ...plain(name, cycle[0]),
  cycle,
  metres,
});

export const isChanging = (f: Filament): boolean => f.cycle.length > 1;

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
  "Rainbow spool": [
    changing("Rainbow", ["#e03a3e", "#f58220", "#fdd017", "#4cb648", "#1f7fd1", "#7a3fa0"], 1.2),
  ],
  "Sunset spool": [changing("Sunset", ["#2c1e5c", "#a8326e", "#f2683c", "#fbc55b"], 3)],
};

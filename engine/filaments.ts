// Filaments: plain ones, and those that change their colour along the spool.
import { hex, rgbOf, type Rgb } from "../kit/print/colour.ts";
import { linear, unlinear } from "./colour.ts";

export interface Filament {
  name: string;
  colour: string;
  /** Through how many mm a tenth of the light still gets. */
  distance: number;
  /** The colours along the spool, over and over; empty for a plain filament. */
  cycle: string[];
  /** Metres from one colour of the cycle to the next. */
  metres: number;
}

export const DIAMETER = 1.75;
/** The volume of one metre, in mm³. */
export const PER_METRE = (DIAMETER / 2) ** 2 * Math.PI * 1000;
/** Grams in a mm³ of PLA. */
export const DENSITY = 0.00124;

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

/** The colour of a changing filament `metres` after its cycle began. */
export function colourAlong(f: Filament, metres: number): Rgb {
  if (!isChanging(f)) return rgbOf(f.colour);
  const n = f.cycle.length;
  const at = (((metres / Math.max(0.01, f.metres)) % n) + n) % n;
  const i = Math.floor(at);
  const [a, b] = [rgbOf(f.cycle[i]), rgbOf(f.cycle[(i + 1) % n])];
  const t = at - i;
  const between = (k: 0 | 1 | 2) => unlinear(linear(a[k]) * (1 - t) + linear(b[k]) * t);
  return [between(0), between(1), between(2)];
}

/** The mean colour, for places where one has to do. */
export function usualColour(f: Filament): string {
  if (!isChanging(f)) return f.colour;
  const all = f.cycle.map(rgbOf);
  const mean = (k: 0 | 1 | 2) =>
    unlinear(all.reduce((sum, c) => sum + linear(c[k]), 0) / all.length);
  return hex([mean(0), mean(1), mean(2)]);
}

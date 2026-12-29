// Common printers and the bed they really have for one part, in mm: width by
// depth as in the slicers' profiles (Bambu Studio, OrcaSlicer) and the makers'
// pages, December 2026. Where a corner stays free, the smaller size that has
// none of it is given; with two nozzles, what one of them reaches.

export interface Printer {
  name: string;
  width: number;
  depth: number;
}
/** The bed that parts are laid out on, in mm. */
export interface Bed {
  bedWidth: number;
  bedDepth: number;
}
const square = (name: string, side: number): Printer => ({ name, width: side, depth: side });
const bed = (name: string, width: number, depth: number): Printer => ({ name, width, depth });

export const PRINTERS: Readonly<Record<string, readonly Printer[]>> = {
  "Bambu Lab": [
    square("A1", 256),
    square("A1 mini", 180),
    bed("A2L", 330, 320),
    bed("H2C", 325, 320),
    bed("H2D, H2D Pro", 325, 320),
    bed("H2S", 340, 320),
    bed("H3C", 330, 320),
    bed("P1P, P1S", 238, 256),
    square("P2S", 256),
    square("P3C", 256),
    bed("X1, X1C, X1E", 238, 256),
    square("X2D", 256),
  ],
  Prusa: [
    bed("MK3S, MK3.5, MK4, MK4S", 250, 210),
    bed("CORE One", 250, 220),
    square("CORE One L", 300),
    square("MINI, MINI+", 180),
    square("XL", 360),
  ],
  Creality: [
    square("Ender-3, Pro, V2, V3, V3 SE, V3 KE, V4", 220),
    square("Ender-3 S1 Plus, V3 Plus", 300),
    square("Ender-5, Pro, S1", 220),
    square("Ender-5 Plus", 350),
    square("Ender-5 Max", 400),
    square("Hi", 260),
    square("K1, K1C, K1 SE", 220),
    square("K1 Max", 300),
    square("K2", 260),
    square("K2 Pro", 300),
    square("K2 Plus", 350),
    bed("K2 SE", 220, 215),
    square("SPARKX i7", 260),
  ],
  Elegoo: [
    bed("Centauri, Carbon, 2, Carbon 2", 246, 256),
    square("Neptune 4, 4 Pro", 225),
    square("Neptune 4 Plus", 320),
    square("Neptune 4 Max", 420),
  ],
  Anycubic: [
    square("Kobra 2, Neo, Pro", 220),
    square("Kobra 2 Plus", 320),
    square("Kobra 2 Max", 420),
    square("Kobra 3, 3 V2", 250),
    square("Kobra 3 Max", 420),
    square("Kobra S1", 250),
    square("Kobra S1 Max", 350),
    square("Kobra X", 260),
  ],
  Flashforge: [square("Adventurer 5M, 5M Pro, AD5X", 220), square("Creator 5, 5 Pro", 256)],
  Qidi: [
    bed("Q1 Pro", 245, 240),
    bed("Q2, Q2C", 259, 270),
    bed("Plus4", 305, 282),
    square("X-Plus 3", 280),
    square("X-Max 3", 325),
  ],
  Snapmaker: [square("U1", 270)],
  Sovol: [
    square("SV06, SV06 ACE", 220),
    square("SV06 Plus, Plus ACE", 300),
    square("SV08", 350),
    square("SV08 Max", 500),
  ],
  Voron: [
    square("0.1", 120),
    square("2.4, Trident 250", 250),
    square("2.4, Trident 300", 300),
    square("2.4, Trident 350", 350),
  ],
};

const ALL = Object.entries(PRINTERS).flatMap(([maker, printers]) =>
  printers.map((p) => ({ ...p, id: `${maker} ${p.name}` })),
);

/** The bed of a printer, as settings; nothing for one that is not in the list. */
export function bedOf(id: string): Bed | undefined {
  const p = ALL.find((one) => one.id === id);
  return p && { bedWidth: p.width, bedDepth: p.depth };
}

/** The printer the list shows: the chosen one, unless its bed was changed since. */
export function printerOf(s: Bed & { printer: string }): string {
  const its = bedOf(s.printer);
  return its?.bedWidth === s.bedWidth && its.bedDepth === s.bedDepth ? s.printer : "";
}

// A card to print once: it shows how much the filaments hide.
import { PARTS, type Built, type PartMesh } from "./build.ts";
import { rgbOf, oklab, usualColour } from "../kit/print/colour.ts";
import type { Design } from "./design.ts";
import { loadKernel, trianglesOf } from "../kit/print/kernel.ts";
import { note } from "./note.ts";
import { box } from "./outline.ts";
import type { Manifold } from "manifold-3d";

/** Fields of growing thickness for each filament. */
export const STEPS = [1, 2, 3, 4, 6, 8, 11, 15] as const;
const FIELD = 11;
const FLOOR = 0.8;

/** How the card of a design is printed: once, each filament where it belongs. */
export const ofCard = (s: Design): Design => ({ ...s, copies: 1, style: "areas" });

/**
 * Stripes of the darkest and the lightest filament, and on them for every
 * filament fields of 1 to 15 layers. The first field through which the stripes
 * cannot be seen is as thick as the filament's transmission distance.
 */
export async function testCard(wasm: Uint8Array, s: Design): Promise<Built> {
  const k = await loadKernel(wasm);
  const light = s.filaments.map((f) => oklab(rgbOf(usualColour(f)))[0]);
  const dark = light.indexOf(Math.min(...light));
  const bright = light.indexOf(Math.max(...light));
  const wide = STEPS.length * FIELD + 4;
  const high = s.filaments.length * FIELD + 4;
  const floor = Math.round(FLOOR / s.layer) * s.layer + s.first;
  const bodies: Manifold[][] = s.filaments.map(() => []);
  const block = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) =>
    k.CrossSection.nonZero([box(x0, y0, x1, y1)])
      .extrude(z1 - z0)
      .translate(0, 0, z0);
  const STRIPE = FIELD / 2;
  for (let i = 0; i * STRIPE < wide; i++)
    bodies[i % 2 ? bright : dark].push(
      block(i * STRIPE, 0, Math.min(wide, (i + 1) * STRIPE), high, 0, floor),
    );
  s.filaments.forEach((_, f) => {
    STEPS.forEach((layers, i) => {
      const [x, y] = [2 + i * FIELD, high - 2 - (f + 1) * FIELD];
      bodies[f].push(
        block(x + 0.5, y + 0.5, x + FIELD - 0.5, y + FIELD - 0.5, floor, floor + layers * s.layer),
      );
    });
  });
  const parts = bodies.flatMap((own, slot): PartMesh[] => {
    if (own.length === 0) return [];
    const body = k.Manifold.union(own);
    const mesh = trianglesOf(body);
    return [
      {
        name: s.filaments[slot].name,
        slot,
        positions: mesh.positions.slice(),
        triangles: mesh.triangles.slice(),
        volume: body.volume(),
        surface: body.surfaceArea(),
      },
    ];
  });
  const size: [number, number, number] = [wide, high, floor + Math.max(...STEPS) * s.layer];
  return {
    pieces: [{ name: PARTS.card, parts, size, count: 1, tile: 0 }],
    slots: s.filaments.map((f, filament) => ({
      name: f.name,
      colour: usualColour(f),
      filament,
    })),
    cuts: { x: [], y: [] },
    notes: [
      note(
        "Print it with a layer height of {0} mm. For each filament, find the first field that hides the stripes: its thickness is the filament's transmission distance. The fields have 1, 2, 3, 4, 6, 8, 11 and 15 layers.",
        s.layer,
      ),
    ],
    size,
  };
}

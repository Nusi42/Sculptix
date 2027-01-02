// How much a print takes, roughly: a slicer knows it exactly, but only after
// the choice is made.

/** This share of what is inside is laid down, as slicers do unless told otherwise. */
export const INFILL = 0.15;
/** To heat up, level the bed and clean the nozzle, in seconds. */
const START = 360;
/** What filaments are made of, by the name that is on the spool: how much 1 cm³ weighs, in g. */
export const MATERIALS = { PLA: 1.24, PETG: 1.27, ASA: 1.07 } as const;
export type Material = keyof typeof MATERIALS;
/** The same in small letters, as designs name them. */
export const MATERIAL_NAMES: readonly Lowercase<Material>[] = (
  Object.keys(MATERIALS) as Material[]
).map((name) => name.toLowerCase() as Lowercase<Material>);
/** From about how many °C on it gets soft, as data sheets say. */
export const SOFT: Readonly<Record<Material, number>> = { PLA: 55, PETG: 65, ASA: 95 };
/** The material that a design names in small letters; PLA for one that is none of these. */
export const materialOf = (name: string): Material =>
  (Object.keys(MATERIALS) as Material[]).find((m) => m.toLowerCase() === name.toLowerCase()) ??
  "PLA";
/** The area a filament of 1.75 mm is cut through at, in mm². */
export const THREAD = Math.PI * 0.875 ** 2;
/** As many filaments as bits can say which of them a layer has. */
export const MOST_FILAMENTS = 31;

/**
 * What is laid down for a solid, in mm³: thin walls are solid, thick blocks mostly hollow.
 * `shell` is how deep below its surface it is solid, in mm. Two lines are 0.87 wide, but
 * where they meet in many corners and edges, the surface counts them twice: 0.7 comes
 * nearest to a slicer for boxes with thin walls, 0.95 for plant pots.
 */
export function printedVolume(volume: number, surface: number, shell: number): number {
  const solid = Math.min(volume, surface * shell);
  return solid + (volume - solid) * INFILL;
}

/** The volume and the surface of a closed mesh, in mm³ and mm², for `printedVolume`. */
export function measured({
  positions: p,
  triangles,
}: {
  positions: Float32Array;
  triangles: Uint32Array;
}): { volume: number; surface: number } {
  let [volume, surface] = [0, 0];
  const at = (corner: number, axis: number) => p[(triangles[corner] ?? 0) * 3 + axis] ?? 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const [ax, ay, az] = [at(i, 0), at(i, 1), at(i, 2)];
    const [bx, by, bz] = [at(i + 1, 0) - ax, at(i + 1, 1) - ay, at(i + 1, 2) - az];
    const [cx, cy, cz] = [at(i + 2, 0) - ax, at(i + 2, 1) - ay, at(i + 2, 2) - az];
    const [nx, ny, nz] = [by * cz - bz * cy, bz * cx - bx * cz, bx * cy - by * cx];
    surface += Math.hypot(nx, ny, nz) / 2;
    volume += (ax * nx + ay * ny + az * nz) / 6;
  }
  return { volume, surface };
}

export interface Estimate {
  /** What it is printed in; the weight is for this one. */
  material: Material;
  /** In g. */
  weight: number;
  /** Of filament, 1.75 mm thick. */
  metres: number;
  /** In minutes. */
  time: number;
}

/**
 * For so many mm³ laid down, in so many prints. `flow` is how many of them a printer with
 * a 0.4 nozzle lays down a second, start and stop included: 9 for boxes, 12 for plain
 * outlines, 8 for patterned ones; they were measured with PLA.
 */
export const estimate = (
  printed: number,
  prints: number,
  flow: number,
  material: Material,
): Estimate => ({
  material,
  weight: (printed / 1000) * MATERIALS[material],
  metres: printed / THREAD / 1000,
  time: (printed / flow + prints * START) / 60,
});

/**
 * What one change of the filament takes with one nozzle, purging and tower together: what
 * Bambu Studio said about four pots with 12 to 642 changes.
 */
export const CHANGE = { grams: 0.4, minutes: 1.9 };
/** The same in mm³. */
export const PURGED = (CHANGE.grams / MATERIALS.PLA) * 1000;

/**
 * Which filaments are changed to in each layer, in the order they are printed there, of those
 * that it `has`: a bit for each, and it goes on with the one the layer below ended with.
 */
export function changedTo(has: readonly number[]): number[][] {
  let last = 0;
  return Array.from(has, (now = 0) => {
    if (now === 0) return [];
    const all = Array.from({ length: MOST_FILAMENTS }, (_, i) => i).filter((i) => now & (1 << i));
    const held = last !== 0 && all.includes(last - 1);
    const order = held ? [last - 1, ...all.filter((i) => i !== last - 1)] : all;
    const first = last === 0;
    last = (order.at(-1) ?? 0) + 1;
    return held || first ? order.slice(1) : order;
  });
}

/**
 * How often a printer with one nozzle changes the filament. Each bed has the closed bodies
 * that lie on it, from 0 upwards, with the number of their filament, 0 to 30.
 */
export function filamentChanges(
  beds: readonly (readonly {
    positions: Float32Array;
    triangles: Uint32Array;
    filament: number;
  }[])[],
  layer: number,
): number {
  let sum = 0;
  for (const bodies of beds) {
    const wrong = bodies.find((b) => !(b.filament >= 0 && b.filament < MOST_FILAMENTS));
    if (wrong) throw new Error(`cannot count changes to filament ${wrong.filament}`);
    if (new Set(bodies.map((b) => b.filament)).size < 2) continue;
    // Which filaments each layer has, a bit for each.
    const has: number[] = [];
    for (const { positions: p, triangles: t, filament } of bodies)
      for (let i = 0; i < t.length; i += 3) {
        const z = [0, 1, 2].map((k) => p[3 * (t[i + k] ?? 0) + 2] ?? 0);
        const to = Math.max(...z) / layer - 0.5;
        // A closed body is in a layer where a triangle goes through its middle.
        for (let n = Math.max(0, Math.ceil(Math.min(...z) / layer - 0.5)); n < to; n++)
          has[n] = (has[n] ?? 0) | (1 << filament);
      }
    sum += changedTo(has).flat().length;
  }
  return sum;
}

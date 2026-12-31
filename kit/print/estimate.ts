// How much a print takes, roughly: a slicer knows it exactly, but only after
// the choice is made.

/** This share of what is inside is laid down, as slicers do unless told otherwise. */
const INFILL = 0.15;
/** To heat up, level the bed and clean the nozzle, in seconds. */
const START = 360;
/** Of PLA, in g/cm³. */
const DENSITY = 1.24;
/** The area a filament of 1.75 mm is cut through at, in mm². */
const THREAD = Math.PI * 0.875 ** 2;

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
  /** In g of PLA. */
  weight: number;
  /** Of filament, 1.75 mm thick. */
  metres: number;
  /** In minutes. */
  time: number;
}

/**
 * For so many mm³ laid down, in so many prints. `flow` is how many of them a printer with
 * a 0.4 nozzle lays down a second, start and stop included: 9 for boxes, 12 for plain
 * outlines, 8 for patterned ones.
 */
export const estimate = (printed: number, prints: number, flow: number): Estimate => ({
  weight: (printed / 1000) * DENSITY,
  metres: printed / THREAD / 1000,
  time: (printed / flow + prints * START) / 60,
});

// For the tests of what a program builds: whether a mesh is closed, and the kernel's file.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Triangles } from "../print/stl.ts";

/** The kernel's file for `loadKernel`, from the program's own package. */
export const kernelFile = (): Uint8Array =>
  new Uint8Array(readFileSync(fileURLToPath(import.meta.resolve("manifold-3d/manifold.wasm"))));

/**
 * The volume a mesh encloses, below 0 when its faces look inwards. Throws when it is open: each
 * edge has to be walked once each way, or as often one way as the other where bodies touch.
 */
export function closedVolume({ positions, triangles }: Triangles): number {
  const at = (corner: number, axis: number) => positions[corner * 3 + axis] ?? NaN;
  const edges = new Map<string, number>();
  let six = 0;
  for (let i = 0; i < triangles.length; i += 3) {
    const [a = 0, b = 0, c = 0] = triangles.subarray(i, i + 3);
    six +=
      at(a, 0) * (at(b, 1) * at(c, 2) - at(b, 2) * at(c, 1)) -
      at(a, 1) * (at(b, 0) * at(c, 2) - at(b, 2) * at(c, 0)) +
      at(a, 2) * (at(b, 0) * at(c, 1) - at(b, 1) * at(c, 0));
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const [key, way] = u < v ? [`${u} ${v}`, 1] : [`${v} ${u}`, -1];
      edges.set(key, (edges.get(key) ?? 0) + way);
    }
  }
  const open = [...edges.values()].filter((n) => n !== 0).length;
  if (open > 0) throw new Error(`the mesh is open at ${open} edges`);
  return six / 6;
}

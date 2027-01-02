// OBJ files, for Blender and other 3D programs, written and read.
import { encoded } from "./bytes.ts";
import type { Triangles } from "./stl.ts";

/** All bodies in one file, each by its name. The first line names the program that wrote it. */
export function writeObj(
  program: string,
  bodies: readonly (Triangles & { name: string })[],
): Uint8Array<ArrayBuffer> {
  return encoded(lines(program, bodies));
}

function* lines(
  program: string,
  bodies: readonly (Triangles & { name: string })[],
): Generator<string> {
  yield `# ${program}, millimetres\n`;
  // Corners are counted from 1, through all of the file.
  let first = 1;
  for (const { name, positions: p, triangles: t } of bodies) {
    // A name ends with its line.
    yield `o ${name.replace(/[\p{Cc}\s]+/gu, " ").trim() || "part"}\n`;
    for (let i = 0; i < p.length; i += 3)
      yield `v ${p[i] ?? 0} ${p[i + 1] ?? 0} ${p[i + 2] ?? 0}\n`;
    const corner = (i: number) => (t[i] ?? 0) + first;
    for (let i = 0; i < t.length; i += 3)
      yield `f ${corner(i)} ${corner(i + 1)} ${corner(i + 2)}\n`;
    first += p.length / 3;
  }
}

/** Reads the corners and faces of an OBJ, all its bodies as one and without colours. */
export function readObj(text: string): Triangles {
  const positions: number[] = [];
  const triangles: number[] = [];
  let sound = true;
  for (const line of text.split(/\r?\n/)) {
    const [what, ...rest] = line.trim().split(/\s+/);
    if (what === "v") {
      const place = rest.slice(0, 3).map(Number);
      sound &&= place.length === 3 && place.every(Number.isFinite);
      positions.push(...place);
    } else if (what === "f") {
      // Counted from 1, or back from the last one.
      const at = rest.map((part) => {
        const n = Number.parseInt(part, 10);
        return n < 0 ? positions.length / 3 + n : n - 1;
      });
      const [first = NaN] = at;
      for (let i = 1; i + 1 < at.length; i++) triangles.push(first, at[i] ?? NaN, at[i + 1] ?? NaN);
    }
  }
  sound &&= triangles.length > 0 && triangles.every((i) => i >= 0 && i < positions.length / 3);
  if (!sound) throw new Error("This file is damaged or of another kind.");
  return { positions: Float32Array.from(positions), triangles: Uint32Array.from(triangles) };
}

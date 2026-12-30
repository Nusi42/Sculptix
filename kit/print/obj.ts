// OBJ files, for Blender and other 3D programs.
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

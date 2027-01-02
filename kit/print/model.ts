// A 3D model from a file, whatever its format.
import { readObj } from "./obj.ts";
import { readStl, type Triangles } from "./stl.ts";

/** What `readModel` can read, for the choice of a file. */
export const MODEL_ENDINGS = [".stl", ".obj"] as const;

export const isModel = (name: string): boolean =>
  MODEL_ENDINGS.some((ending) => name.toLowerCase().endsWith(ending));

/** Reads an STL or an OBJ; which one it is, the ending of its name says. */
export function readModel(name: string, bytes: Uint8Array): Triangles {
  if (name.toLowerCase().endsWith(".obj")) return readObj(new TextDecoder().decode(bytes));
  try {
    return readStl(bytes);
  } catch {
    // Who chose a model did not choose an STL.
    throw new Error("This file is damaged or of another kind.");
  }
}

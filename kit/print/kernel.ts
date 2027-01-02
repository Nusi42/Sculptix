// Starts the geometry kernel. Every build gets a fresh one: its memory is not
// garbage-collected, so throwing the whole instance away is how it is freed.
import Module from "manifold-3d";
import type { Manifold, ManifoldToplevel as Kernel } from "manifold-3d";
import type { Triangles } from "./stl.ts";

/** What the kernel's loader takes; its own types name only `locateFile`. */
type Load = (config: { wasmBinary: Uint8Array }) => Promise<Kernel>;

export async function loadKernel(wasm: Uint8Array): Promise<Kernel> {
  const kernel = await (Module as unknown as Load)({ wasmBinary: wasm });
  kernel.setup();
  return kernel;
}

/** The kernel's file. Ask once and keep what it gives: every `loadKernel` of a worker takes the same. */
export const wasmOf = (url: string): Promise<Uint8Array> =>
  fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`no kernel: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((b) => new Uint8Array(b));

/**
 * The mesh of a solid, its arrays shared with the kernel's answer. The kernel may keep corners
 * apart that are one point; `joined` makes them one again, for what looks at who shares an edge.
 * Throws when the solid could not be made.
 */
export function trianglesOf(solid: Manifold, { joined = false } = {}): Triangles {
  const status = solid.status();
  if (status !== "NoError") throw new Error(`the solid could not be made (${status})`);
  const { numProp, vertProperties, triVerts, mergeFromVert, mergeToVert } = solid.getMesh();
  const same = new Map(Array.from(mergeFromVert, (v, i) => [v, mergeToVert[i] ?? v]));
  return {
    // Behind the place of a corner may be more, such as its normal.
    positions: numProp === 3 ? vertProperties : vertProperties.filter((_, i) => i % numProp < 3),
    triangles: joined && same.size > 0 ? triVerts.map((v) => same.get(v) ?? v) : triVerts,
  };
}

/**
 * The solid that a mesh encloses; throws when it is open. A mesh whose triangles have corners of
 * their own, as in some files, is open for the kernel: `merge` joins those that are in one place.
 */
export function solidOf(
  { Manifold, Mesh }: Pick<Kernel, "Manifold" | "Mesh">,
  { positions, triangles }: Triangles,
  { merge = false } = {},
): Manifold {
  const mesh = new Mesh({ numProp: 3, vertProperties: positions, triVerts: triangles });
  // It gives back another mesh and leaves its own as it was.
  return new Manifold(merge ? mesh.merge() : mesh);
}

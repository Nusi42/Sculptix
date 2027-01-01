// Starts the geometry kernel. Every build gets a fresh one: its memory is not
// garbage-collected, so throwing the whole instance away is how it is freed.
import Module from "manifold-3d";
import type { ManifoldToplevel as Kernel } from "manifold-3d";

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

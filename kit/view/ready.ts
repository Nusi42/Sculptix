// What a view needs of a solid besides its faces: best made where the solid is, off the
// page's thread.
import type { Triangles } from "../print/stl.ts";
import { sharpEdges } from "./edges.ts";

/** Faces that turn by more than this meet at an edge; the others share their light. */
const EDGE = Math.cos(32 * (Math.PI / 180));

export interface Ready extends Triangles {
  /** Where the surface faces at each corner: x, y, z and nothing, 32767 is 1. */
  ups: Int16Array;
  /** The lines drawn over it, where it is shown plainly. */
  edges: Float32Array;
}

export const readyForView = (solid: Triangles): Ready => ({
  ...rounded(solid),
  edges: sharpEdges(solid),
});

/**
 * The same where `stand` turns and moves it to; the triangles are shared.
 * Without `ups` and `edges` it is a mesh for a file.
 */
export function moved<T extends Pick<Ready, "positions"> & Partial<Ready>>(
  solid: T,
  stand: readonly number[],
): T {
  const turn = <A extends Float32Array | Int16Array>(from: A, step: number, by: number): A => {
    const out = from.slice() as A;
    for (let i = 0; i < from.length; i += step)
      for (let a = 0; a < 3; a++)
        out[i + a] =
          (stand[a] ?? 0) * (from[i] ?? 0) +
          (stand[a + 4] ?? 0) * (from[i + 1] ?? 0) +
          (stand[a + 8] ?? 0) * (from[i + 2] ?? 0) +
          by * (stand[a + 12] ?? 0);
    return out;
  };
  return {
    ...solid,
    positions: turn(solid.positions, 3, 1),
    ...(solid.ups && { ups: turn(solid.ups, 4, 0) }),
    ...(solid.edges && { edges: turn(solid.edges, 3, 1) }),
  };
}

/** The same faces, with a corner of its own on each side of an edge. */
export function rounded({
  positions: p,
  triangles: t,
}: Triangles): Triangles & { ups: Int16Array } {
  const corners = p.length / 3;
  // Where each face looks: as long as it is large, and one long.
  const large = new Float32Array(t.length);
  const flat = new Float32Array(t.length);
  for (let f = 0; f < t.length; f += 3) {
    const a = 3 * (t[f] ?? 0);
    const b = 3 * (t[f + 1] ?? 0);
    const c = 3 * (t[f + 2] ?? 0);
    const ax = p[a] ?? 0;
    const ay = p[a + 1] ?? 0;
    const az = p[a + 2] ?? 0;
    const ux = (p[b] ?? 0) - ax;
    const uy = (p[b + 1] ?? 0) - ay;
    const uz = (p[b + 2] ?? 0) - az;
    const vx = (p[c] ?? 0) - ax;
    const vy = (p[c + 1] ?? 0) - ay;
    const vz = (p[c + 2] ?? 0) - az;
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    const long = Math.sqrt(x * x + y * y + z * z) || 1;
    large[f] = x;
    large[f + 1] = y;
    large[f + 2] = z;
    flat[f] = x / long;
    flat[f + 1] = y / long;
    flat[f + 2] = z / long;
  }
  // The faces around each corner, one corner after the other.
  const begin = new Uint32Array(corners + 1);
  for (const v of t) begin[v + 1] = (begin[v + 1] ?? 0) + 1;
  for (let i = 0; i < corners; i++) begin[i + 1] = (begin[i + 1] ?? 0) + (begin[i] ?? 0);
  const next = begin.slice();
  const around = new Uint32Array(t.length);
  for (let i = 0; i < t.length; i++) {
    const v = t[i] ?? 0;
    const at = next[v] ?? 0;
    around[at] = i;
    next[v] = at + 1;
  }
  // At most one new corner for each corner of a face.
  const places = new Float32Array(3 * t.length);
  const ups = new Int16Array(4 * t.length);
  const triangles = new Uint32Array(t.length);
  let made = 0;
  for (let v = 0; v < corners; v++) {
    const own = made;
    const end = begin[v + 1] ?? 0;
    for (let k = begin[v] ?? 0; k < end; k++) {
      const i = around[k] ?? 0;
      const f = i - (i % 3);
      const fx = flat[f] ?? 0;
      const fy = flat[f + 1] ?? 0;
      const fz = flat[f + 2] ?? 0;
      let [x, y, z] = [0, 0, 0];
      for (let j = begin[v] ?? 0; j < end; j++) {
        const o = around[j] ?? 0;
        const g = o - (o % 3);
        if (fx * (flat[g] ?? 0) + fy * (flat[g + 1] ?? 0) + fz * (flat[g + 2] ?? 0) < EDGE)
          continue;
        x += large[g] ?? 0;
        y += large[g + 1] ?? 0;
        z += large[g + 2] ?? 0;
      }
      const one = 32767 / (Math.sqrt(x * x + y * y + z * z) || 1);
      x = Math.round(x * one);
      y = Math.round(y * one);
      z = Math.round(z * one);
      let to = own;
      while (to < made && (ups[4 * to] !== x || ups[4 * to + 1] !== y || ups[4 * to + 2] !== z))
        to++;
      if (to === made) {
        made++;
        ups[4 * to] = x;
        ups[4 * to + 1] = y;
        ups[4 * to + 2] = z;
        for (let a = 0; a < 3; a++) places[3 * to + a] = p[3 * v + a] ?? 0;
      }
      triangles[i] = to;
    }
  }
  return { positions: places.slice(0, 3 * made), triangles, ups: ups.slice(0, 4 * made) };
}

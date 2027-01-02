// STL files, written and read.

/** A triangle mesh: x, y, z per corner, three corners per triangle. */
export interface Triangles {
  positions: Float32Array;
  triangles: Uint32Array;
}

type Corner = [x: number, y: number, z: number];
/** How far meshes reach together, each way; from infinity to less than that where there are none. */
export function endsOf(meshes: Iterable<Pick<Triangles, "positions">>): {
  low: Corner;
  high: Corner;
} {
  const low: Corner = [Infinity, Infinity, Infinity];
  const high: Corner = [-Infinity, -Infinity, -Infinity];
  for (const { positions: p } of meshes)
    for (let i = 0; i < p.length; i += 3)
      for (const a of [0, 1, 2] as const) {
        const v = p[i + a] ?? 0;
        if (v < low[a]) low[a] = v;
        if (v > high[a]) high[a] = v;
      }
  return { low, high };
}

/** Twice the area of the triangle whose first corner is number `t`, pointing out of the solid. */
export function areaVector(m: Triangles, t: number): [number, number, number] {
  const p = (corner: number, axis: number) =>
    m.positions[(m.triangles[corner] ?? 0) * 3 + axis] ?? 0;
  const side = (corner: number) =>
    [0, 1, 2].map((a) => p(corner, a) - p(t, a)) as [number, number, number];
  const [u, v] = [side(t + 1), side(t + 2)];
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}

/** The direction a triangle faces. */
export function normalOf(m: Triangles, t: number): [number, number, number] {
  const [x, y, z] = areaVector(m, t);
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

const HEADER = 80;
const RECORD = 50;

/** A binary STL of all the meshes together. Its header names the program that wrote it. */
export function writeStl(program: string, meshes: readonly Triangles[]): Uint8Array<ArrayBuffer> {
  const count = meshes.reduce((n, m) => n + m.triangles.length / 3, 0);
  const bytes = new Uint8Array(HEADER + 4 + count * RECORD);
  bytes.set(new TextEncoder().encode(program).subarray(0, HEADER));
  const view = new DataView(bytes.buffer);
  view.setUint32(HEADER, count, true);
  let at = HEADER + 4;
  for (const mesh of meshes) {
    const { positions, triangles } = mesh;
    const p = (corner: number, axis: number) => positions[(triangles[corner] ?? 0) * 3 + axis] ?? 0;
    for (let t = 0; t < triangles.length; t += 3) {
      normalOf(mesh, t).forEach((x, a) => view.setFloat32(at + a * 4, x, true));
      for (let c = 0; c < 3; c++) {
        for (let a = 0; a < 3; a++) view.setFloat32(at + 12 + c * 12 + a * 4, p(t + c, a), true);
      }
      at += RECORD;
    }
  }
  return bytes;
}

/** Reads an STL, binary or text; corners in the same place become one. */
export function readStl(bytes: Uint8Array): Triangles {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = bytes.length >= HEADER + 4 ? view.getUint32(HEADER, true) : -1;
  const corners: number[] = [];
  // The length tells the two apart: some binary files begin with "solid" too.
  if (count >= 0 && bytes.length === HEADER + 4 + count * RECORD) {
    for (let t = 0; t < count; t++) {
      for (let i = 0; i < 9; i++)
        corners.push(view.getFloat32(HEADER + 4 + t * RECORD + 12 + i * 4, true));
    }
  } else {
    const text = new TextDecoder().decode(bytes);
    for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) {
      corners.push(Number(m[1]), Number(m[2]), Number(m[3]));
    }
  }
  if (corners.length === 0 || corners.length % 9 !== 0 || !corners.every(Number.isFinite)) {
    throw new Error("This is not an STL file, or it is damaged.");
  }
  const seen = new Map<string, number>();
  const positions: number[] = [];
  const triangles: number[] = [];
  for (let i = 0; i < corners.length; i += 3) {
    const [x = 0, y = 0, z = 0] = corners.slice(i, i + 3).map(Math.fround);
    const key = `${x} ${y} ${z}`;
    let index = seen.get(key);
    if (index === undefined) {
      index = positions.length / 3;
      seen.set(key, index);
      positions.push(x, y, z);
    }
    triangles.push(index);
  }
  return { positions: new Float32Array(positions), triangles: new Uint32Array(triangles) };
}

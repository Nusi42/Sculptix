// What lies under a point of a 3D view: the first face a ray meets, and the named box
// around that place.
import type { Triangles } from "../print/stl.ts";

export type Vec3 = readonly [number, number, number];

/** A box, turned or not. Of several around a place, the first one means it. */
export interface Region {
  /** What it is, in the program's own words. */
  name: string;
  middle: Vec3;
  /** From the middle to its sides, at right angles to each other. */
  half: readonly [Vec3, Vec3, Vec3];
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Rounded corners reach this far out of the boxes, in mm. */
const NEAR = 4;

/** What a place belongs to: the first box around it, or else the nearest one beside it. */
export function regionAt(all: readonly Region[], p: Vec3): Region | undefined {
  let best: Region | undefined;
  let least = NEAR;
  for (const region of all) {
    const { middle, half } = region;
    const from: Vec3 = [p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]];
    const outside = half.map((h) => {
      const long = Math.sqrt(dot(h, h));
      return Math.max(0, Math.abs(dot(from, h)) / long - long);
    });
    const away = Math.hypot(...outside);
    if (away === 0) return region;
    if (away < least) [best, least] = [region, away];
  }
  return best;
}

/** How far along the ray it meets a box; Infinity when it does not. */
function meetsBox(from: Vec3, way: Vec3, min: Vec3, max: Vec3): number {
  let [near, far] = [0, Infinity];
  for (const a of [0, 1, 2] as const) {
    const [p, q] = [(min[a] - from[a]) / way[a], (max[a] - from[a]) / way[a]];
    // A ray along a side of the box divides by nothing: then only where it starts counts.
    if (Number.isNaN(p) || Number.isNaN(q)) continue;
    near = Math.max(near, Math.min(p, q));
    far = Math.min(far, Math.max(p, q));
  }
  return near <= far ? near : Infinity;
}

export interface Solid extends Triangles {
  min: Vec3;
  max: Vec3;
}

/** The first face a ray meets: its part and the place on it. What `gone` says is cut away. */
export function firstHit(
  parts: readonly Solid[],
  from: Vec3,
  way: Vec3,
  gone: (place: Vec3) => boolean = () => false,
): { part: number; place: Vec3 } | undefined {
  let best = Infinity;
  let part = -1;
  const [dx, dy, dz] = way;
  parts.forEach(({ positions, triangles, min, max }, index) => {
    if (meetsBox(from, way, min, max) >= best) return;
    for (let i = 0; i < triangles.length; i += 3) {
      const a = (triangles[i] ?? 0) * 3;
      const b = (triangles[i + 1] ?? 0) * 3;
      const c = (triangles[i + 2] ?? 0) * 3;
      const [ax, ay, az] = [positions[a] ?? 0, positions[a + 1] ?? 0, positions[a + 2] ?? 0];
      const ux = (positions[b] ?? 0) - ax;
      const uy = (positions[b + 1] ?? 0) - ay;
      const uz = (positions[b + 2] ?? 0) - az;
      const vx = (positions[c] ?? 0) - ax;
      const vy = (positions[c + 1] ?? 0) - ay;
      const vz = (positions[c + 2] ?? 0) - az;
      const px = dy * vz - dz * vy;
      const py = dz * vx - dx * vz;
      const pz = dx * vy - dy * vx;
      const det = ux * px + uy * py + uz * pz;
      if (Math.abs(det) < 1e-12) continue;
      const [sx, sy, sz] = [from[0] - ax, from[1] - ay, from[2] - az];
      const u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * uz - sz * uy;
      const qy = sz * ux - sx * uz;
      const qz = sx * uy - sy * ux;
      const v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (vx * qx + vy * qy + vz * qz) / det;
      if (t > 0 && t < best && !gone([from[0] + dx * t, from[1] + dy * t, from[2] + dz * t]))
        [best, part] = [t, index];
    }
  });
  if (part < 0) return undefined;
  return { part, place: [from[0] + dx * best, from[1] + dy * best, from[2] + dz * best] };
}

// From points to outlines.
import type { SimplePolygon, Vec2 } from "manifold-3d";
import { blur, clamp, grid } from "./raster.ts";

/** For the corners inside (1 left above, 2 right above, 4 right below, 8 left below):
 *  the sides a line enters and leaves by. Top 0, right 1, bottom 2, left 3. */
const TURNS: readonly (readonly [number, number])[][] = [
  [],
  [[3, 0]],
  [[0, 1]],
  [[3, 1]],
  [[1, 2]],
  [],
  [[0, 2]],
  [[3, 2]],
  [[2, 3]],
  [[2, 0]],
  [],
  [[2, 1]],
  [[1, 3]],
  [[1, 0]],
  [[0, 3]],
  [],
];

/**
 * The outlines of what is above `threshold`, in points from the corner of the
 * grid, y down. The edge values go on for two points outside, so a region that
 * touches the edge reaches over it.
 */
export function contours(
  at: Float32Array,
  width: number,
  height: number,
  threshold = 0.5,
): Vec2[][] {
  const REACH = 2;
  const v = (x: number, y: number) =>
    x < -REACH || y < -REACH || x >= width + REACH || y >= height + REACH
      ? 0
      : at[clamp(y, 0, height - 1) * width + clamp(x, 0, width - 1)];
  const next = new Map<number, number>();
  const points = new Map<number, Vec2>();
  const row = width + 2 * REACH + 2;
  // Every side of a cell has a number: twice the point it starts at, plus one when upright.
  const side = (x: number, y: number, which: number): number => {
    const upright = which === 1 || which === 3;
    const px = which === 1 ? x + 1 : x;
    const py = which === 2 ? y + 1 : y;
    const key = ((py + REACH + 1) * row + px + REACH + 1) * 2 + (upright ? 1 : 0);
    if (!points.has(key)) {
      const a = v(px, py);
      const b = upright ? v(px, py + 1) : v(px + 1, py);
      const t = clamp((threshold - a) / (b - a), 0.001, 0.999);
      points.set(key, upright ? [px + 0.5, py + 0.5 + t] : [px + 0.5 + t, py + 0.5]);
    }
    return key;
  };
  for (let y = -REACH - 1; y < height + REACH; y++)
    for (let x = -REACH - 1; x < width + REACH; x++) {
      const [a, b, c, d] = [v(x, y), v(x + 1, y), v(x + 1, y + 1), v(x, y + 1)];
      const which =
        (a > threshold ? 1 : 0) |
        (b > threshold ? 2 : 0) |
        (c > threshold ? 4 : 0) |
        (d > threshold ? 8 : 0);
      if (which === 0 || which === 15) continue;
      let turns = TURNS[which];
      if (which === 5 || which === 10) {
        const joined = (a + b + c + d) / 4 > threshold;
        turns =
          which === 5
            ? joined
              ? [
                  [1, 0],
                  [3, 2],
                ]
              : [
                  [3, 0],
                  [1, 2],
                ]
            : joined
              ? [
                  [0, 3],
                  [2, 1],
                ]
              : [
                  [0, 1],
                  [2, 3],
                ];
      }
      for (const [from, to] of turns) next.set(side(x, y, from), side(x, y, to));
    }
  const loops: Vec2[][] = [];
  for (const start of next.keys()) {
    const loop: Vec2[] = [];
    for (let k: number | undefined = start; k !== undefined;) {
      const to = next.get(k);
      if (to === undefined) break;
      const p = points.get(k);
      if (p) loop.push(p);
      next.delete(k);
      k = to;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

/** A closed line with fewer points, nowhere further than `by` from the old one. */
export function simplified(loop: Vec2[], by: number): Vec2[] {
  const n = loop.length;
  const keep = new Uint8Array(n);
  const p = (i: number): Vec2 => loop[i % n];
  let far = 0;
  const away = (i: number) => Math.hypot(p(i)[0] - p(0)[0], p(i)[1] - p(0)[1]);
  for (let i = 0; i < n; i++) if (away(i) > away(far)) far = i;
  keep[0] = keep[far] = 1;
  const open: [number, number][] = [
    [0, far],
    [far, n],
  ];
  for (let part = open.pop(); part; part = open.pop()) {
    const [from, to] = part;
    const [a, b] = [p(from), p(to)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(dx, dy);
    let [most, at] = [by, -1];
    for (let i = from + 1; i < to; i++) {
      const q = p(i);
      const off =
        long < 1e-9
          ? Math.hypot(q[0] - a[0], q[1] - a[1])
          : Math.abs(dx * (q[1] - a[1]) - dy * (q[0] - a[0])) / long;
      if (off > most) [most, at] = [off, i];
    }
    if (at >= 0) {
      keep[at] = 1;
      open.push([from, at], [at, to]);
    }
  }
  return loop.filter((_, i) => keep[i] === 1);
}

export function areaOf(loop: SimplePolygon): number {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const [a, b] = [loop[i], loop[(i + 1) % loop.length]];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/** The outlines of a mask with its steps smoothed, in mm, y up. `scale` is mm per point. */
export function outlinesOf(
  mask: ArrayLike<number>,
  width: number,
  height: number,
  scale: number,
  soft = 0.8,
): Vec2[][] {
  const even = blur(grid(width, height, Float32Array.from(mask)), soft);
  return contours(even.at, width, height).flatMap((loop) => {
    if (Math.abs(areaOf(loop)) < 1.5) return [];
    const simple = simplified(loop, Math.min(0.3, 0.05 / scale));
    if (simple.length < 3) return [];
    return [simple.map(([x, y]): Vec2 => [x * scale, (height - y) * scale])];
  });
}

export function inside(polygons: readonly SimplePolygon[], x: number, y: number): boolean {
  let odd = false;
  for (const loop of polygons)
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const [[ax, ay], [bx, by]] = [loop[i], loop[j]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
    }
  return odd;
}

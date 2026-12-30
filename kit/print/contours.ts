// From points to closed lines.
import type { Vec2 } from "./outline.ts";

/** Values from 0 to 1 for each point, row by row from the bottom. */
export interface Points {
  width: number;
  height: number;
  at: ArrayLike<number>;
}

/** For the corners inside (1 left below, 2 right below, 4 right above, 8 left above): the
 *  sides a line enters and leaves by, with the inside on its left. Below 0, right 1, above 2,
 *  left 3. With two corners across, the middle says whether they are joined. */
type Turns = readonly (readonly [from: number, to: number])[];
const TURNS: readonly Turns[] = [
  [],
  [[0, 3]],
  [[1, 0]],
  [[1, 3]],
  [[2, 1]],
  [],
  [[2, 0]],
  [[2, 3]],
  [[3, 2]],
  [[0, 2]],
  [],
  [[1, 2]],
  [[3, 1]],
  [[0, 1]],
  [[3, 0]],
  [],
];
const ACROSS: Readonly<Record<number, { joined: Turns; apart: Turns }>> = {
  5: {
    joined: [
      [2, 3],
      [0, 1],
    ],
    apart: [
      [0, 3],
      [2, 1],
    ],
  },
  10: {
    joined: [
      [3, 0],
      [1, 2],
    ],
    apart: [
      [1, 0],
      [3, 2],
    ],
  },
};

/** So many points the values at the edge go on for. */
const BEYOND = 2;

/**
 * The outlines of everything that is at least `threshold`, finer than the points, y up.
 * What is `outside` of them is empty, so a shape at the edge ends there; or the `edge` goes
 * on, and it reaches over: for shapes that are cut off later.
 */
export function contours(
  { width, height, at }: Points,
  threshold: number,
  outside: "empty" | "edge",
): Vec2[][] {
  const reach = outside === "edge" ? BEYOND : 0;
  const [right, top] = [width - 1, height - 1];
  const v = (x: number, y: number): number => {
    if (x < -reach || y < -reach || x > right + reach || y > top + reach) return 0;
    const [cx, cy] = [Math.min(right, Math.max(0, x)), Math.min(top, Math.max(0, y))];
    return at[cy * width + cx] ?? 0;
  };
  const next = new Map<number, number>();
  const points = new Map<number, Vec2>();
  const row = width + 2 * reach + 2;
  // Every side of a cell has a number: twice the point it starts at, plus one when upright.
  const side = (x: number, y: number, which: number): number => {
    const upright = which === 1 || which === 3;
    const px = which === 1 ? x + 1 : x;
    const py = which === 2 ? y + 1 : y;
    const key = ((py + reach + 1) * row + px + reach + 1) * 2 + (upright ? 1 : 0);
    if (!points.has(key)) {
      const a = v(px, py);
      const b = upright ? v(px, py + 1) : v(px + 1, py);
      const t = Math.min(0.999, Math.max(0.001, (threshold - a) / (b - a)));
      points.set(key, upright ? [px + 0.5, py + 0.5 + t] : [px + 0.5 + t, py + 0.5]);
    }
    return key;
  };
  for (let y = -reach - 1; y <= top + reach; y++)
    for (let x = -reach - 1; x <= right + reach; x++) {
      const a = v(x, y);
      const b = v(x + 1, y);
      const c = v(x + 1, y + 1);
      const d = v(x, y + 1);
      const which =
        (a >= threshold ? 1 : 0) +
        (b >= threshold ? 2 : 0) +
        (c >= threshold ? 4 : 0) +
        (d >= threshold ? 8 : 0);
      const across = ACROSS[which];
      const turns = across
        ? across[(a + b + c + d) / 4 >= threshold ? "joined" : "apart"]
        : (TURNS[which] ?? []);
      for (const [from, to] of turns) next.set(side(x, y, from), side(x, y, to));
    }
  const loops: Vec2[][] = [];
  for (const start of next.keys()) {
    const loop: Vec2[] = [];
    let key = start;
    for (let to = next.get(key); to !== undefined; to = next.get(key)) {
      const point = points.get(key);
      if (point) loop.push(point);
      next.delete(key);
      key = to;
    }
    loops.push(loop);
  }
  return loops;
}

/** A closed line with fewer points, nowhere further than `by` from the old one. */
export function simplified(loop: Vec2[], by: number): Vec2[] {
  const keep = new Uint8Array(loop.length);
  const p = (i: number): Vec2 => loop[i % loop.length] ?? [0, 0];
  let far = 0;
  const away = (i: number, [x, y]: Vec2) => Math.hypot(p(i)[0] - x, p(i)[1] - y);
  for (let i = 0; i < loop.length; i++) if (away(i, p(0)) > away(far, p(0))) far = i;
  keep[0] = keep[far] = 1;
  const open: [number, number][] = [
    [0, far],
    [far, loop.length],
  ];
  for (let part = open.pop(); part; part = open.pop()) {
    const [from, to] = part;
    const [a, b] = [p(from), p(to)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(dx, dy) || 1;
    let [most, at] = [by, -1];
    for (let i = from + 1; i < to; i++) {
      const q = p(i);
      const off = Math.abs(dx * (q[1] - a[1]) - dy * (q[0] - a[0])) / long;
      if (off > most) [most, at] = [off, i];
    }
    if (at >= 0) {
      keep[at] = 1;
      open.push([from, at], [at, to]);
    }
  }
  return loop.filter((_, i) => keep[i] === 1);
}

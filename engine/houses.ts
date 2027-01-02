// The houses of a map as what they are: outlines with straight walls and a roof, not points.
import type { Rearrange } from "./raster.ts";
import { clamp, grid, type Grid } from "./raster.ts";

export const ROOFS = ["flat", "gabled", "hipped", "pyramidal", "skillion", "dome"] as const;
export type Roof = (typeof ROOFS)[number];

export interface House {
  /** The outline and its holes, x and y in turn, in points of the picture from its upper left. */
  rings: number[][];
  roof: Roof;
  /** How much of its height is roof, 0 to 1. */
  rise: number;
  /** Where the ridge points, or a single slope falls: degrees from the top of the picture, to the right. */
  turn: number;
}
/** How many numbers the outlines of all houses have at most; smaller houses stay points. */
export const HOUSE_NUMBERS = 240_000;

type Point = readonly [x: number, y: number];
const way = (turn: number): Point => [
  Math.sin((turn * Math.PI) / 180),
  -Math.cos((turn * Math.PI) / 180),
];

/** The box around an outline whose long side points to `turn`. */
export interface Frame {
  /** Its middle. */
  x: number;
  y: number;
  /** Where its first side points. */
  u: number;
  v: number;
  /** Half of its sides, along that and across. */
  long: number;
  wide: number;
}
export function frameOf(ring: readonly number[], turn: number): Frame {
  const [u, v] = way(turn);
  let [s0, s1, t0, t1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    const s = ring[i] * u + ring[i + 1] * v;
    const t = ring[i + 1] * u - ring[i] * v;
    s0 = Math.min(s0, s);
    s1 = Math.max(s1, s);
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
  }
  const [s, t] = [(s0 + s1) / 2, (t0 + t1) / 2];
  const least = 1e-6;
  return {
    ...{ x: s * u - t * v, y: s * v + t * u, u, v },
    ...{ long: Math.max(least, (s1 - s0) / 2), wide: Math.max(least, (t1 - t0) / 2) },
  };
}

/** Where a ridge runs if nobody says it: along the longer side of the smallest box around it. */
export function ridgeOf(ring: readonly number[]): number {
  let [best, least] = [0, Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    const [dx, dy] = [ring[j] - ring[i], ring[j + 1] - ring[i + 1]];
    if (Math.hypot(dx, dy) < 1e-6) continue;
    const turn = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const { long, wide } = frameOf(ring, turn);
    if (long * wide >= least - 1e-9) continue;
    least = long * wide;
    best = long >= wide ? turn : turn + 90;
  }
  return tidyTurn(best);
}
const tidyTurn = (turn: number): number => ((turn % 360) + 360) % 360;

/** How much of the roof there is at a place: 0 at the eaves, 1 at the ridge. */
export function roofAt(roof: Roof, f: Frame, x: number, y: number): number {
  const s = ((x - f.x) * f.u + (y - f.y) * f.v) / f.long;
  const t = ((y - f.y) * f.u - (x - f.x) * f.v) / f.wide;
  const [a, b] = [Math.abs(s), Math.abs(t)];
  switch (roof) {
    case "flat":
      return 1;
    case "gabled":
      return clamp(1 - b, 0, 1);
    case "hipped":
      return clamp(Math.min(1 - b, ((1 - a) * f.long) / Math.min(f.wide, f.long)), 0, 1);
    case "pyramidal":
      return clamp(1 - Math.max(a, b), 0, 1);
    case "skillion":
      return clamp((1 - s) / 2, 0, 1);
    case "dome":
      return Math.sqrt(Math.max(0, 1 - s * s - t * t));
  }
}

/**
 * The corners of a roof, its eaves among them: what is within all of them is the roof. Each is a
 * place and how much of the roof there is.
 */
export function roofCorners(roof: Roof, f: Frame): [x: number, y: number, up: number][] {
  const at = (s: number, t: number, up: number): [number, number, number] => [
    f.x + s * f.long * f.u - t * f.wide * f.v,
    f.y + s * f.long * f.v + t * f.wide * f.u,
    up,
  ];
  const eaves = [at(-1, -1, 0), at(1, -1, 0), at(1, 1, 0), at(-1, 1, 0)];
  switch (roof) {
    case "flat":
      return [...eaves, ...eaves.map(([x, y]): [number, number, number] => [x, y, 1])];
    case "gabled":
      return [...eaves, at(-1, 0, 1), at(1, 0, 1)];
    case "hipped": {
      const end = Math.max(0, 1 - f.wide / f.long);
      // Where it is wider than long, its slopes meet in the middle of the shorter way.
      if (f.wide > f.long)
        return [...eaves, at(0, -1 + f.long / f.wide, 1), at(0, 1 - f.long / f.wide, 1)];
      return [...eaves, at(-end, 0, 1), at(end, 0, 1)];
    }
    case "pyramidal":
      return [...eaves, at(0, 0, 1)];
    case "skillion":
      return [...eaves, at(-1, -1, 1), at(-1, 1, 1)];
    case "dome": {
      const out = [...eaves];
      for (let k = 0; k <= 5; k++) {
        const a = (k / 5) * (Math.PI / 2);
        const n = k === 5 ? 1 : 24;
        for (let i = 0; i < n; i++) {
          const b = (i / n) * 2 * Math.PI;
          out.push(at(Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)));
        }
      }
      return out;
    }
  }
}

/** Everything within an outline, by the rule of odd crossings: from one point to before another. */
export function fill(
  lines: readonly ArrayLike<number>[],
  width: number,
  height: number,
  on: (from: number, to: number) => void,
): void {
  let [low, high] = [Infinity, -Infinity];
  for (const l of lines)
    for (let i = 1; i < l.length; i += 2) {
      low = Math.min(low, l[i]);
      high = Math.max(high, l[i]);
    }
  for (let y = Math.max(0, Math.ceil(low - 0.5)); y < height && y + 0.5 < high; y++) {
    const at: number[] = [];
    for (const l of lines)
      for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) {
        const [ya, yb] = [l[j + 1], l[i + 1]];
        if (ya > y + 0.5 !== yb > y + 0.5)
          at.push(l[j] + ((y + 0.5 - ya) / (yb - ya)) * (l[i] - l[j]));
      }
    at.sort((a, b) => a - b);
    for (let i = 0; i + 1 < at.length; i += 2) {
      const from = Math.max(0, Math.ceil(at[i] - 0.5));
      const to = Math.min(width, Math.ceil(at[i + 1] - 0.5));
      if (to > from) on(y * width + from, y * width + to);
    }
  }
}

/** The houses of a picture that is cropped, turned or mirrored, as `rearranged` does it. */
export function movedHouses(
  houses: readonly House[],
  width: number,
  height: number,
  how: Rearrange,
): House[] {
  const to = (x: number, y: number): Point => {
    switch (how.do) {
      case "crop":
        return [x - how.x, y - how.y];
      case "turn":
        return [height - y, x];
      case "mirror":
        return [width - x, y];
    }
  };
  const turned = (turn: number) =>
    how.do === "turn" ? turn + 90 : how.do === "mirror" ? -turn : turn;
  const moved = houses.map((one): House => {
    const rings = one.rings.map((ring) => {
      const out: number[] = [];
      for (let i = 0; i < ring.length; i += 2)
        out.push(...to(ring[i], ring[i + 1]).map((v) => Math.round(v * 100) / 100));
      return out;
    });
    return { ...one, rings, turn: tidyTurn(turned(one.turn)) };
  });
  if (how.do !== "crop") return moved;
  const reach = (ring: readonly number[], axis: number, all: number) => {
    const at = ring.filter((_, i) => i % 2 === axis);
    return Math.max(...at) > 0 && Math.min(...at) < all;
  };
  return moved.filter(
    ({ rings: [ring] }) => reach(ring, 0, how.width) && reach(ring, 1, how.height),
  );
}

/** What is missing is filled from around it, evenly: `hole` is 1 there. */
export function filled(from: Grid, hole: Uint8Array): Grid {
  const levels: Grid[] = [{ ...from, at: from.at.map((v, i) => (hole[i] ? 0 : v)) }];
  const shares = [
    grid(
      from.width,
      from.height,
      Float32Array.from(hole, (v) => (v ? 0 : 1)),
    ),
  ];
  // Ever coarser, until nothing is missing.
  for (;;) {
    const [v, n] = [levels[levels.length - 1], shares[shares.length - 1]];
    if (Math.max(v.width, v.height) === 1 || n.at.every((s) => s > 0)) break;
    const [w, h] = [Math.ceil(v.width / 2), Math.ceil(v.height / 2)];
    const [sum, share] = [grid(w, h), grid(w, h)];
    const count = new Uint8Array(w * h);
    for (let y = 0; y < v.height; y++)
      for (let x = 0; x < v.width; x++) {
        const [i, k] = [y * v.width + x, (y >> 1) * w + (x >> 1)];
        sum.at[k] += v.at[i] * n.at[i];
        share.at[k] += n.at[i];
        count[k]++;
      }
    for (let k = 0; k < count.length; k++) {
      if (share.at[k] > 0) sum.at[k] /= share.at[k];
      share.at[k] /= count[k];
    }
    levels.push(sum);
    shares.push(share);
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const [fine, n, wide] = [levels[l], shares[l], levels[l + 1]];
    for (let y = 0; y < fine.height; y++)
      for (let x = 0; x < fine.width; x++) {
        const i = y * fine.width + x;
        if (n.at[i] >= 1) continue;
        // Between the middles of the coarser points.
        const [u, v] = [
          clamp((x + 0.5) / 2 - 0.5, 0, wide.width - 1),
          clamp((y + 0.5) / 2 - 0.5, 0, wide.height - 1),
        ];
        const [u0, v0] = [Math.floor(u), Math.floor(v)];
        const [u1, v1] = [Math.min(wide.width - 1, u0 + 1), Math.min(wide.height - 1, v0 + 1)];
        const [a, b] = [u - u0, v - v0];
        const at = (p: number, q: number) => wide.at[q * wide.width + p];
        const even =
          (at(u0, v0) * (1 - a) + at(u1, v0) * a) * (1 - b) +
          (at(u0, v1) * (1 - a) + at(u1, v1) * a) * b;
        fine.at[i] = fine.at[i] * n.at[i] + even * (1 - n.at[i]);
      }
  }
  return levels[0];
}

/** A house as it is built, in mm from the lower left of the picture. */
export interface Block {
  rings: [number, number][][];
  roof: Roof;
  /** Of its roof; y goes up here. */
  corners: [x: number, y: number, up: number][];
  /** It begins in the ground. */
  bottom: number;
  /** Where its walls end and where the roof does. */
  eaves: number;
  top: number;
  /** One of its points, which has its colour and its layer. */
  point: number;
}
export interface Blocks {
  blocks: Block[];
  /** The heights without these houses. */
  ground: Grid;
  /** The places around them that the ground was filled in at. */
  hole: Uint8Array;
}

/** How far a roof may be from what was drawn, in mm: whoever sculpts on it gets what they made. */
const OFF = 0.25;
/** A house reaches so deep into the ground, in mm. */
const ROOT = 0.4;

/**
 * Which houses are built with straight walls. What was made of them counts: how high they are
 * comes from the heights, and one that is no longer level, or in several layers, stays as it is.
 * `takes` says of a layer whether its houses are built here, `reach` how far a wall of points leans.
 */
export function blocksOf(
  houses: readonly House[],
  heights: Grid,
  scale: number,
  labels: Uint8Array,
  takes: (layer: number) => boolean,
  reach: number,
): Blocks {
  const { width, height, at } = heights;
  const owner = new Int32Array(width * height).fill(-1);
  houses.forEach(({ rings }, k) => {
    fill(rings, width, height, (a, b) => owner.fill(k, a, b));
  });
  const points = houses.map((): number[] => []);
  const inner = houses.map((): number[] => []);
  for (let i = 0; i < owner.length; i++) {
    const k = owner[i];
    if (k < 0) continue;
    points[k].push(i);
    const x = i % width;
    const same = (j: number, there: boolean) => !there || owner[j] === k;
    if (
      same(i - 1, x > 0) &&
      same(i + 1, x < width - 1) &&
      same(i - width, i >= width) &&
      same(i + width, i + width < owner.length)
    )
      inner[k].push(i);
  }
  const ready = (wanted: readonly boolean[]) => {
    const hole = new Uint8Array(owner.length);
    const r = Math.ceil(reach);
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] < 0 || !wanted[owner[i]]) continue;
      const [x, y] = [i % width, Math.floor(i / width)];
      for (let v = Math.max(0, y - r); v <= Math.min(height - 1, y + r); v++)
        for (let u = Math.max(0, x - r); u <= Math.min(width - 1, x + r); u++) {
          const j = v * width + u;
          // A house that stays as it is keeps its walls.
          if (owner[j] < 0 || wanted[owner[j]]) hole[j] = 1;
        }
    }
    return hole;
  };
  const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];
  const seen = houses.map((_, k) => (inner[k].length > 0 ? inner[k] : points[k]));
  let wanted = seen.map(
    (own) =>
      own.length > 0 && takes(labels[own[0]]) && own.every((i) => labels[i] === labels[own[0]]),
  );
  const first = filled(heights, ready(wanted));
  const found = houses.map((one, k) => {
    if (!wanted[k]) return undefined;
    const frame = frameOf(one.rings[0], one.turn);
    const share = (i: number) =>
      1 -
      one.rise +
      one.rise * roofAt(one.roof, frame, (i % width) + 0.5, Math.floor(i / width) + 0.5);
    const ground = middle(points[k].map((i) => first.at[i]));
    const up = middle(seen[k].map((i) => (at[i] - ground) / Math.max(0.05, share(i))));
    if (up < 0.05) return undefined;
    const off = seen[k].map((i) => Math.abs(at[i] - ground - up * share(i)));
    off.sort((a, b) => a - b);
    if (off[Math.floor(off.length * 0.9)] > Math.max(OFF, up * 0.04)) return undefined;
    return { frame, ground, up };
  });
  wanted = found.map((f) => f !== undefined);
  if (!wanted.includes(true)) return { blocks: [], ground: heights, hole: new Uint8Array(0) };
  const hole = ready(wanted);
  const ground = filled(heights, hole);
  // Beside something taller that stays as it is, the ground would else come out above the house.
  ground.at.forEach((v, i) => {
    if (hole[i]) ground.at[i] = Math.min(v, at[i]);
  });
  const blocks = houses.flatMap((one, k): Block[] => {
    const f = found[k];
    if (!f) return [];
    let low = Infinity;
    for (const i of points[k]) low = Math.min(low, ground.at[i]);
    const flip = (x: number, y: number): [number, number] => [x * scale, (height - y) * scale];
    return [
      {
        rings: one.rings.map((ring) => {
          const out: [number, number][] = [];
          for (let i = 0; i < ring.length; i += 2) out.push(flip(ring[i], ring[i + 1]));
          return out;
        }),
        roof: one.rise > 0 ? one.roof : "flat",
        corners: roofCorners(one.roof, f.frame).map(([x, y, up]) => [...flip(x, y), up]),
        bottom: Math.max(0.1, low - ROOT),
        eaves: f.ground + f.up * (1 - one.rise),
        top: f.ground + f.up,
        point: seen[k][0],
      },
    ];
  });
  return { blocks, ground, hole };
}

/** What is at the places of a hole becomes what is nearest to them. */
export function spread<T extends Uint8Array | Int16Array | Uint16Array | Int32Array>(
  map: T,
  hole: Uint8Array,
  width: number,
): T {
  const out = map.slice() as T;
  const known = hole.map((v) => 1 - v);
  let edge: number[] = [];
  for (let i = 0; i < known.length; i++) if (known[i]) edge.push(i);
  while (edge.length > 0) {
    const next: number[] = [];
    for (const i of edge) {
      const x = i % width;
      for (const [j, there] of [
        [i - 1, x > 0],
        [i + 1, x < width - 1],
        [i - width, i >= width],
        [i + width, i + width < known.length],
      ] as const)
        if (there && !known[j]) {
          known[j] = 1;
          out[j] = out[i];
          next.push(j);
        }
    }
    edge = next;
  }
  return out;
}

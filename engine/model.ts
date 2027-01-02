// A 3D model as a picture with its real depth: seen from one side, from infinitely far away.
import { readStl, type Triangles } from "../kit/print/stl.ts";
import { grid, type Grid, type Pixels } from "./raster.ts";

export const SIDES = ["front", "back", "left", "right", "top", "below"] as const;
export type Side = (typeof SIDES)[number];

/** To the right, up, and towards whoever looks; z is up in a model. */
const AXES: Readonly<Record<Side, readonly (readonly [x: number, y: number, z: number])[]>> = {
  front: [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ],
  back: [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  left: [
    [0, -1, 0],
    [0, 0, 1],
    [-1, 0, 0],
  ],
  right: [
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 0],
  ],
  top: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  below: [
    [1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
  ],
};

/** An OBJ: its corners and faces, without colours. */
export function readObj(text: string): Triangles {
  const positions: number[] = [];
  const triangles: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [what, ...rest] = line.trim().split(/\s+/);
    if (what === "v") positions.push(...rest.slice(0, 3).map(Number));
    else if (what === "f") {
      // Counted from 1, or back from the last one.
      const at = rest.map((part) => {
        const n = Number.parseInt(part, 10);
        return n < 0 ? positions.length / 3 + n : n - 1;
      });
      for (let i = 1; i + 1 < at.length; i++) triangles.push(at[0], at[i], at[i + 1]);
    }
  }
  const good =
    triangles.length > 0 &&
    positions.length % 3 === 0 &&
    positions.every(Number.isFinite) &&
    triangles.every((i) => i >= 0 && i < positions.length / 3);
  if (!good) throw new Error("This file is damaged or of another kind.");
  return { positions: Float32Array.from(positions), triangles: Uint32Array.from(triangles) };
}

export const isModel = (name: string): boolean => /\.(stl|obj)$/i.test(name);
export function readModel(name: string, bytes: Uint8Array): Triangles {
  if (/\.obj$/i.test(name)) return readObj(new TextDecoder().decode(bytes));
  try {
    return readStl(bytes);
  } catch {
    throw new Error("This file is damaged or of another kind.");
  }
}

export interface Seen {
  picture: Pixels;
  /** 0 is the farthest place that is seen, 1 the nearest. */
  depth: Grid;
  /** 1 where the model is. */
  on: Uint8Array;
}

/** The model from a side, `long` points on the longer side, with a little room around it. */
export function seenFrom({ positions, triangles }: Triangles, side: Side, long: number): Seen {
  const n = positions.length / 3;
  const [right, up, near] = AXES[side].map((axis) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++)
      out[i] =
        positions[i * 3] * axis[0] +
        positions[i * 3 + 1] * axis[1] +
        positions[i * 3 + 2] * axis[2];
    return out;
  });
  const reach = (v: Float32Array) => {
    let [low, high] = [Infinity, -Infinity];
    // Corners that no triangle uses count for nothing.
    for (const i of triangles) {
      low = Math.min(low, v[i]);
      high = Math.max(high, v[i]);
    }
    return [low, high];
  };
  const [x0, x1] = reach(right);
  const [y0, y1] = reach(up);
  const ROOM = 0.04;
  const most = Math.max(x1 - x0, y1 - y0, 1e-9);
  const room = most * ROOM;
  const scale = long / (most + 2 * room);
  const width = Math.max(16, Math.round((x1 - x0 + 2 * room) * scale));
  const height = Math.max(16, Math.round((y1 - y0 + 2 * room) * scale));
  const [left, top] = [(x0 + x1) / 2 - width / 2 / scale, (y0 + y1) / 2 + height / 2 / scale];
  const deep = new Float32Array(width * height).fill(-Infinity);
  const light = new Float32Array(width * height);
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const px = [a, b, c].map((i) => (right[i] - left) * scale);
    const py = [a, b, c].map((i) => (top - up[i]) * scale);
    const pz = [a, b, c].map((i) => near[i] * scale);
    const twice = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0]);
    if (Math.abs(twice) < 1e-9) continue;
    // How its height changes to the right and downwards, which is also how it is lit.
    const gx = ((pz[1] - pz[0]) * (py[2] - py[0]) - (pz[2] - pz[0]) * (py[1] - py[0])) / twice;
    const gy = ((pz[2] - pz[0]) * (px[1] - px[0]) - (pz[1] - pz[0]) * (px[2] - px[0])) / twice;
    const shine = (0.45 * gx + 0.55 * gy + 0.7) / Math.hypot(gx, gy, 1);
    const from = Math.max(0, Math.ceil(Math.min(...py) - 0.5));
    const to = Math.min(height - 1, Math.floor(Math.max(...py) - 0.5));
    for (let y = from; y <= to; y++) {
      let [low, high] = [Infinity, -Infinity];
      for (const [i, j] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ]) {
        const [u, v] = [py[i], py[j]];
        if (u === v || Math.min(u, v) > y + 0.5 || Math.max(u, v) < y + 0.5) continue;
        const x = px[i] + ((y + 0.5 - u) / (v - u)) * (px[j] - px[i]);
        low = Math.min(low, x);
        high = Math.max(high, x);
      }
      for (let x = Math.max(0, Math.ceil(low - 0.5)); x <= Math.min(width - 1, high - 0.5); x++) {
        const z = pz[0] + (x + 0.5 - px[0]) * gx + (y + 0.5 - py[0]) * gy;
        const at = y * width + x;
        if (z <= deep[at]) continue;
        deep[at] = z;
        light[at] = shine;
      }
    }
  }
  const on = Uint8Array.from(deep, (z) => (z > -Infinity ? 1 : 0));
  let [far, close] = [Infinity, -Infinity];
  for (const z of deep) {
    if (z === -Infinity) continue;
    far = Math.min(far, z);
    close = Math.max(close, z);
  }
  const span = close - far;
  const data = new Uint8ClampedArray(width * height * 4);
  const depth = grid(width, height);
  for (let i = 0; i < on.length; i++) {
    const grey = on[i] ? 70 + 165 * Math.max(0, Math.min(1, light[i])) : 255;
    data.set([grey, grey, grey, 255], i * 4);
    // What is farthest still stands out from what is behind it.
    const up = span > 1e-3 ? (deep[i] - far) / span : 1;
    depth.at[i] = on[i] ? 0.06 + 0.94 * up : 0;
  }
  return { picture: { width, height, data }, depth, on };
}

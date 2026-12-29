// A picture to try things with, drawn here: a snail between hills, with its true depth known.
import { clamp, grid, mix, smoothstep, type Grid, type Pixels } from "./raster.ts";

type V = readonly [number, number, number];
const length = (x: number, y: number, z: number) => Math.hypot(x, y, z);
/** Two shapes melted into each other. */
const soft = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return mix(b, a, h) - k * h * (1 - h);
};
const capsule = (p: V, a: V, b: V, ra: number, rb: number) => {
  const [px, py, pz] = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return length(px - bx * t, py - by * t, pz - bz * t) - mix(ra, rb, t);
};

const ground = (x: number, z: number) =>
  -0.86 + 0.1 * Math.sin(x * 1.3 + 0.4) * Math.cos(z * 0.9) + 0.012 * Math.sin(x * 5 + z * 3);

/** The distance to the nearest thing, and which: 0 ground, 1 body, 2 shell, 3 eyes, 4 mushroom cap, 5 stem. */
function scene(p: V): [number, number] {
  const [x, y, z] = p;
  let best: [number, number] = [(y - ground(x, z)) * 0.8, 0];
  const take = (d: number, what: number) => {
    if (d < best[0]) best = [d, what];
  };
  let body = capsule(p, [-1.0, -0.76, 0], [0.55, -0.72, 0], 0.07, 0.2);
  body = soft(body, capsule(p, [0.5, -0.7, 0], [0.98, -0.05, 0.05], 0.2, 0.17), 0.2);
  body = soft(body, length(x - 1.04, y - 0.06, z - 0.06) - 0.21, 0.1);
  body = soft(body, capsule(p, [1.0, 0.15, 0.15], [1.12, 0.62, 0.32], 0.045, 0.035), 0.05);
  body = soft(body, capsule(p, [1.02, 0.15, -0.02], [1.3, 0.52, -0.12], 0.045, 0.035), 0.05);
  take(body, 1);
  // The shell: a ball flattened from the side, with a spiral groove.
  const [sx, sy, sz] = [x + 0.12, y + 0.02, z];
  const r = Math.hypot(sx, sy);
  const turn = Math.atan2(sy, sx) / (2 * Math.PI);
  const groove = Math.abs(((((Math.log(Math.max(r, 0.02)) / 0.62 - turn) % 1) + 1) % 1) - 0.5);
  const ball = length(sx, sy, sz * 1.45) - 0.74;
  take(ball * 0.6 + 0.05 * (1 - smoothstep(0.02, 0.2, 0.5 - groove)) - 0.02, 2);
  take(length(x - 1.12, y - 0.64, z - 0.34) - 0.075, 3);
  take(length(x - 1.31, y - 0.54, z + 0.13) - 0.075, 3);
  const cap = Math.max(length(x + 1.45, (y - 0.02) * 1.25, z + 0.7) - 0.5, -y);
  take(cap * 0.8, 4);
  take(capsule(p, [-1.45, -0.95, -0.7], [-1.45, 0.05, -0.7], 0.15, 0.11), 5);
  return best;
}

function normal(p: V): V {
  const e = 0.003;
  const d = (x: number, y: number, z: number) => scene([p[0] + x, p[1] + y, p[2] + z])[0];
  const [x, y, z] = [d(e, 0, 0) - d(-e, 0, 0), d(0, e, 0) - d(0, -e, 0), d(0, 0, e) - d(0, 0, -e)];
  const n = length(x, y, z) || 1;
  return [x / n, y / n, z / n];
}

export function sample(width = 720, height = 540): { picture: Pixels; depth: Grid } {
  const data = new Uint8ClampedArray(width * height * 4);
  const depth = grid(width, height);
  const eye: V = [0.1, 0.35, 5.2];
  const FAR = 14;
  for (let v = 0; v < height; v++)
    for (let u = 0; u < width; u++) {
      const dx = ((u + 0.5) / width - 0.5) * 0.74;
      const dy = (0.5 - (v + 0.5) / height) * 0.74 * (height / width) - 0.085;
      const n = length(dx, dy, 1);
      const ray: V = [dx / n, dy / n, -1 / n];
      const at = (t: number): V => [eye[0] + ray[0] * t, eye[1] + ray[1] * t, eye[2] + ray[2] * t];
      let t = 2.6;
      let what = -1;
      for (let i = 0; i < 90 && t < FAR; i++) {
        const [d, w] = scene(at(t));
        if (d < 0.002) {
          what = w;
          break;
        }
        t += d;
      }
      const i = v * width + u;
      let c: V;
      if (what < 0) {
        // Sky, a low sun and hills behind hills.
        const up = 1 - v / height;
        const sun = Math.hypot(u / width - 0.76, (v / height - 0.2) * 0.75);
        const glow = Math.exp(-sun * 5);
        c = [
          mix(0.99, 0.42, up) + glow * 0.4,
          mix(0.8, 0.62, up) + glow * 0.25,
          mix(0.6, 0.82, up),
        ];
        if (sun < 0.055) c = [1, 0.95, 0.75];
        depth.at[i] = 0;
        for (let k = 0; k < 3; k++) {
          const edge =
            0.42 +
            k * 0.09 +
            0.05 * Math.sin((u / width) * (5 + k * 3) + k * 2.1) +
            0.02 * Math.sin((u / width) * (17 - k * 4) + k);
          if (v / height > edge) {
            c = [
              [0.62, 0.66, 0.74],
              [0.42, 0.55, 0.56],
              [0.27, 0.45, 0.36],
            ][k] as unknown as V;
            depth.at[i] = 0.1 + k * 0.08;
          }
        }
      } else {
        const p = at(t);
        const [nx, ny, nz] = normal(p);
        const [lx, ly, lz] = [0.55, 0.65, 0.52];
        const lit = Math.max(0, nx * lx + ny * ly + nz * lz);
        let shade = 1;
        for (let s = 0.06; s < 2.2 && shade > 0.05;) {
          const d = scene([p[0] + lx * s + nx * 0.02, p[1] + ly * s + ny * 0.02, p[2] + lz * s])[0];
          shade = Math.min(shade, Math.max(0, (9 * d) / s));
          s += clamp(d, 0.03, 0.25);
        }
        const near = clamp(scene([p[0] + nx * 0.12, p[1] + ny * 0.12, p[2] + nz * 0.12])[0] / 0.12);
        const grass = 0.5 + 0.5 * Math.sin(p[0] * 19 + p[2] * 13) * Math.sin(p[2] * 23 - p[0] * 7);
        const spot = Math.sin(p[0] * 11 + 1) * Math.sin(p[1] * 13) * Math.sin(p[2] * 9 + 2) > 0.42;
        const ring = 0.5 + 0.5 * Math.sin(Math.hypot(p[0] + 0.12, p[1] + 0.02) * 26);
        const base = (
          [
            [0.27 + 0.03 * grass, 0.48 + 0.04 * grass, 0.14],
            [0.86, 0.66, 0.44],
            [0.72 + 0.16 * ring, 0.3 + 0.22 * ring, 0.14 + 0.1 * ring],
            [0.07, 0.06, 0.07],
            spot ? [0.97, 0.94, 0.88] : [0.82, 0.13, 0.11],
            [0.93, 0.88, 0.78],
          ] as V[]
        )[what];
        const light = 0.3 * (0.4 + 0.6 * near) * (0.75 + 0.25 * ny) + 0.95 * lit * shade;
        const shine = what === 0 ? 0 : 0.35 * Math.max(0, nx * 0.3 + ny * 0.38 + nz * 0.87) ** 40;
        const fog = what === 0 ? smoothstep(6, FAR, t) * 0.55 : 0;
        c = [
          mix(base[0] * light * 1.12 + shine, 0.5, fog),
          mix(base[1] * light * 1.02 + shine, 0.6, fog),
          mix(base[2] * light * 0.92 + shine, 0.5, fog),
        ];
        depth.at[i] = clamp(0.34 + (0.66 * (8.5 - t)) / 4.4);
      }
      for (let k = 0; k < 3; k++) data[i * 4 + k] = 255 * clamp(c[k]) ** 0.88;
      data[i * 4 + 3] = 255;
    }
  return { picture: { width, height, data }, depth };
}

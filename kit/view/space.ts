// The numbers of a view in perspective. Matrices are 16 numbers, column by column, as
// the graphics card takes them.

export type Matrix = readonly number[];

/** What `b` does and then `a`. */
export const multiply = (a: Matrix, b: Matrix): number[] =>
  Array.from({ length: 16 }, (_, i) => {
    const row = i % 4;
    const col = i - row;
    return [0, 1, 2, 3].reduce((sum, k) => sum + (a[row + k * 4] ?? 0) * (b[col + k] ?? 0), 0);
  });

/**
 * What an eye at 0, 0, 0 sees that looks along -z: `angle` from the lowest to the highest,
 * in radians, `aspect` times as wide as high, and nothing nearer or farther than given.
 */
export function lens(angle: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan(angle / 2);
  const deep = near - far;
  // prettier-ignore
  return [
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) / deep, -1,
    0, 0, (2 * far * near) / deep, 0,
  ];
}

/** Where a place is seen, in pixels of the page from the upper left corner of the canvas. */
export function onCanvas(
  view: Matrix,
  place: readonly [x: number, y: number, z: number],
  { clientWidth, clientHeight }: { clientWidth: number; clientHeight: number },
): [x: number, y: number] {
  const row = (r: number) =>
    [...place, 1].reduce((sum, n, i) => sum + n * (view[r + i * 4] ?? 0), 0);
  const w = row(3);
  return [((row(0) / w + 1) / 2) * clientWidth, ((1 - row(1) / w) / 2) * clientHeight];
}

/** Whether something of a box can be seen: not all of it lies beyond one edge of the picture. */
export function inSight(
  view: Matrix,
  low: readonly [x: number, y: number, z: number],
  high: readonly [x: number, y: number, z: number],
): boolean {
  const corners = Array.from({ length: 8 }, (_, n) => {
    const place = [...low.map((v, a) => ((n >> a) & 1 ? (high[a] ?? 0) : v)), 1];
    const row = (r: number) => place.reduce((sum, v, i) => sum + v * (view[r + i * 4] ?? 0), 0);
    return { x: row(0), y: row(1), w: row(3) };
  });
  return ![
    ({ x, w }: { x: number; y: number; w: number }) => x > w,
    ({ x, w }: { x: number; y: number; w: number }) => x < -w,
    ({ y, w }: { x: number; y: number; w: number }) => y > w,
    ({ y, w }: { x: number; y: number; w: number }) => y < -w,
  ].some((beyond) => corners.every(beyond));
}

export type V3 = readonly [number, number, number];
/** Leaves everything where it is. */
// prettier-ignore
export const STAYS: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Moves everything by so much. */
// prettier-ignore
export const shift = (x: number, y: number, z: number): Matrix =>
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

export const unit = ([x, y, z]: V3): V3 => {
  const long = Math.hypot(x, y, z) || 1;
  return [x / long, y / long, z / long];
};
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** What lies to the right of an eye that looks `to` somewhere. */
export const aside = (to: V3, up: V3): V3 => unit(cross(to, up));
/** Brings the world before an eye at `from` that looks `to` somewhere, both of length 1. */
export function look(from: V3, to: V3, up: V3): Matrix {
  const x = aside(to, up);
  const y = cross(x, to);
  // prettier-ignore
  return [x[0], y[0], -to[0], 0, x[1], y[1], -to[1], 0, x[2], y[2], -to[2], 0, -dot(x, from), -dot(y, from), dot(to, from), 1];
}

/** What a light sees that shines from `from` on a ball. */
export function shining(from: V3, middle: V3, r: number): number[] {
  const z = unit(from);
  const x = unit(cross(Math.abs(z[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1], z));
  const y = cross(z, x);
  const eye: V3 = [middle[0] + z[0] * r, middle[1] + z[1] * r, middle[2] + z[2] * r];
  // prettier-ignore
  const camera = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  // prettier-ignore
  return multiply([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / r, 0, 0, 0, -1, 1], camera);
}

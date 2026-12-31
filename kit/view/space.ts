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

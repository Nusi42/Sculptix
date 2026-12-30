// Flat drawings as outlines, the way texts and pictures come before they are cut into a print.

export type Vec2 = [x: number, y: number];

/** Outlines of one depth. Anticlockwise ones are filled, clockwise ones are holes. */
export interface Layer {
  polygons: Vec2[][];
  /** The share of the full depth, up to 1. */
  depth: number;
  /** Of a coloured picture. Its layers lie on each other: the later ones cover the earlier. */
  colour?: string;
}

/** What is drawn on a surface, in units of its own, y up. */
export interface Art {
  layers: Layer[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** How many of these units one pixel of the picture is. */
  perPixel?: number;
}

/** Twice the area inside a closed line: more than 0 when it goes anticlockwise. */
export function signedArea(p: readonly (readonly [x: number, y: number])[]): number {
  return p.reduce((sum, [x, y], i) => {
    const [nx, ny] = p[(i + 1) % p.length] ?? [0, 0];
    return sum + x * ny - nx * y;
  }, 0);
}

/** Whether a point is inside of closed lines; in a hole it is not. */
export function inside(polygons: Iterable<readonly Vec2[]>, x: number, y: number): boolean {
  let odd = false;
  for (const line of polygons) {
    let [bx, by] = line.at(-1) ?? [0, 0];
    for (const [ax, ay] of line) {
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
      [bx, by] = [ax, ay];
    }
  }
  return odd;
}

/** The box around everything drawn. */
export function boundsOf(layers: readonly Layer[]): Omit<Art, "layers" | "perPixel"> {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const { polygons } of layers)
    for (const [x, y] of polygons.flat()) {
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y);
    }
  return b;
}

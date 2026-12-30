// The outline of the object, seen from the front. In mm, y up, from the picture's lower left corner.
import type { Vec2 } from "manifold-3d";
import type { Design } from "./design.ts";
import { distanceInside } from "./raster.ts";
import { outlinesOf } from "./trace.ts";
import { signedArea } from "../kit/print/outline.ts";

/** Points on a full circle. */
const ROUND = 128;

export const circle = (x: number, y: number, rx: number, ry = rx, points = ROUND): Vec2[] =>
  Array.from({ length: points }, (_, i): Vec2 => {
    const a = (i / points) * 2 * Math.PI;
    return [x + rx * Math.cos(a), y + ry * Math.sin(a)];
  });

export const box = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

export function roundedBox(w: number, h: number, radius: number): Vec2[] {
  const r = Math.min(radius, w / 2 - 0.01, h / 2 - 0.01);
  if (r < 0.05) return box(0, 0, w, h);
  const corners = [
    [w - r, h - r],
    [r, h - r],
    [r, r],
    [w - r, r],
  ];
  return corners.flatMap(([cx, cy], q) =>
    Array.from({ length: 17 }, (_, i): Vec2 => {
      const a = ((q + i / 16) * Math.PI) / 2;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    }),
  );
}

function heart(w: number, h: number): Vec2[] {
  const raw = Array.from({ length: ROUND }, (_, i): Vec2 => {
    const t = (i / ROUND) * 2 * Math.PI;
    return [
      -16 * Math.sin(t) ** 3,
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
    ];
  });
  const [low, high] = [Math.min(...raw.map((p) => p[1])), Math.max(...raw.map((p) => p[1]))];
  return raw.map(([x, y]) => [(x / 32 + 0.5) * w, ((y - low) / (high - low)) * h]);
}

/** Everything that is not background, in one piece without holes, with a rim around it. */
function subject(
  labels: Uint8Array,
  shown: readonly boolean[],
  width: number,
  height: number,
  scale: number,
  /** Without a rim, and in as many parts as there are. */
  exact: boolean,
): Vec2[][] {
  const RIM = 1.6;
  if (exact) {
    const on = Uint8Array.from(labels, (l) => (l > 0 && shown[l] ? 1 : 0));
    if (!on.includes(1)) return [];
    // Where the picture ends, so does the outline.
    const inner = distanceInside(on, width, height).at.map((d, i) => {
      const [x, y] = [i % width, Math.floor(i / width)];
      return d > 1 && x > 0 && y > 0 && x < width - 1 && y < height - 1 ? 1 : 0;
    });
    return outlinesOf(Uint8Array.from(inner), width, height, scale, 1);
  }
  const free = Uint8Array.from(labels, (l) => (l > 0 && shown[l] ? 0 : 1));
  if (!free.includes(0)) return [];
  const away = distanceInside(free, width, height);
  const reach = RIM / scale;
  const mask = Uint8Array.from(away.at, (d) => (d <= reach ? 1 : 0));
  const loops = outlinesOf(mask, width, height, scale, 1.5);
  // Holes run the other way round than outlines do.
  const largest = loops.reduce<Vec2[]>(
    (a, b) => (Math.abs(signedArea(b)) > Math.abs(signedArea(a)) ? b : a),
    [],
  );
  const way = Math.sign(signedArea(largest));
  return loops.filter((l) => Math.sign(signedArea(l)) === way && Math.abs(signedArea(l)) > 60);
}

/** Empty when the shape is the subject and there is none yet. */
export function outlineOf(
  s: Design,
  labels: Uint8Array,
  points: { width: number; height: number },
): Vec2[][] {
  const w = s.width;
  const scale = w / points.width;
  const h = points.height * scale;
  const least = Math.min(w, h);
  switch (s.ball ? "rectangle" : s.shape) {
    case "rectangle":
      return [box(0, 0, w, h)];
    case "rounded":
      return [roundedBox(w, h, s.corner)];
    case "circle":
      return [circle(w / 2, h / 2, least / 2)];
    case "oval":
      return [circle(w / 2, h / 2, w / 2, h / 2)];
    case "hexagon": {
      const r = Math.min(w / 2, h / Math.sqrt(3));
      return [circle(w / 2, h / 2, r, r, 6)];
    }
    case "heart":
      return [heart(w, h)];
    case "arch": {
      const r = w / 2;
      const rise = Math.min(r, h * 0.8);
      const top = circle(r, h - rise, r, rise).slice(0, ROUND / 2 + 1);
      return [[[0, 0], [w, 0], ...top]];
    }
    case "subject":
      return subject(
        labels,
        s.layers.map((l) => l.shown),
        points.width,
        points.height,
        scale,
        // The world ends where it ends.
        s.map !== null && s.map.projection !== "web",
      );
  }
}

/** Line figures for the numbers on the backs, on a field 0.6 wide and 1 high. */
const FIGURES: Readonly<Record<string, readonly (readonly number[])[]>> = {
  "0": [[0, 0, 0.6, 0, 0.6, 1, 0, 1, 0, 0]],
  "1": [[0.1, 0.75, 0.35, 1, 0.35, 0]],
  "2": [[0, 1, 0.6, 1, 0.6, 0.5, 0, 0.5, 0, 0, 0.6, 0]],
  "3": [
    [0, 1, 0.6, 1, 0.6, 0, 0, 0],
    [0.15, 0.5, 0.6, 0.5],
  ],
  "4": [
    [0, 1, 0, 0.45, 0.6, 0.45],
    [0.45, 0.8, 0.45, 0],
  ],
  "5": [[0.6, 1, 0, 1, 0, 0.55, 0.6, 0.55, 0.6, 0, 0, 0]],
  "6": [[0.6, 1, 0, 1, 0, 0, 0.6, 0, 0.6, 0.5, 0, 0.5]],
  "7": [[0, 1, 0.6, 1, 0.2, 0]],
  "8": [
    [0, 0, 0.6, 0, 0.6, 1, 0, 1, 0, 0],
    [0, 0.5, 0.6, 0.5],
  ],
  "9": [[0.6, 0.5, 0, 0.5, 0, 1, 0.6, 1, 0.6, 0, 0, 0]],
  "-": [[0.1, 0.5, 0.5, 0.5]],
  ".": [[0.25, 0, 0.35, 0]],
  "^": [
    [0.3, 0, 0.3, 1],
    [0, 0.65, 0.3, 1, 0.6, 0.65],
  ],
};

/** Figures as strokes, centred on 0, 0; each a rectangle with its ends a little longer. */
export function figures(text: string, size: number, thick: number): Vec2[][] {
  const step = 0.95 * size;
  const start = (-(text.length - 1) * step) / 2 - 0.3 * size;
  return [...text].flatMap((sign, n) =>
    (FIGURES[sign] ?? []).flatMap((line) => {
      const out: Vec2[][] = [];
      for (let i = 0; i + 3 < line.length; i += 2) {
        const [ax, ay, bx, by] = line.slice(i, i + 4).map((v) => v * size);
        const long = Math.hypot(bx - ax, by - ay) || 1;
        const [ux, uy] = [((bx - ax) / long) * (thick / 2), ((by - ay) / long) * (thick / 2)];
        const at = (x: number, y: number): Vec2 => [start + n * step + x, y - size / 2];
        out.push([
          at(ax - ux + uy, ay - uy - ux),
          at(bx + ux + uy, by + uy - ux),
          at(bx + ux - uy, by + uy + ux),
          at(ax - ux - uy, ay - uy + ux),
        ]);
      }
      return out;
    }),
  );
}

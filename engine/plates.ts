// Lays the pieces on as few print beds as possible.
import type { Piece } from "./build.ts";
import type { Design } from "./design.ts";

/** The depth of the strip at the back that a prime tower gets, in mm. */
const TOWER = 45;

/** The part of the bed that pieces may use: colours that change by themselves need a prime tower. */
export function bedFor(s: Design): { width: number; depth: number } {
  const changes =
    s.filaments.length > 1 &&
    (s.style === "areas" ||
      s.style === "layers" ||
      s.style === "nozzle" ||
      (s.style === "bands" && s.change === "printer"));
  return { width: s.bedWidth, depth: s.bedDepth - (s.tower && changes ? TOWER : 0) };
}

export interface Placed {
  piece: number;
  plate: number;
  /** The piece's lower left corner on the bed, in mm. */
  x: number;
  y: number;
  /** A quarter, anticlockwise. */
  turned: boolean;
}

export interface Layout {
  plates: number;
  placed: Placed[];
}

const GAP = 5;
const EDGE = 4;

/** Whether a print of this height needs no tiles, as far as its picture tells; frames come on top. */
export function inOnePiece(s: Design, high: number): boolean {
  if (s.split !== "fit") return s.split === "none" || s.across * s.down === 1;
  const { width, depth } = bedFor(s);
  const frame = s.frame === "none" ? 0 : s.frameWidth * 2;
  const [a, b] = [s.width + frame, high + frame];
  const [w, d] = [width - 2 * EDGE, depth - 2 * EDGE];
  return (a <= w && b <= d) || (b <= w && a <= d);
}

interface Space {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What is left free around a piece, as the largest rectangles there are. */
function without(free: Space[], used: Space): Space[] {
  const out = free.flatMap((f) => {
    if (
      used.x >= f.x + f.w ||
      used.x + used.w <= f.x ||
      used.y >= f.y + f.h ||
      used.y + used.h <= f.y
    )
      return [f];
    return [
      { ...f, w: used.x - f.x },
      { ...f, h: used.y - f.y },
      { ...f, x: used.x + used.w, w: f.x + f.w - used.x - used.w },
      { ...f, y: used.y + used.h, h: f.y + f.h - used.y - used.h },
    ].filter((s) => s.w > 1 && s.h > 1);
  });
  const within = (a: Space, b: Space) =>
    a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  return out.filter(
    (a, i) => !out.some((b, j) => i !== j && within(a, b) && !(within(b, a) && i < j)),
  );
}

export function layOut(
  pieces: readonly Pick<Piece, "size" | "count">[],
  bed: { width: number; depth: number },
  copies = 1,
  /** Every piece on a plate of its own. */
  apart = false,
): Layout {
  const all = pieces.flatMap((p, i) =>
    Array.from({ length: p.count * copies }, () => ({ piece: i, w: p.size[0], h: p.size[1] })),
  );
  all.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h);
  const plates: Space[][] = [];
  const fresh = (): Space[] => [
    { x: EDGE, y: EDGE, w: bed.width - 2 * EDGE + GAP, h: bed.depth - 2 * EDGE + GAP },
  ];
  const placed: Placed[] = [];
  for (const { piece, w, h } of all) {
    let best: { plate: number; s: Space; turned: boolean; left: number } | undefined;
    const look = (free: Space[], plate: number) => {
      for (const s of free)
        for (const turned of [false, true]) {
          const [a, b] = turned ? [h, w] : [w, h];
          if (a + GAP > s.w + 0.01 || b + GAP > s.h + 0.01) continue;
          const left = Math.min(s.w - a, s.h - b) + (turned ? 0.01 : 0);
          if (!best || plate < best.plate || (plate === best.plate && left < best.left))
            best = { plate, s, turned, left };
        }
    };
    if (!apart) plates.forEach(look);
    if (!best) {
      plates.push(fresh());
      look(plates[plates.length - 1], plates.length - 1);
    }
    if (!best) {
      // Larger than the bed: it gets a plate for itself, in the middle.
      plates[plates.length - 1] = [];
      placed.push({
        piece,
        plate: plates.length - 1,
        x: (bed.width - w) / 2,
        y: (bed.depth - h) / 2,
        turned: false,
      });
      continue;
    }
    const { plate, s, turned } = best;
    const [a, b] = turned ? [h, w] : [w, h];
    placed.push({ piece, plate, x: s.x, y: s.y, turned });
    plates[plate] = without(plates[plate], { x: s.x, y: s.y, w: a + GAP, h: b + GAP });
  }
  // Everything on a plate moves to its middle.
  plates.forEach((_, plate) => {
    const own = placed.filter((p) => p.plate === plate);
    const right = Math.max(...own.map((p) => p.x + pieces[p.piece].size[p.turned ? 1 : 0]));
    const back = Math.max(...own.map((p) => p.y + pieces[p.piece].size[p.turned ? 0 : 1]));
    const [left, front] = [Math.min(...own.map((p) => p.x)), Math.min(...own.map((p) => p.y))];
    for (const p of own) {
      p.x += (bed.width - (right - left)) / 2 - left;
      p.y += (bed.depth - (back - front)) / 2 - front;
    }
  });
  return { plates: plates.length, placed };
}

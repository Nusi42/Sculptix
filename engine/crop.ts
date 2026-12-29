// The frame that says what is kept of a picture.

export interface Frame {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Which edges a handle moves: -1 the left or upper one, 1 the other, 0 none. */
export type Handle = readonly [-1 | 0 | 1, -1 | 0 | 1];
/** No side gets shorter than this. */
export const LEAST = 16;

/** The frame after a handle went to a place; with a `ratio` of width to height it keeps that. */
export function dragged(
  f: Frame,
  [hx, hy]: Handle,
  to: { x: number; y: number },
  size: { width: number; height: number },
  ratio?: number,
): Frame {
  const along = (way: number, a: number, b: number, at: number, all: number) => {
    const fixed = way < 0 ? b : a;
    const middle = (a + b) / 2;
    const most = way > 0 ? all - fixed : way < 0 ? fixed : 2 * Math.min(middle, all - middle);
    const long = way === 0 ? b - a : way * (at - fixed);
    const from = (l: number) => (way > 0 ? fixed : way < 0 ? fixed - l : middle - l / 2);
    return { most, long: Math.max(LEAST, long), from };
  };
  const x = along(hx, f.x0, f.x1, to.x, size.width);
  const y = along(hy, f.y0, f.y1, to.y, size.height);
  let [w, l] = [x.long, y.long];
  if (ratio === undefined) [w, l] = [Math.min(w, x.most), Math.min(l, y.most)];
  else {
    if (hx !== 0 && hy !== 0) w = Math.max(w, l * ratio);
    else if (hx === 0) w = l * ratio;
    w = Math.min(w, x.most, y.most * ratio);
    l = w / ratio;
  }
  const [x0, y0] = [x.from(w), y.from(l)];
  return { x0, y0, x1: x0 + w, y1: y0 + l };
}

/** The largest frame of a ratio within another, around the same middle. */
export function shaped(f: Frame, ratio: number): Frame {
  const [w, l] = [f.x1 - f.x0, f.y1 - f.y0];
  const wide = Math.min(w, l * ratio);
  const high = wide / ratio;
  const [x0, y0] = [(f.x0 + f.x1 - wide) / 2, (f.y0 + f.y1 - high) / 2];
  return { x0, y0, x1: x0 + wide, y1: y0 + high };
}

// How filaments look on and in each other.
import { linear, unlinear, type Rgb } from "../kit/print/colour.ts";
import { filmOf } from "../kit/print/film.ts";

/** What is seen when a layer lies on something of another colour: yellow over cyan is green, as in print. */
export function over(top: Rgb, below: Rgb, thick: number, distance: number): Rgb {
  const { back, through } = filmOf(top, thick, distance);
  const at = (i: 0 | 1 | 2) => {
    // Light goes back and forth between the two.
    const under = linear(below[i]);
    return unlinear(back[i] + (through[i] ** 2 * under) / (1 - back[i] * under));
  };
  return [at(0), at(1), at(2)];
}

/**
 * Filaments melted together, by share (Kubelka and Munk's model for paint):
 * blue and yellow make green, not the grey that light would make.
 */
export function blended(parts: readonly { rgb: Rgb; share: number }[]): Rgb {
  const all = parts.reduce((n, p) => n + p.share, 0) || 1;
  const at = (i: 0 | 1 | 2) => {
    const ks = parts.reduce((sum, { rgb, share }) => {
      const r = Math.max(0.012, linear(rgb[i]));
      return sum + (share / all) * ((1 - r) ** 2 / (2 * r));
    }, 0);
    return unlinear(1 + ks - Math.sqrt(ks * ks + 2 * ks));
  };
  return [at(0), at(1), at(2)];
}

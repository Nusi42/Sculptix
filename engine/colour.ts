// How filaments look on and in each other.
import type { Rgb } from "../kit/print/colour.ts";

/** One of red, green and blue as an amount of light, 0 to 1, and back. */
export const linear = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const unlinear = (v: number): number => {
  const s = Math.min(1, Math.max(0, v));
  return 255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055);
};

/** A thin layer of a filament: what it throws back and what it lets through, for red, green, blue. */
interface Film {
  back: Rgb;
  through: Rgb;
}

/** One colour of light in a layer that scatters it and swallows it, `ks` as much of the one as of the other. */
function light(ks: number, scatter: number): { back: number; through: number } {
  const a = 1 + ks;
  const b = Math.max(1e-3, Math.sqrt(a * a - 1));
  const e = Math.min(60, b * scatter);
  const [sh, ch] = [Math.sinh(e), Math.cosh(e)];
  const d = a * sh + b * ch;
  return { back: sh / d, through: b / d };
}

const films = new Map<string, Film>();
/**
 * Kubelka and Munk's model: each layer swallows some light and scatters some.
 * So yellow over cyan is green, as in print. The transmission distance, where
 * a tenth of the light gets through, says how strongly the filament scatters.
 */
function filmOf(rgb: Rgb, thick: number, distance: number): Film {
  const key = `${rgb.join()} ${thick} ${distance}`;
  let film = films.get(key);
  if (film) return film;
  const ks = rgb.map((v) => {
    const r = Math.min(0.97, Math.max(0.012, linear(v)));
    return (1 - r) ** 2 / (2 * r);
  }) as unknown as Rgb;
  const passed = (scatter: number) =>
    0.2126 * light(ks[0], scatter).through +
    0.7152 * light(ks[1], scatter).through +
    0.0722 * light(ks[2], scatter).through;
  let [low, high] = [0, 40];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (passed(middle) > 0.1) low = middle;
    else high = middle;
  }
  const scatter = (low * thick) / Math.max(0.01, distance);
  const [r, g, b] = ks.map((k) => light(k, scatter));
  film = {
    back: [r.back, g.back, b.back],
    through: [r.through, g.through, b.through],
  };
  if (films.size > 2000) films.clear();
  films.set(key, film);
  return film;
}

/** What is seen when a layer lies on something of another colour. */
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

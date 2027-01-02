// How much light gets through a filament. Kubelka and Munk's model: each layer swallows some
// light and scatters some. The transmission distance, where a tenth of the light still gets
// through, says how strongly a filament scatters.
import { linear, rgbOf, usualColour, type Finish, type Rgb, type Spool } from "./colour.ts";
import { SOFT, type Material } from "./estimate.ts";

/** A layer of a filament: what it throws back and what it lets through, for red, green, blue. */
export interface Film {
  back: Rgb;
  through: Rgb;
}
/**
 * What 1 mm of a filament does to light. What lies behind each other adds up, in any order:
 * both numbers times the thickness, over all filaments on the way.
 */
export interface Hides {
  swallows: Rgb;
  scatters: number;
}

/** One colour of light in a layer that scatters it and swallows it so much in all. */
function light(swallows: number, scatters: number): { back: number; through: number } {
  const both = swallows + scatters;
  const q = Math.min(60, Math.sqrt(swallows * (swallows + 2 * scatters)));
  const sh = q < 1e-4 ? 1 : Math.sinh(q) / q;
  const d = both * sh + Math.cosh(q);
  return { back: (scatters * sh) / d, through: 1 / d };
}
/** The same for a shader, which has the sums of a way: red, green and blue swallow, `a` scatters. */
export const THROUGH = `
vec3 through(vec4 hides) {
  vec3 q = clamp(sqrt(hides.rgb * (hides.rgb + 2.0 * hides.a)), 1e-3, 40.0);
  return 1.0 / ((hides.rgb + hides.a) * sinh(q) / q + cosh(q));
}`;

/** How bright a light of these colours is. */
const brightness = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** How often a colour swallows light for each time it scatters it. */
const swallowed = (rgb: Rgb): Rgb =>
  rgb.map((v) => {
    const r = Math.min(0.97, Math.max(0.012, linear(v)));
    return (1 - r) ** 2 / (2 * r);
  }) as unknown as Rgb;

const known = new Map<string, Hides>();
/** What a filament of this colour does, if a tenth of the light gets through `distance` mm. */
export function hides(rgb: Rgb, distance: number): Hides {
  const key = `${rgb.join()} ${distance}`;
  const before = known.get(key);
  if (before) return before;
  const ks = swallowed(rgb);
  const passed = (scatters: number) =>
    brightness(ks.map((k) => light(k * scatters, scatters).through) as unknown as Rgb);
  let [low, high] = [0, 40];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (passed(middle) > 0.1) low = middle;
    else high = middle;
  }
  const scatters = low / Math.max(0.01, distance);
  const made = { swallows: ks.map((k) => k * scatters) as unknown as Rgb, scatters };
  if (known.size > 2000) known.clear();
  known.set(key, made);
  return made;
}

/** What a layer `thick` mm thick throws back and lets through. */
export function filmOf(rgb: Rgb, thick: number, distance: number): Film {
  const { swallows, scatters } = hides(rgb, distance);
  const [r, g, b] = [0, 1, 2].map((i) => light((swallows[i] ?? 0) * thick, scatters * thick)) as [
    ...[ReturnType<typeof light>, ReturnType<typeof light>, ReturnType<typeof light>],
  ];
  return { back: [r.back, g.back, b.back], through: [r.through, g.through, b.through] };
}

/** How many times as far light gets in a translucent filament: a guess, nobody measured it. */
export const TRANSLUCENT_GUESS = 3;

/**
 * Through how many mm of a filament a tenth of the light gets: a guess from its colour, for when
 * nothing better is known. Dark ones hide more.
 */
export function guessedDistance(colour: string, finish: Finish): number {
  const [r, g, b] = rgbOf(colour);
  const bright = brightness([linear(r), linear(g), linear(b)]);
  const strong = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  const far = 0.6 + 4.6 * bright ** 0.8 + 1.2 * strong * (0.3 + bright);
  return Math.round(far * (finish === "translucent" ? TRANSLUCENT_GUESS : 1) * 10) / 10;
}

/**
 * How much of a light comes through `mm` of a filament, from 0 to 1. One that changes its colour
 * hides as its mean colour does, as the view shows it. `distance` is known for some filaments.
 */
export function passes(
  spool: Pick<Spool, "colour" | "cycle"> & { finish: Finish; distance?: number },
  mm: number,
): number {
  const colour = usualColour({ ...spool, metres: 1 });
  const far = spool.distance ?? guessedDistance(colour, spool.finish);
  return brightness(filmOf(rgbOf(colour), Math.max(0, mm), far).through);
}

/** So little of the light makes it hardly worth having. */
const HARDLY = 0.03;
/** What to say of a wall `mm` thick of a filament that lets hardly any light through, if it does not. */
export const darkNote = (
  spool: Parameters<typeof passes>[0],
  mm: number,
): [said: string] | undefined =>
  passes(spool, mm) < HARDLY
    ? [
        "Hardly any light gets through this filament. Choose a lighter or translucent one, or make the wall thinner.",
      ]
    : undefined;

/** What has to be said wherever something is made for a light inside, and the values for it. */
export const ledNote = (material: Material): [said: string, material: string, soft: number] => [
  "Only for an LED light that stays cool. Never use a candle or a bulb that gets hot: {0} gets soft from about {1} °C.",
  material,
  SOFT[material],
];

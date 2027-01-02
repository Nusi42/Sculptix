// Reads values from anywhere, such as a file: what is missing or cannot be gets its usual value,
// and nothing throws. Each program says its own limits, choices and usual values. Once files were
// released that were read so, what these give for a value must not change.
import { clamp } from "../print/numbers.ts";

export type Loose = Readonly<Record<string, unknown>>;
export type Limits = readonly [min: number, max: number];

export const isRecord = (raw: unknown): raw is Loose => typeof raw === "object" && raw !== null;
/** The entries of anything; none where it is no object. */
export const record = (raw: unknown): Loose => (isRecord(raw) ? raw : {});

/** A number beyond its limits goes to the nearer one; what is no number, or has no end, is `usual`. */
export const numberIn = (v: unknown, [min, max]: Limits, usual: number): number =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : usual;

/** The choice that it is, or the usual one. */
export const oneOf = <T>(all: readonly T[], v: unknown, usual: T): T =>
  all.find((a) => a === v) ?? usual;

/** A switch, which only true and false are. */
export const yes = (v: unknown, usual: boolean): boolean => (typeof v === "boolean" ? v : usual);

/** A text of at most so many signs. Where it must say something, `blank` takes one of spaces only for none. */
export const textIn = (
  v: unknown,
  most: number,
  usual: string,
  { blank = true }: { blank?: boolean } = {},
): string => (typeof v === "string" && (blank || v.trim() !== "") ? v.slice(0, most) : usual);

const mapped = <K extends string, V>(keys: readonly K[], of: (key: K) => V): Record<K, V> =>
  Object.fromEntries(keys.map((key) => [key, of(key)])) as Record<K, V>;
const keysOf = <K extends string>(all: Readonly<Record<K, unknown>>) => Object.keys(all) as K[];

/** All the numbers of a table of limits. Those that are `whole` are rounded, within the limits. */
export const numbersIn = <K extends string>(
  raw: Loose,
  limits: Readonly<Record<K, Limits>>,
  usual: Readonly<Record<NoInfer<K>, number>>,
  whole: readonly NoInfer<K>[] = [],
): Record<K, number> =>
  mapped(keysOf(limits), (key) => {
    const v = numberIn(raw[key], limits[key], usual[key]);
    return whole.includes(key) ? Math.round(v) : v;
  });

/** All the choices of a table of lists. */
export const choicesIn = <C extends Readonly<Record<string, readonly unknown[]>>>(
  raw: Loose,
  all: C,
  usual: { readonly [K in keyof C]: C[K][number] },
): { -readonly [K in keyof C]: C[K][number] } =>
  mapped(Object.keys(all), (key) => oneOf(all[key] ?? [], raw[key], usual[key])) as {
    -readonly [K in keyof C]: C[K][number];
  };

type Switches<U> = { [K in keyof U as U[K] extends boolean ? K : never]: boolean };
/** All the switches among the usual values, which are those that are true or false there. */
export const switchesIn = <U extends object>(raw: Loose, usual: U): Switches<U> =>
  Object.fromEntries(
    Object.entries(usual).flatMap(([key, v]) =>
      typeof v === "boolean" ? [[key, yes(raw[key], v)]] : [],
    ),
  ) as Switches<U>;

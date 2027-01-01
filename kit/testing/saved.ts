// The guard of what people have saved: samples of files as each version wrote them, and what
// they gave. They stay as they are for good; when one of them no longer opens as it did,
// something people have saved would mean something else.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { holds } from "../work/saved.ts";

export interface Samples<Work> {
  /** Usually "tests/saved". */
  folder: string;
  /** What the program's files end in, such as ".json". */
  ending: string;
  /** Opens a file as the page does. */
  open: (bytes: Uint8Array<ArrayBuffer>) => Work | Promise<Work>;
  /** Every setting of it, as plain data. */
  settings: (work: Work) => unknown;
  /** A few figures of what is made of it, such as volume and size. */
  measure: (work: Work) => Record<string, number> | Promise<Record<string, number>>;
  /**
   * Every setting with its usual value. A list of things has one of them, with the usual
   * values of its own.
   */
  usual: unknown;
  /** Settings no sample can have another value for, by path as `marks[].size`, and why. */
  without: Readonly<Record<string, string>>;
}

interface Gave {
  settings: unknown;
  figures: Record<string, number>;
}
const GAVE = ".gave.json";
/** By how much a figure may differ: the engine may change how it cuts a curve into pieces. */
const NEAR = 0.001;

/**
 * What is wrong, to be compared with an empty list: samples that do not open as they did,
 * and settings that no sample of the newest version has at another than the usual value.
 */
export async function savedFaults<Work>(o: Samples<Work>): Promise<string[]> {
  const faults: string[] = [];
  const names = namesIn(o.folder).filter((n) => n.endsWith(o.ending) && !n.endsWith(GAVE));
  if (names.length === 0) return [`no samples in ${o.folder}: write them with writeSamples`];
  const given = new Map<string, unknown>();
  for (const name of names) {
    const before = JSON.parse(readFileSync(join(o.folder, name + GAVE), "utf8")) as Gave;
    try {
      const work = await o.open(new Uint8Array(readFileSync(join(o.folder, name))));
      const settings = plain(o.settings(work));
      given.set(name, settings);
      for (const [path, value] of leaves(before.settings))
        if (!holds(at(settings, path), value))
          faults.push(`${name}: ${path.join(".")} was ${JSON.stringify(value)}`);
      const now = await o.measure(work);
      for (const [figure, was] of Object.entries(before.figures)) {
        const is = now[figure] ?? NaN;
        if (!(Math.abs(is - was) <= Math.abs(was) * NEAR + 1e-6))
          faults.push(`${name}: ${figure} was ${was}, is ${is}`);
      }
    } catch (e) {
      faults.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const newest = names.map(versionOf).sort(byVersion).at(-1);
  const newestOnes = names.filter((n) => versionOf(n) === newest).map((n) => given.get(n));
  for (const [path, value] of shapes(plain(o.usual))) {
    if (path in o.without) continue;
    const all = newestOnes.flatMap((one) => valuesAt(one, path));
    if (!all.some((v) => JSON.stringify(v) !== JSON.stringify(value)))
      faults.push(`no sample of ${newest} has another ${path} than usual: write new ones`);
  }
  return faults;
}

/**
 * Writes the samples of the version that is being worked on, in place of those it had. A
 * released version has its samples for good, so this is refused without "-dev".
 */
export async function writeSamples<Work>(
  o: Samples<Work>,
  files: readonly Uint8Array<ArrayBuffer>[],
): Promise<void> {
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const next = /^(\d+\.\d+\.\d+)-dev$/.exec(version)?.[1];
  if (next === undefined) throw new Error(`${version} is released: its samples stay as they are`);
  mkdirSync(o.folder, { recursive: true });
  for (const name of namesIn(o.folder)) if (versionOf(name) === next) rmSync(join(o.folder, name));
  for (const [i, bytes] of files.entries()) {
    const work = await o.open(bytes);
    const gave: Gave = { settings: o.settings(work), figures: await o.measure(work) };
    const file = join(o.folder, `${next}_${i + 1}${o.ending}`);
    writeFileSync(file, bytes);
    writeFileSync(file + GAVE, `${JSON.stringify(gave, null, 2)}\n`);
  }
}

/** What a file may hold, by names of the program's own, such as "mark.size" for a part of a part. */
export interface Promised {
  /** Every list to choose from. "" is a choice like any other. */
  choices: Readonly<Record<string, readonly string[]>>;
  /** What each number may be. */
  limits: Readonly<Record<string, readonly [least: number, most: number]>>;
}

/** What a file could have before and no longer can. */
function narrower(was: Promised, now: Promised): string[] {
  const gone = Object.entries(was.choices).flatMap(([name, all]) =>
    all
      .filter((v) => !now.choices[name]?.includes(v))
      .map((v) => `${name} has no ${JSON.stringify(v)} any more`),
  );
  const less = Object.entries(was.limits).flatMap(([name, [least, most]]) => {
    const [low, high] = now.limits[name] ?? [Infinity, -Infinity];
    return low > least || high < most ? [`${name} is narrower than ${least} to ${most}`] : [];
  });
  return [...gone, ...less];
}

/**
 * The guard of what a file may hold: no choice goes, no limit becomes narrower, and everything
 * new is promised too. `file` is usually "tests/promised.json"; a line for each fault.
 */
export function promiseFaults(file: string, now: Promised): string[] {
  if (!existsSync(file)) return [`there is no ${file}: write it with writePromise`];
  const was = JSON.parse(readFileSync(file, "utf8")) as Promised;
  const faults = narrower(was, now);
  const isNew = narrower(now, was).length > 0;
  return isNew && faults.length === 0 ? [`${file} lacks something new: write it anew`] : faults;
}

/** Promises what is there now. It is refused when that is less than what was promised. */
export function writePromise(file: string, now: Promised): void {
  const faults = existsSync(file)
    ? narrower(JSON.parse(readFileSync(file, "utf8")) as Promised, now)
    : [];
  const { choices, limits } = now;
  // JSON has no word for infinity.
  for (const [name, [least, most]] of Object.entries(limits))
    if (!Number.isFinite(least) || !Number.isFinite(most)) faults.push(`${name} has no limit`);
  if (faults.length > 0) throw new Error(faults.join("; "));
  writeFileSync(file, `${JSON.stringify({ choices, limits }, null, 2)}\n`);
}

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}
/** "1.2.0" of "1.2.0_3.json". */
const versionOf = (name: string) => name.split("_")[0] ?? "";
const byVersion = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
/** As it is in a file: without what JSON leaves out. */
const plain = (x: unknown): unknown => JSON.parse(JSON.stringify(x)) as unknown;
const isThing = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

/** Every single value with the way to it. An empty list or thing is one, too. */
function* leaves(x: unknown, path: string[] = []): Generator<[string[], unknown]> {
  if (isThing(x) && Object.keys(x).length > 0)
    for (const [key, value] of Object.entries(x)) yield* leaves(value, [...path, key]);
  else yield [path, x];
}
const at = (x: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>((now, key) => (isThing(now) ? now[key] : undefined), x);

/** Every setting by path, `marks[].size` for that of each thing in a list, with its usual value. */
function* shapes(x: unknown, path = ""): Generator<[string, unknown]> {
  if (Array.isArray(x) && isThing(x[0])) yield* shapes(x[0], `${path}[]`);
  else if (isThing(x) && !Array.isArray(x) && Object.keys(x).length > 0)
    for (const [key, value] of Object.entries(x))
      yield* shapes(value, path ? `${path}.${key}` : key);
  else yield [path, x];
}
function valuesAt(x: unknown, path: string): unknown[] {
  let now = [x];
  for (const key of path.split(/\.|(?=\[\])/))
    now = now.flatMap((one) =>
      key === "[]"
        ? Array.isArray(one)
          ? (one as unknown[])
          : []
        : isThing(one) && key in one
          ? [one[key]]
          : [],
    );
  return now;
}

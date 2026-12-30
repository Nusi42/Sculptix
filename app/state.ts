// The work: the picture, its depth, the layers, what was done by hand, and the design.
import { DEFAULTS, LIMITS, type Design, type Layer } from "../engine/design.ts";
import { printerOf, type Bed } from "../kit/print/printers.ts";
import { readProject, writeProject, type Project } from "../engine/project.ts";
import type { Grid, Pixels } from "../engine/raster.ts";
import { History } from "../kit/work/history.ts";

export interface Work {
  name: string;
  picture: Pixels;
  /** The picture as a file, for saving. */
  packed: Uint8Array<ArrayBuffer>;
  depth: Grid | undefined;
  labels: Uint8Array;
  edit: Float32Array;
  design: Design;
}

/** Each step may hold a few MB; changes to the same setting in quick succession are one. */
const history = new History<Work>({ steps: 40, together: 900 });

let now: Work | undefined;

// ---- The printer ---------------------------------------------------------------------
// It belongs to the user, not to a piece of work: once chosen it holds for all that is
// opened, and it is no step to undo. Before that, work has the bed it came with.

type Printer = Bed & { printer: string };
const PRINTER = "Sculptix.printer";
const printerOnly = ({ printer, bedWidth, bedDepth }: Printer): Printer => ({
  printer,
  bedWidth,
  bedDepth,
});
function storedPrinter(): Printer | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(PRINTER) ?? "null") as Partial<Printer> | null;
    const { printer, bedWidth, bedDepth } = kept ?? {};
    const within = (v: unknown, [low, high]: readonly [number, number]): v is number =>
      typeof v === "number" && v >= low && v <= high;
    if (
      typeof printer === "string" &&
      within(bedWidth, LIMITS.bedWidth) &&
      within(bedDepth, LIMITS.bedDepth)
    )
      return { printer, bedWidth, bedDepth };
  } catch {
    // Without storage, or with something else in it, none was chosen.
  }
  return undefined;
}
let chosen = storedPrinter();

/** The print bed that counts now, and the printer of the list if it is still that one's. */
export function bed(): Printer {
  const all = printerOnly(chosen ?? design());
  return { ...all, printer: printerOf(all) };
}
/** The work as it is made on the user's printer. */
function onBed(w: Work): Work {
  const s = w.design;
  if (
    !chosen ||
    (s.printer === chosen.printer &&
      s.bedWidth === chosen.bedWidth &&
      s.bedDepth === chosen.bedDepth)
  )
    return w;
  return { ...w, design: { ...s, ...chosen } };
}
export function chooseBed(part: Partial<Printer>): void {
  chosen = printerOnly({ ...bed(), ...part });
  try {
    localStorage.setItem(PRINTER, JSON.stringify(chosen));
  } catch {
    // It holds until the page is closed.
  }
  if (!now) return;
  now = onBed(now);
  tell("design");
}

const listeners = new Set<(what: Changed) => void>();
/** What has to be done again: `all` after opening something. */
export type Changed = "all" | "work" | "design";

export const work = (): Work => {
  if (!now) throw new Error("nothing is open");
  return now;
};
export const isOpen = (): boolean => now !== undefined;
export const design = (): Design => now?.design ?? DEFAULTS;

export const onChange = (f: (what: Changed) => void) => listeners.add(f);
const tell = (what: Changed) => {
  for (const f of listeners) f(what);
};

/** Opens something else; what was open can be got back. */
export function open(w: Work): void {
  if (now) history.push(now, "");
  now = onBed(w);
  tell("all");
}

/** One step. Changes with the same `tag` in quick succession count as one. */
export function change(part: Partial<Work>, tag = "", quiet = false): void {
  if (!now) return;
  history.push(now, tag);
  now = onBed({ ...now, ...part });
  if (!quiet) tell(Object.keys(part).every((k) => k === "design") ? "design" : "work");
}

export const set = (part: Partial<Design>, tag = Object.keys(part).join()): void => {
  const s = design();
  // A map made larger is made higher, too: it stays as steep as it was.
  const depth =
    s.map && part.width !== undefined && part.depth === undefined
      ? { depth: Math.min(LIMITS.depth[1], (s.depth * part.width) / s.width) }
      : {};
  change({ design: { ...s, ...depth, ...part } }, tag);
};

export function setLayer(index: number, part: Partial<Layer>): void {
  const layers = design().layers.map((l, i) => (i === index ? { ...l, ...part } : l));
  set({ layers }, `layer ${index} ${Object.keys(part).join()}`);
}

/** Something that came later and is no step of its own, such as the depth from the AI. */
export function complete(part: Partial<Work>): void {
  if (!now) return;
  now = { ...now, ...part };
  tell("work");
}

export const finished = (): void => {
  tell("work");
};

export const canUndo = (): boolean => history.canUndo;
export const canRedo = (): boolean => history.canRedo;
function step(way: "undo" | "redo"): void {
  const next = now && history[way](now);
  if (!next) return;
  now = onBed(next);
  tell("all");
}
export const undo = (): void => {
  step("undo");
};
export const redo = (): void => {
  step("redo");
};

const projectOf = (w: Work): Project => ({
  name: w.name,
  design: w.design,
  picture: w.packed,
  width: w.picture.width,
  height: w.picture.height,
  depth: w.depth,
  labels: w.labels,
  edit: w.edit,
});
export const packedWork = (): Promise<Uint8Array<ArrayBuffer>> => writeProject(projectOf(work()));

export async function unpackedWork(
  bytes: Uint8Array<ArrayBuffer>,
  decode: (picture: Uint8Array<ArrayBuffer>, w: number, h: number) => Promise<Pixels>,
): Promise<Work> {
  const p = await readProject(bytes);
  const picture = await decode(p.picture, p.width, p.height);
  const { name, design: d, depth, labels, edit } = p;
  return { name, picture, packed: p.picture, depth, labels, edit, design: d };
}

// The last work is kept in the browser for the next visit.
const STORE = "work";
const store = (): Promise<IDBDatabase> =>
  new Promise((done, failed) => {
    const ask = indexedDB.open("Sculptix", 1);
    ask.onupgradeneeded = () => {
      ask.result.createObjectStore(STORE);
    };
    ask.onsuccess = () => {
      done(ask.result);
    };
    ask.onerror = () => {
      failed(new Error("no storage"));
    };
  });

export async function keep(): Promise<void> {
  if (!now) return;
  const bytes = await packedWork();
  const db = await store();
  await new Promise<void>((done, failed) => {
    const t = db.transaction(STORE, "readwrite");
    t.objectStore(STORE).put(bytes, "last");
    t.oncomplete = () => {
      done();
    };
    // A full disk shows only at the end, as an abort without an error before it.
    t.onerror = t.onabort = () => {
      failed(new Error("not kept"));
    };
  }).finally(() => {
    db.close();
  });
}

export async function kept(): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const db = await store();
  const found = await new Promise<unknown>((done) => {
    const ask = db.transaction(STORE).objectStore(STORE).get("last");
    ask.onsuccess = () => {
      done(ask.result);
    };
    ask.onerror = () => {
      done(undefined);
    };
  });
  db.close();
  return found instanceof Uint8Array ? (found as Uint8Array<ArrayBuffer>) : undefined;
}

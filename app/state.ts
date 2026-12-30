// The work: the picture, its depth, the layers, what was done by hand, and the design.
import { DEFAULTS, LIMITS, type Design, type Layer } from "../engine/design.ts";
import { printerOf, type Bed } from "../kit/print/printers.ts";
import { readProject, writeProject, type Project } from "../engine/project.ts";
import type { Grid, Pixels } from "../engine/raster.ts";
import { browserStore } from "../kit/work/database.ts";
import { OpenWork } from "../kit/work/open.ts";
import { keep, keptJson } from "../kit/work/store.ts";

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

let opened: OpenWork<Work> | undefined;
let starting: Promise<OpenWork<Work>> | undefined;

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
  // It may be of another version, or something else.
  const { printer, bedWidth, bedDepth } = (keptJson(PRINTER) ?? {}) as Partial<Printer>;
  const within = (v: unknown, [low, high]: readonly [number, number]): v is number =>
    typeof v === "number" && v >= low && v <= high;
  return typeof printer === "string" &&
    within(bedWidth, LIMITS.bedWidth) &&
    within(bedDepth, LIMITS.bedDepth)
    ? { printer, bedWidth, bedDepth }
    : undefined;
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
  keep(PRINTER, JSON.stringify(chosen));
  opened?.amend({});
}

export const work = (): Work => {
  if (!opened) throw new Error("nothing is open");
  return opened.now;
};
export const isOpen = (): boolean => opened !== undefined;
export const design = (): Design => opened?.now.design ?? DEFAULTS;

const listeners = new Set<(another: boolean) => void>();
/** Runs after every change; `another` after opening something, undo and redo. */
export const onChange = (f: (another: boolean) => void) => listeners.add(f);
let another = false;
const tell = () => {
  for (const f of listeners) f(another);
};
const toAnother = (go: () => void): void => {
  another = true;
  try {
    go();
  } finally {
    another = false;
  }
};

/** Goes on with the work of the last visit, or begins with `first`. */
export async function start(o: {
  first: () => Promise<Work>;
  decode: Decode;
  /** Runs once, when the browser does not keep the work. */
  lost: () => void;
}): Promise<void> {
  starting = OpenWork.start<Work>({
    store: browserStore("Sculptix"),
    key: "last",
    earlier: undefined,
    first: o.first,
    pack: (w) => writeProject(projectOf(w)),
    unpack: (packed) => {
      if (!(packed instanceof Uint8Array)) throw new Error("no work");
      return unpackedWork(packed as Uint8Array<ArrayBuffer>, o.decode);
    },
    fit: onBed,
    changed: tell,
    // Each step may hold a few MB.
    steps: 40,
    together: 900,
    quiet: 1500,
    lost: o.lost,
  });
  opened = await starting;
  toAnother(tell);
}

/** Opens something else; what was open can be got back. A file may come while the page begins. */
export async function open(w: Work): Promise<void> {
  await starting;
  toAnother(() => opened?.open(w));
}

/** One step. Changes with the same `tag` in quick succession count as one. */
export const change = (part: Partial<Work>, tag = ""): void => {
  opened?.change(part, tag);
};
/** Something that came later and is no step of its own, such as the depth from the AI. */
export const complete = (part: Partial<Work>): void => {
  opened?.amend(part);
};

/** The steps and the keeping, for the header: also before anything is open. */
export const steps = {
  undo: () => {
    toAnother(() => opened?.undo());
  },
  redo: () => {
    toAnother(() => opened?.redo());
  },
  get canUndo() {
    return opened?.canUndo ?? false;
  },
  get canRedo() {
    return opened?.canRedo ?? false;
  },
  settled: async () => {
    await opened?.settled();
  },
};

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

type Decode = (picture: Uint8Array<ArrayBuffer>, w: number, h: number) => Promise<Pixels>;
export async function unpackedWork(bytes: Uint8Array<ArrayBuffer>, decode: Decode): Promise<Work> {
  const p = await readProject(bytes);
  const picture = await decode(p.picture, p.width, p.height);
  const { name, design: d, depth, labels, edit } = p;
  return { name, picture, packed: p.picture, depth, labels, edit, design: d };
}

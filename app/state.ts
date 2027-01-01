// The work: the picture, its depth, the layers, what was done by hand, and the design.
import { clamp } from "../engine/raster.ts";
import { DEFAULTS, LIMITS, type Design, type Layer } from "../engine/design.ts";
import { projectFile, type Project } from "../engine/project.ts";
import type { Grid, Pixels } from "../engine/raster.ts";
import { browserStore } from "../kit/work/database.ts";
import { OpenWork } from "../kit/work/open.ts";
import { UserBed, type OwnBed } from "../kit/work/bed.ts";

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

const projects = projectFile(VERSION);
let opened: OpenWork<Work> | undefined;

// ---- The printer ---------------------------------------------------------------------

/** What the user said about the printer. */
export const mine = new UserBed({
  storedAs: "Sculptix.printer",
  changer: "Sculptix.changer",
  earlier: undefined,
  changed: () => {
    complete({});
  },
});
/** The print bed that counts now, and the printer of the list if it is still that one's. */
export const bed = (): OwnBed => mine.now(design());
/** The work as it is made on the user's printer. */
function onBed(w: Work): Work {
  const s = w.design;
  // Who only said whether it changes filaments has no bed yet: that of the design stays.
  const own: Partial<OwnBed> =
    mine.chosen ?? (mine.answered ? { oneFilament: mine.now(s).oneFilament } : {});
  const same = (Object.keys(own) as (keyof OwnBed)[]).every((key) => s[key] === own[key]);
  return same ? w : { ...w, design: { ...s, ...own } };
}

export const work = (): Work => {
  if (!opened) throw new Error("nothing is open");
  return opened.now;
};
/** The page shows before its work is there. */
export const isOpen = (): boolean => opened?.isReady ?? false;
export const design = (): Design => (isOpen() ? work().design : DEFAULTS);

/** What is standard for the work that is open, to tell what was changed. */
export let usual: () => Design = () => DEFAULTS;
export const usualIs = (f: () => Design): void => {
  usual = f;
};

const listeners = new Set<(another: boolean, amended: boolean) => void>();
/**
 * Runs after every change; `another` after opening something, undo and redo, `amended` when
 * only something was found out that belongs to what is there.
 */
export const onChange = (f: (another: boolean, amended: boolean) => void) => listeners.add(f);
const tell = (another: boolean, amended = false) => {
  for (const f of listeners) f(another, amended);
};

/** Until version 1.4 new work began in one filament that the printer changes: all else was chosen. */
const choices = ({ map, style, change: by }: Design): Partial<Design> =>
  map
    ? {}
    : { ...(style !== "one" && { nextStyle: style }), ...(by === "hand" && { nextChange: by }) };

/** Goes on with the work of the last visit, or begins with `first`. */
export function start(o: {
  first: () => Promise<Work>;
  decode: Decode;
  /** Runs once, when the browser does not keep the work. */
  lost: () => void;
}): OpenWork<Work> {
  return (opened = OpenWork.begin<Work>({
    store: browserStore("Sculptix"),
    key: "last",
    earlier: undefined,
    first: o.first,
    pack: (w) => projects.write(projectOf(w)),
    unpack: (packed) => {
      if (!(packed instanceof Uint8Array)) throw new Error("no work");
      return unpackedWork(packed as Uint8Array<ArrayBuffer>, o.decode, undefined, choices);
    },
    fit: onBed,
    changed: (_, by) => {
      tell(by === "open" || by === "undo" || by === "redo", by === "amend");
    },
    // Each step may hold a few MB.
    steps: 40,
    quiet: 1500,
    lost: o.lost,
  }));
}
/** Shows the work once it is there. */
export async function begun(): Promise<void> {
  await opened?.ready;
  tell(true);
}

/** Opens something else; what was open can be got back. A file may come while the page begins. */
export async function open(w: Work): Promise<void> {
  await opened?.open(w);
}

/** One step. Changes with the same `tag` in quick succession count as one. */
export const change = (part: Partial<Work>, tag = ""): void => {
  if (isOpen()) opened?.change(part, tag);
};
/** Something that came later and is no step of its own, such as the depth from the AI. */
export const complete = (part: Partial<Work>): void => {
  if (isOpen()) opened?.amend(part);
};

export const set = (part: Partial<Design>, tag = Object.keys(part).join()): void => {
  const s = design();
  // A map made larger is made higher, too: it stays as steep as it was. A lithophane of it is as
  // thick as light needs it, whatever its size.
  const key = s.style === "lithophane" ? "solidDepth" : "depth";
  const depth =
    s.map && part.width !== undefined && part.depth === undefined
      ? { [key]: clamp((s[key] * part.width) / s.width, ...LIMITS[key]) }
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
export const packedWork = (): Promise<Uint8Array<ArrayBuffer>> => projects.write(projectOf(work()));

type Decode = (picture: Uint8Array<ArrayBuffer>, w: number, h: number) => Promise<Pixels>;
/** `lost` is told the names of what the file had that this version does not know. */
export async function unpackedWork(
  bytes: Uint8Array<ArrayBuffer>,
  decode: Decode,
  lost: (names: string[]) => void = () => undefined,
  /** What somebody chose in work that does not say so. */
  chosen: (s: Design) => Partial<Design> = () => ({}),
): Promise<Work> {
  const p = await projects.read(bytes);
  if (p.lost.length > 0) lost(p.lost);
  const picture = await decode(p.picture, p.width, p.height);
  const { name, depth, labels, edit } = p;
  const made = p.chose ? p.design : { ...p.design, ...chosen(p.design) };
  return { name, picture, packed: p.picture, depth, labels, edit, design: made };
}

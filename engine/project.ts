// A project as a file: a ZIP with the settings, the picture and what was done by hand.
import { NAME_LIMITS, readDesign, type Design } from "./design.ts";
import { grid, type Grid } from "./raster.ts";
import { unzip, zip } from "../kit/print/zip.ts";
import { leftOut, saved, type Header, type Step } from "../kit/work/saved.ts";

export interface Project {
  name: string;
  design: Design;
  /** The picture as the browser packed it (PNG or WebP). */
  picture: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  depth: Grid | undefined;
  labels: Uint8Array;
  edit: Float32Array;
}

/** What a file is before anything in it was checked: `project.json` and the other entries. */
export interface Raw {
  about: Readonly<Record<string, unknown>>;
  files: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}
/** From format 1 to 2, from 2 to 3 and so on; the rules are in kit/docs/working-rules.md. */
const STEPS: readonly Step<Raw>[] = [];

/** A project out of a file, and the names of what the file had that this version does not know. */
export type Opened = Project & {
  lost: string[];
  /** Whether it says what somebody chose for the next picture, which version 1.4 did not. */
  chose: boolean;
};
/** What files say they were made with. */
export const PROGRAM = "Sculptix";
/** The largest side of a picture in points; larger ones are made smaller when they are opened. */
export const MOST_SIDE = 1600;
/** The longer side of a picture as it is worked on: finer than a nozzle draws on most prints. */
export const USUAL_SIDE = 1100;
/** Heights by hand are kept in steps of this. */
const STEP = 1 / 16000;

const bytesOf = (a: ArrayBufferView<ArrayBuffer>) =>
  new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

async function packed(p: Project, header: Header): Promise<Uint8Array<ArrayBuffer>> {
  const depth = p.depth;
  const about = {
    ...header,
    name: p.name,
    width: p.width,
    height: p.height,
    ...(depth && { depth: { width: depth.width, height: depth.height } }),
    design: p.design,
  };
  const entries = [
    { name: "project.json", bytes: new TextEncoder().encode(JSON.stringify(about, null, 1)) },
    { name: "picture", bytes: p.picture },
    { name: "layers", bytes: Uint8Array.from(p.labels) },
    { name: "by-hand", bytes: bytesOf(Int16Array.from(p.edit, (v) => Math.round(v / STEP))) },
  ];
  if (depth)
    entries.push({
      name: "depth",
      bytes: bytesOf(Uint16Array.from(depth.at, (v) => Math.round(v * 65535))),
    });
  return zip(entries);
}

const wrong = () => new Error("This file is damaged or of another kind.");
async function unpacked(bytes: Uint8Array<ArrayBuffer>): Promise<Raw> {
  const files = await unzip(bytes);
  const text = files.get("project.json");
  if (!text) throw wrong();
  try {
    const about = JSON.parse(new TextDecoder().decode(text)) as Raw["about"];
    return { about, files };
  } catch {
    throw wrong();
  }
}

function read({ about, files }: Raw): Opened {
  const picture = files.get("picture");
  if (!picture) throw wrong();
  const side = (v: unknown): number => {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > MOST_SIDE) throw wrong();
    return v;
  };
  const [width, height] = [side(about.width), side(about.height)];
  const n = width * height;
  const design = readDesign(about.design);
  const layers = files.get("layers");
  const hand = files.get("by-hand");
  const labels =
    layers?.length === n
      ? layers.map((l) => (l < design.layers.length ? l : 0))
      : new Uint8Array(n);
  const edit =
    hand?.length === n * 2
      ? Float32Array.from(new Int16Array(hand.slice().buffer), (v) => v * STEP)
      : new Float32Array(n);
  let depth: Grid | undefined;
  const kept = files.get("depth");
  if (kept && typeof about.depth === "object" && about.depth !== null) {
    const size = about.depth as Record<string, unknown>;
    const [w, h] = [side(size.width), side(size.height)];
    if (kept.length === w * h * 2)
      depth = grid(
        w,
        h,
        Float32Array.from(new Uint16Array(kept.slice().buffer), (v) => v / 65535),
      );
  }
  const name = typeof about.name === "string" ? about.name.slice(0, NAME_LIMITS.work) : PROGRAM;
  const given = typeof about.design === "object" && about.design ? about.design : {};
  const lost = [
    ...leftOut({ ...given }, design),
    // What was painted counts for nothing in another size.
    ...(layers && layers.length !== n ? ["layers"] : []),
    ...(hand && hand.length !== n * 2 ? ["by-hand"] : []),
    ...(kept && !depth ? ["depth"] : []),
  ];
  return {
    name,
    design,
    picture,
    width,
    height,
    depth,
    labels,
    edit,
    lost,
    chose: "nextStyle" in given,
  };
}

/** How projects are written and read; `version` is told to those who look into a file. */
export function projectFile(version: string) {
  const file = saved({ program: PROGRAM, version, steps: STEPS, read });
  return {
    write: (p: Project) => packed(p, file.header()),
    read: async (bytes: Uint8Array<ArrayBuffer>): Promise<Opened> => {
      const raw = await unpacked(bytes);
      return file.open(raw.about, raw);
    },
  };
}

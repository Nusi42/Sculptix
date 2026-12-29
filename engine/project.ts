// A project as a file: a ZIP with the settings, the picture and what was done by hand.
import { readDesign, type Design } from "./design.ts";
import { grid, type Grid } from "./raster.ts";
import { unzip, zip } from "../kit/print/zip.ts";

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

const FORMAT = 1;
/** The largest side of a picture in points; larger ones are made smaller when they are opened. */
export const MOST_SIDE = 1600;
/** Heights by hand are kept in steps of this. */
const STEP = 1 / 16000;

const bytesOf = (a: ArrayBufferView<ArrayBuffer>) =>
  new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

export async function writeProject(p: Project): Promise<Uint8Array<ArrayBuffer>> {
  const depth = p.depth;
  const about = {
    format: FORMAT,
    program: "Sculptix",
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

export async function readProject(bytes: Uint8Array<ArrayBuffer>): Promise<Project> {
  const files = await unzip(bytes);
  const wrong = () => new Error("This file is damaged or of another kind.");
  const text = files.get("project.json");
  const picture = files.get("picture");
  if (!text || !picture) throw wrong();
  let about: Record<string, unknown>;
  try {
    about = JSON.parse(new TextDecoder().decode(text)) as Record<string, unknown>;
  } catch {
    throw wrong();
  }
  if (typeof about.format !== "number" || about.program !== "Sculptix") throw wrong();
  if (about.format > FORMAT) throw new Error("This file is from a newer version of Sculptix.");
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
  const name = typeof about.name === "string" ? about.name.slice(0, 100) : "Sculptix";
  return { name, design, picture, width, height, depth, labels, edit };
}

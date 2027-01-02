// The files a print is saved as.
import type { Built, Slot } from "./build.ts";
import { changedByHand, type Design } from "./design.ts";
import { topOf } from "./paint.ts";
import { stand, type Layout } from "../kit/print/plates.ts";
import { moved } from "../kit/view/ready.ts";
import { crc32, zip, type ZipEntry } from "../kit/print/zip.ts";
import { writeObj } from "../kit/print/obj.ts";
import { writeStl } from "../kit/print/stl.ts";
import { write3mf, type Change } from "../kit/print/threemf.ts";
import type { Grid } from "./raster.ts";

const PROGRAM = "Sculptix";

export const FORMATS = ["3mf", "stl", "obj"] as const;
export type Format = (typeof FORMATS)[number];

/**
 * The stops of a painting whose filament is changed by hand, and all filaments of the print:
 * those that come at a stop are in none of its bodies.
 */
export function changesOf(
  s: Design,
  { slots }: Pick<Built, "slots">,
  bands: Design["bands"],
): { changes: Change[]; slots: Slot[] } {
  if (!changedByHand(s)) return { changes: [], slots };
  const all = [...slots];
  const changes = bands.slice(1).map(({ from, filament }) => {
    let at = all.findIndex((slot) => slot.filament === filament);
    if (at < 0) {
      const { name, colour } = s.filaments[filament];
      at = all.push({ name, colour, filament }) - 1;
    }
    return { next: topOf(from, s), filament: at + 1 };
  });
  return { changes, slots: all };
}

/** The corner of its plate, which files count from. */
const CORNER = { middle: [0, 0], size: [0, 0] } as const;

const safe = (name: string) => name.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "part";

/** Every plate as a file of its own, and for STL one for each filament on it. */
export async function platesAs(
  format: Format,
  name: string,
  built: Built,
  layout: Layout,
  { changes, slots: used }: ReturnType<typeof changesOf>,
): Promise<ZipEntry[]> {
  const out: ZipEntry[] = [];
  const things = built.pieces.map(({ name, parts }) => ({
    name,
    bodies: parts.map((part) => ({ ...part, filament: part.slot + 1 })),
  }));
  const filaments = used.map(({ name, colour }, i) => ({ number: i + 1, name, colour }));
  for (let plate = 0; plate < layout.plates; plate++) {
    const items = layout.items.filter((p) => p.plate === plate);
    const title = layout.plates > 1 ? `${name} plate ${plate + 1}` : name;
    if (format === "3mf") {
      out.push({
        name: `${title}.3mf`,
        bytes: await write3mf({ program: PROGRAM, title, filaments, things, items, changes }),
      });
      continue;
    }
    const bodies = items.flatMap((at) =>
      built.pieces[at.thing].parts.map((part) => ({
        ...moved(part, stand(at, CORNER)),
        name: part.name,
        slot: part.slot,
      })),
    );
    if (format === "obj") {
      out.push({ name: `${title}.obj`, bytes: writeObj(PROGRAM, bodies) });
      continue;
    }
    const slots = [...new Set(bodies.map((b) => b.slot))].sort((a, b) => a - b);
    for (const slot of slots)
      out.push({
        name:
          slots.length > 1
            ? `${title} ${slot + 1} ${safe(built.slots[slot].name)}.stl`
            : `${title}.stl`,
        bytes: writeStl(
          PROGRAM,
          bodies.filter((b) => b.slot === slot),
        ),
      });
  }
  return out;
}

/** How many filaments the bodies of one plate have, at most; what comes at a stop is not in them. */
export const filamentsIn = (built: Built, { items }: Layout): number =>
  [...Map.groupBy(items, (p) => p.plate).values()].reduce((most, on) => {
    const slots = on.flatMap((at) => built.pieces[at.thing].parts.map((part) => part.slot));
    return Math.max(most, new Set(slots).size);
  }, 0);

/** One file as it is, several in an archive. */
export const together = async (files: ZipEntry[], name: string): Promise<ZipEntry> =>
  files.length === 1 ? files[0] : { name: `${name}.zip`, bytes: await zip(files) };

/** A grey PNG with 16 bits a point, as CNC and laser programs take it: white is high. */
export async function writeDepthPng(g: Grid): Promise<Uint8Array<ArrayBuffer>> {
  let most = 1e-6;
  for (const v of g.at) most = Math.max(most, v);
  const raw = new Uint8Array(g.height * (1 + g.width * 2));
  for (let y = 0; y < g.height; y++)
    for (let x = 0; x < g.width; x++) {
      const v = Math.round((Math.max(0, g.at[y * g.width + x]) / most) * 65535);
      const at = y * (1 + g.width * 2) + 1 + x * 2;
      raw[at] = v >> 8;
      raw[at + 1] = v & 255;
    }
  const packed = new Uint8Array(
    await new Response(
      new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const head = new Uint8Array(13);
  new DataView(head.buffer).setUint32(0, g.width);
  new DataView(head.buffer).setUint32(4, g.height);
  head[8] = 16;
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk("IHDR", head),
    chunk("IDAT", packed),
    chunk("IEND", new Uint8Array(0)),
  ];
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

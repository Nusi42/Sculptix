// The files a print is saved as.
import type { Built } from "./build.ts";
import type { Design } from "./design.ts";
import { topOf } from "./paint.ts";
import type { Layout, Placed } from "./plates.ts";
import { crc32, zip, type ZipEntry } from "../kit/print/zip.ts";
import { writeStl, type Triangles } from "../kit/print/stl.ts";
import { write3mf, type Change } from "./threemf.ts";
import type { Grid } from "./raster.ts";

export const FORMATS = ["3mf", "stl", "obj"] as const;
export type Format = (typeof FORMATS)[number];

/** The stops of a painting whose filament is changed by hand. */
export function changesOf(s: Design, built: Built, bands: Design["bands"]): Change[] {
  if (s.style !== "bands" || s.change !== "hand" || s.ball) return [];
  return bands.slice(1).map((b) => ({
    z: topOf(b.from - 1, s),
    next: topOf(b.from, s),
    slot: Math.max(
      0,
      built.slots.findIndex((slot) => slot.filament === b.filament),
    ),
  }));
}

/** A body where it lies on its plate. */
function moved(mesh: Triangles, at: Placed, depth: number): Triangles {
  const from = mesh.positions;
  const positions = new Float32Array(from.length);
  for (let i = 0; i < from.length; i += 3) {
    positions[i] = at.turned ? at.x + depth - from[i + 1] : at.x + from[i];
    positions[i + 1] = at.turned ? at.y + from[i] : at.y + from[i + 1];
    positions[i + 2] = from[i + 2];
  }
  return { positions, triangles: mesh.triangles };
}

const safe = (name: string) => name.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "part";

function writeObj(bodies: readonly (Triangles & { name: string })[]): Uint8Array<ArrayBuffer> {
  const out: string[] = ["# Sculptix, millimetres\n"];
  let first = 1;
  for (const b of bodies) {
    const lines = [`o ${safe(b.name)}`];
    for (let i = 0; i < b.positions.length; i += 3)
      lines.push(`v ${b.positions[i]} ${b.positions[i + 1]} ${b.positions[i + 2]}`);
    for (let i = 0; i < b.triangles.length; i += 3)
      lines.push(
        `f ${b.triangles[i] + first} ${b.triangles[i + 1] + first} ${b.triangles[i + 2] + first}`,
      );
    first += b.positions.length / 3;
    out.push(lines.join("\n") + "\n");
  }
  return new TextEncoder().encode(out.join(""));
}

/** Every plate as a file of its own, and for STL one for each filament on it. */
export async function platesAs(
  format: Format,
  name: string,
  built: Built,
  layout: Layout,
  changes: readonly Change[],
): Promise<ZipEntry[]> {
  const out: ZipEntry[] = [];
  for (let plate = 0; plate < layout.plates; plate++) {
    const placed = layout.placed.filter((p) => p.plate === plate);
    const title = layout.plates > 1 ? `${name} plate ${plate + 1}` : name;
    if (format === "3mf") {
      const { pieces, slots } = built;
      out.push({
        name: `${title}.3mf`,
        bytes: await write3mf({ pieces, slots, placed, title, changes }),
      });
      continue;
    }
    const bodies = placed.flatMap((at) =>
      built.pieces[at.piece].parts.map((part) => ({
        ...moved(part, at, built.pieces[at.piece].size[1]),
        name: part.name,
        slot: part.slot,
      })),
    );
    if (format === "obj") {
      out.push({ name: `${title}.obj`, bytes: writeObj(bodies) });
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
          "Sculptix",
          bodies.filter((b) => b.slot === slot),
        ),
      });
  }
  return out;
}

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

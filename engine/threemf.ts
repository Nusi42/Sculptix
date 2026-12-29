// 3MF files: millimetres, one object for each piece, each body with its filament.
import type { Piece, Slot } from "./build.ts";
import type { Placed } from "./plates.ts";
import { zip, type ZipEntry } from "../kit/print/zip.ts";

const HEAD = `<?xml version="1.0" encoding="UTF-8"?>\n`;
const CORE = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const MODEL = "application/vnd.ms-package.3dmanufacturing-3dmodel+xml";
/** The materials' id; objects count on from it. */
const MATERIALS = 1;

/** Names may come from a file: what XML cannot hold becomes a space. */
const escape = (text: string) =>
  text
    .toWellFormed()
    .replace(/[\p{Cc}\uFFFE\uFFFF]/gu, " ")
    .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const encoded = (s: string) => new TextEncoder().encode(s);
const short = (v: number) => String(Math.round(v * 1000) / 1000);

/** A change of filament at a height, for printers that stop there. */
export interface Change {
  /** The top of the last layer before it, in mm. */
  z: number;
  /** The top of the first layer after it. */
  next: number;
  slot: number;
}

export interface Plate {
  pieces: readonly Piece[];
  slots: readonly Slot[];
  placed: readonly Placed[];
  title: string;
  changes: readonly Change[];
}

/** The pieces that lie on the plate, with the numbers of their objects. */
function numbered({ pieces, placed }: Plate) {
  let id = MATERIALS + 1;
  return [...new Set(placed.map((p) => p.piece))].map((n) => {
    const own = pieces[n].parts.map((part) => ({ id: id++, part }));
    // One thing on the plate made of several bodies gets a number of its own.
    return { n, name: pieces[n].name, id: own.length > 1 ? id++ : own[0].id, own };
  });
}

/** What Bambu Studio and OrcaSlicer read names and filaments from. */
export function settingsXml(plate: Plate): string {
  const data = (key: string, value: string | number) =>
    `<metadata key="${key}" value="${escape(String(value))}"/>`;
  const objects = numbered(plate).map(
    ({ id, name, own }) =>
      `<object id="${id}">${data("name", name)}${data("extruder", own[0].part.slot + 1)}${own
        .map(
          (o) =>
            `<part id="${o.id}" subtype="normal_part">${data("name", o.part.name)}${data("extruder", o.part.slot + 1)}</part>`,
        )
        .join("")}</object>`,
  );
  return `${HEAD}<config>${objects.join("")}</config>`;
}

/** The model as pieces of text: a large one is longer than one string may be. */
export function modelXml(plate: Plate): string[] {
  const { slots, placed, pieces, title } = plate;
  const out: string[] = [
    `${HEAD}<model unit="millimeter" xml:lang="en-US" xmlns="${CORE}">` +
      `<metadata name="Title">${escape(title)}</metadata><metadata name="Application">Sculptix</metadata>` +
      `<resources><basematerials id="${MATERIALS}">${slots
        .map((s) => `<base name="${escape(s.name)}" displaycolor="${s.colour.toUpperCase()}"/>`)
        .join("")}</basematerials>`,
  ];
  const groups = numbered(plate);
  for (const { id, name, own } of groups) {
    for (const o of own) {
      const { positions: p, triangles: t } = o.part;
      out.push(
        `<object id="${o.id}" type="model" name="${escape(o.part.name)}" pid="${MATERIALS}" pindex="${o.part.slot}"><mesh><vertices>`,
      );
      let text = "";
      const add = (more: string) => {
        text += more;
        if (text.length > 1 << 20) {
          out.push(text);
          text = "";
        }
      };
      for (let i = 0; i < p.length; i += 3)
        add(`<vertex x="${short(p[i])}" y="${short(p[i + 1])}" z="${short(p[i + 2])}"/>`);
      add("</vertices><triangles>");
      for (let i = 0; i < t.length; i += 3)
        add(`<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>`);
      out.push(text, "</triangles></mesh></object>");
    }
    if (own.length > 1)
      out.push(
        `<object id="${id}" type="model" name="${escape(name)}"><components>${own
          .map((o) => `<component objectid="${o.id}"/>`)
          .join("")}</components></object>`,
      );
  }
  const items = placed.map((at) => {
    const id = groups.find((g) => g.n === at.piece)?.id ?? 0;
    // Turned a quarter, the piece's depth is on the left of its corner.
    const x = at.turned ? at.x + pieces[at.piece].size[1] : at.x;
    const turn = at.turned ? "0 1 0 -1 0 0 0 0 1" : "1 0 0 0 1 0 0 0 1";
    return `<item objectid="${id}" transform="${turn} ${short(x)} ${short(at.y)} 0" printable="1"/>`;
  });
  out.push(`</resources><build>${items.join("")}</build></model>`);
  return out;
}

/**
 * Changes of filament by height, as PrusaSlicer keeps them. Bambu Studio reads
 * its own only from whole projects, which also hold every setting of a printer.
 */
function changeFiles({ changes, slots }: Plate): ZipEntry[] {
  if (changes.length === 0) return [];
  const colour = (c: Change) => slots[c.slot]?.colour.toUpperCase() ?? "#000000";
  const prusa = changes.map(
    (c) =>
      `<code print_z="${short(c.next)}" type="0" extruder="1" color="${colour(c)}" extra="" gcode="M600"/>`,
  );
  return [
    {
      name: "Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml",
      bytes: encoded(
        `${HEAD}<custom_gcodes_per_print_z>${prusa.join("")}<mode value="SingleExtruder"/></custom_gcodes_per_print_z>`,
      ),
    },
  ];
}

export async function write3mf(plate: Plate): Promise<Uint8Array<ArrayBuffer>> {
  const model = new Blob(modelXml(plate));
  return zip([
    {
      name: "[Content_Types].xml",
      bytes: encoded(
        `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="${MODEL}"/><Default Extension="config" ContentType="text/xml"/><Default Extension="xml" ContentType="text/xml"/></Types>`,
      ),
    },
    {
      name: "_rels/.rels",
      bytes: encoded(
        `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
      ),
    },
    { name: "3D/3dmodel.model", bytes: new Uint8Array(await model.arrayBuffer()) },
    { name: "Metadata/model_settings.config", bytes: encoded(settingsXml(plate)) },
    ...changeFiles(plate),
  ]);
}

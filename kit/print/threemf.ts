// 3MF files: millimetres, one object for each body, each with its filament.
import { encoded } from "./bytes.ts";
import type { Triangles } from "./stl.ts";
import { zip, type ZipEntry } from "./zip.ts";

export interface Filament {
  /** Its place in the printer, counted from 1. */
  number: number;
  name: string;
  /** As `#rrggbb`. */
  colour: string;
}

/** A solid of one filament. */
export interface Body extends Triangles {
  name: string;
  /** The number of its filament. */
  filament: number;
}

/** What lies on the plate as one: bodies that keep their places to each other. */
export interface Thing {
  name: string;
  bodies: readonly Body[];
}

/** A thing on the plate. The same one can lie there several times. */
export interface Item {
  /** Its place in the list of things. */
  thing: number;
  /** Turned a quarter around 0, 0 first, anticlockwise. */
  turned: boolean;
  /** Then moved by so much, in mm. The plate begins at 0, 0. */
  x: number;
  y: number;
}

/** A change of filament at a height, for printers that stop there. */
export interface Change {
  /** The top of the first layer after it, in mm. */
  next: number;
  /** The number of the filament that comes. */
  filament: number;
}

/** One plate. Several are several files. */
export interface Plate {
  /** The program that wrote it. */
  program: string;
  title: string;
  /** Those of the bodies and changes; there may be more. */
  filaments: readonly Filament[];
  things: readonly Thing[];
  items: readonly Item[];
  changes: readonly Change[];
}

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
const short = (v = 0) => String(Math.round(v * 1000) / 1000);

/** The place of a filament in the list; one that is not there would print in a wrong colour. */
function placeOf(filaments: readonly Filament[], number: number): number {
  const at = filaments.findIndex((f) => f.number === number);
  if (at < 0) throw new Error(`Filament ${number} is not in the list.`);
  return at;
}

/** The things that lie on the plate, with the numbers of their objects. */
function numbered({ things, items }: Plate) {
  let id = MATERIALS + 1;
  return [...new Set(items.map((i) => i.thing))].map((thing) => {
    const { name, bodies } = things[thing] ?? { name: "", bodies: [] };
    const own = bodies.map((body) => ({ id: id++, body }));
    const [first] = own;
    if (!first) throw new Error(`Thing ${thing} on the plate has no body.`);
    // One thing made of several bodies gets a number of its own.
    return { thing, name, own, first: first.body, id: own.length > 1 ? id++ : first.id };
  });
}

/**
 * What Bambu Studio and OrcaSlicer read names and filaments from. They do not take
 * either from the standard's own places.
 */
function* settingsXml(plate: Plate): Generator<string> {
  const data = (name: string, filament: number) =>
    `<metadata key="name" value="${escape(name)}"/><metadata key="extruder" value="${filament}"/>`;
  yield `${HEAD}<config>`;
  for (const { id, name, own, first } of numbered(plate)) {
    yield `<object id="${id}">${data(name, first.filament)}`;
    for (const { id: part, body } of own)
      yield `<part id="${part}" subtype="normal_part">${data(body.name, body.filament)}</part>`;
    yield "</object>";
  }
  yield "</config>";
}

function* modelXml(plate: Plate): Generator<string> {
  const { program, title, filaments, items } = plate;
  yield `${HEAD}<model unit="millimeter" xml:lang="en-US" xmlns="${CORE}">`;
  yield `<metadata name="Title">${escape(title)}</metadata>`;
  yield `<metadata name="Application">${escape(program)}</metadata>`;
  yield `<resources><basematerials id="${MATERIALS}">`;
  for (const { name, colour } of filaments)
    yield `<base name="${escape(name)}" displaycolor="${escape(colour.toUpperCase())}"/>`;
  yield "</basematerials>";
  const groups = numbered(plate);
  for (const { id, name, own } of groups) {
    for (const { id: part, body } of own) {
      const { positions: p, triangles: t } = body;
      const at = placeOf(filaments, body.filament);
      yield `<object id="${part}" type="model" name="${escape(body.name)}" pid="${MATERIALS}" pindex="${at}"><mesh><vertices>`;
      for (let i = 0; i < p.length; i += 3)
        yield `<vertex x="${short(p[i])}" y="${short(p[i + 1])}" z="${short(p[i + 2])}"/>`;
      yield "</vertices><triangles>";
      for (let i = 0; i < t.length; i += 3)
        yield `<triangle v1="${t[i] ?? 0}" v2="${t[i + 1] ?? 0}" v3="${t[i + 2] ?? 0}"/>`;
      yield "</triangles></mesh></object>";
    }
    if (own.length === 1) continue;
    yield `<object id="${id}" type="model" name="${escape(name)}"><components>`;
    for (const o of own) yield `<component objectid="${o.id}"/>`;
    yield "</components></object>";
  }
  yield "</resources><build>";
  for (const { thing, turned, x, y } of items) {
    const id = groups.find((g) => g.thing === thing)?.id ?? 0;
    const turn = turned ? "0 1 0 -1 0 0 0 0 1" : "1 0 0 0 1 0 0 0 1";
    yield `<item objectid="${id}" transform="${turn} ${short(x)} ${short(y)} 0" printable="1"/>`;
  }
  yield "</build></model>";
}

/**
 * Changes of filament by height, as PrusaSlicer keeps them. Bambu Studio reads
 * its own only from whole projects, which also hold every setting of a printer.
 */
function changeFiles({ changes, filaments }: Plate): ZipEntry[] {
  if (changes.length === 0) return [];
  const codes = changes.map(({ next, filament }) => {
    const colour = filaments[placeOf(filaments, filament)]?.colour.toUpperCase() ?? "";
    return `<code print_z="${short(next)}" type="0" extruder="1" color="${escape(colour)}" extra="" gcode="M600"/>`;
  });
  return [
    {
      name: "Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml",
      bytes: encoded([
        `${HEAD}<custom_gcodes_per_print_z>`,
        ...codes,
        `<mode value="SingleExtruder"/></custom_gcodes_per_print_z>`,
      ]),
    },
  ];
}

/** What a plate is called, counted from 0: by its number where there are several. */
export const plateTitle = (name: string, plate: number, plates: number): string =>
  plates > 1 ? `${name}-plate-${plate + 1}` : name;

/** A file for each plate, one after the other, as each is large while it is written. */
export async function plateFiles(
  program: string,
  name: string,
  plates: number,
  of: (plate: number) => Omit<Plate, "program" | "title">,
): Promise<ZipEntry[]> {
  const files: ZipEntry[] = [];
  for (let plate = 0; plate < plates; plate++) {
    const title = plateTitle(name, plate, plates);
    files.push({ name: `${title}.3mf`, bytes: await write3mf({ ...of(plate), program, title }) });
  }
  return files;
}

export async function write3mf(plate: Plate): Promise<Uint8Array<ArrayBuffer>> {
  return zip([
    {
      name: "[Content_Types].xml",
      bytes: encoded([
        `${HEAD}<Types xmlns="${PACKAGE}/content-types">`,
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`,
        `<Default Extension="model" ContentType="${MODEL}"/>`,
        `<Default Extension="config" ContentType="text/xml"/>`,
        `<Default Extension="xml" ContentType="text/xml"/></Types>`,
      ]),
    },
    {
      name: "_rels/.rels",
      bytes: encoded([
        `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">`,
        `<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
      ]),
    },
    { name: "3D/3dmodel.model", bytes: encoded(modelXml(plate)) },
    { name: "Metadata/model_settings.config", bytes: encoded(settingsXml(plate)) },
    ...changeFiles(plate),
  ]);
}

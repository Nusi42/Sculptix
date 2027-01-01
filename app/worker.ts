// The slow work, off the page's thread: heights and colours for the view, solids and files.
import { cutsOf, finestOf, rowsOf, type Cuts } from "../engine/cuts.ts";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import { build, settled, type Built, type Share } from "../engine/build.ts";
import { changesIn } from "../engine/amounts.ts";
import { testCard } from "../engine/card.ts";
import type { Rgb } from "../kit/print/colour.ts";
import { standing, type Band, type Design } from "../engine/design.ts";
import { changesOf, platesAs, together, writeDepthPng, type Format } from "../engine/files.ts";
import type { Note } from "../engine/note.ts";
import {
  adjusted,
  changesAlong,
  changingColours,
  coloursByLayer,
  cutFor,
  paintOf,
  type Paint,
  type Tone,
} from "../engine/paint.ts";
import { platesOf } from "../engine/plates.ts";
import type { Layout } from "../kit/print/plates.ts";
import { brightness, grid, type Grid, type Pixels } from "../engine/raster.ts";
import { gainOf, shapeOf } from "../engine/relief.ts";
import { sample } from "../engine/sample.ts";
import { heightsOf } from "../engine/sculpt.ts";
import type { ZipEntry } from "../kit/print/zip.ts";
import { wasmOf } from "../kit/print/kernel.ts";
import { serve } from "../kit/work/serve.ts";
import { artOf, type Written } from "../engine/marks.ts";
import { pixelsOf } from "../kit/ui/pictures.ts";

export interface Source {
  picture: Pixels;
  depth: Grid | undefined;
  labels: Uint8Array;
  edit: Float32Array;
  design: Design;
}

export interface Preview {
  /** 0 to 1, without what was done by hand. */
  shape: Grid;
  /** In mm. */
  heights: Grid;
  /** With its brightness, contrast and saturation set. */
  picture: Pixels;
  seen: Pixels;
  bands: Band[];
  tones: Tone[];
  /** How many points each tone has. */
  counts: number[];
  error: number;
  /** Of a changing filament: its colour in each layer. */
  along: Rgb[];
  /** Where it will be cut into tiles. */
  cuts: Cuts;
  /** How far apart the points of the printed surface are, in mm. */
  step: number;
  /** The outlines of each text and picture that is put on. */
  arts: (Written | undefined)[];
}

export interface Print {
  built: Built;
  layout: Layout;
  bands: Band[];
  /** The colour of each layer, where they come from its height; else empty. */
  along: Rgb[];
  /** How often a printer with one nozzle changes the filament. */
  changes: number;
}

export type Request =
  | { do: "sample" }
  | { do: "preview"; from: Source }
  | { do: "print"; from: Source; share: Share }
  | { do: "cut"; from: Source; colour: string }
  | { do: "card"; design: Design }
  | { do: "save"; format: Format; name: string; print: Print; design: Design }
  | { do: "depth"; heights: Grid; name: string };

export interface Answers {
  sample: { picture: Pixels; depth: Grid };
  preview: Preview;
  print: Print;
  cut: number;
  card: Print;
  save: ZipEntry;
  depth: ZipEntry;
}

const wasm = wasmOf(wasmUrl);

interface Ready {
  design: Design;
  notes: Note[];
  picture: Pixels;
  light: Grid;
  shape: Grid;
  relief: Grid;
  paint: Paint;
  heights: Grid;
  cuts: Cuts;
  /** Of a print that stands on a spool that changes its colour. */
  rows: number[] | undefined;
}

/** The last picture with its adjustments: most changes are to something else. */
let kept: { from: Pixels; key: string; picture: Pixels; light: Grid; gain: number } | undefined;

function prepared(from: Source): Ready {
  const { design, notes } = settled(from.design);
  const key = `${design.light} ${design.contrast} ${design.saturation}`;
  const same =
    kept?.key === key &&
    kept.from.width === from.picture.width &&
    kept.from.data.length === from.picture.data.length &&
    kept.from.data.every((v, i) => v === from.picture.data[i]);
  if (!kept || !same) {
    const picture = adjusted(from.picture, design);
    const gain = gainOf(brightness(from.picture));
    kept = { from: from.picture, key, picture, light: brightness(picture), gain };
  }
  const { picture, light, gain } = kept;
  const shape = shapeOf({ light, gain, depth: from.depth, labels: from.labels }, design);
  const relief = heightsOf(shape, from.edit);
  const source = { design, labels: from.labels, light };
  const cuts = cutsOf(source);
  const rows = standing(design) && changesAlong(design) ? rowsOf(source, cuts) : undefined;
  const { paint, heights } = paintOf(picture, light, relief, design, from.labels, rows);
  return { design, notes, picture, light, shape, relief, paint, heights, cuts, rows };
}

/** The pictures that are put on, by their addresses; most changes leave them as they are. */
const pictured = new Map<string, Pixels | undefined>();
async function picturesOf({ marks }: Design): Promise<ReadonlyMap<string, Pixels>> {
  const wanted = new Set(
    marks.flatMap((m) => (m.kind === "picture" && m.picture ? [m.picture] : [])),
  );
  for (const address of pictured.keys()) if (!wanted.has(address)) pictured.delete(address);
  for (const address of wanted)
    if (!pictured.has(address)) {
      // One of a damaged file is left out, and noted where it would be printed.
      const pixels = await pixelsOf(address).catch(() => undefined);
      pictured.set(address, pixels);
    }
  return new Map([...pictured].flatMap(([address, p]) => (p ? [[address, p] as const] : [])));
}

async function preview(from: Source): Promise<Preview> {
  const pictures = await picturesOf(from.design);
  const { shape, heights, paint, design, picture, light, cuts, rows } = prepared(from);
  const step = finestOf({ design, labels: from.labels, light }, cuts);
  const counts = paint.tones.map(() => 0);
  if (paint.tones.length > 0) for (const t of paint.map) counts[t]++;
  const along = changesAlong(design)
    ? changingColours(design, heights, (design.width / picture.width) ** 2, rows)
    : [];
  const { seen, bands, tones, error } = paint;
  const steady = design.filaments.filter((f) => f.cycle.length < 2).map((f) => f.colour);
  const arts = design.marks.map((m) => artOf(m, pictures.get(m.picture), steady));
  return { shape, heights, picture, seen, bands, tones, counts, error, along, cuts, step, arts };
}

async function print(from: Source, share: Share): Promise<Print> {
  const { design, notes, paint, heights, light, rows } = prepared(from);
  const pictures = await picturesOf(design);
  const work = { design, heights, paint, light, labels: from.labels, pictures };
  const built = await build(await wasm, work, share);
  built.notes.unshift(...notes);
  const layout = platesOf(built.pieces, design);
  const { bands } = paint;
  const area = (design.width / heights.width) ** 2;
  const along = coloursByLayer(design, heights, area, bands, rows);
  return { built, layout, bands, along, changes: changesIn(built, layout, design) };
}

async function run(r: Request): Promise<Answers[keyof Answers]> {
  switch (r.do) {
    case "sample":
      return sample();
    case "preview":
      return preview(r.from);
    case "print":
      return print(r.from, r.share);
    case "cut": {
      const { design, heights, picture, rows } = prepared(r.from);
      return cutFor(design, heights, (design.width / picture.width) ** 2, r.colour, rows);
    }
    case "card": {
      const built = await testCard(await wasm, r.design);
      const s: Design = { ...r.design, copies: 1, style: "areas" };
      const layout = platesOf(built.pieces, s);
      return { built, layout, bands: [], along: [], changes: changesIn(built, layout, s) };
    }
    case "save": {
      const { built, layout, bands } = r.print;
      const stops = changesOf(r.design, built, bands);
      return together(await platesAs(r.format, r.name, built, layout, stops), r.name);
    }
    case "depth": {
      const { width, height, at } = r.heights;
      let low = Infinity;
      for (const v of at) low = Math.min(low, v);
      const bytes = await writeDepthPng(
        grid(
          width,
          height,
          at.map((v) => v - low),
        ),
      );
      return { name: `${r.name} depth.png`, bytes };
    }
  }
}

serve<Request, Answers>(run);

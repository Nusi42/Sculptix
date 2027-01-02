// What people have saved stays readable. After a new setting, write the samples of the version
// that is being worked on: node tests/saved.test.ts --write
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { build, settled } from "../engine/build.ts";
import {
  CHOICES,
  DEFAULTS,
  LAST_LAYER,
  LIMITS,
  MAP_SHOW,
  MOST_CHANGES,
  MOST_FILAMENTS,
  MOST_LAYERS,
  NAME_LIMITS,
  PART_LIMITS,
  readDesign,
  ROUTE_POINTS,
  type Design,
} from "../engine/design.ts";
import {
  MARK_CHOICES,
  MARK_LETTERS,
  MARK_LIMITS,
  MARK_PICTURE,
  MOST_MARKS,
  NEW_MARK,
} from "../engine/marks.ts";
import { PROJECTIONS } from "../engine/projection.ts";
import { FINISHES, SPOOL_LIMITS } from "../kit/print/colour.ts";
import { plain } from "../engine/filaments.ts";
import { adjusted, paintOf } from "../engine/paint.ts";
import { MOST_SIDE, projectFile, type Project } from "../engine/project.ts";
import { brightness } from "../engine/raster.ts";
import { gainOf, plainLayer, shapeOf } from "../engine/relief.ts";
import { heightsOf } from "../engine/sculpt.ts";
import { ball, wasm } from "../engine/testing.ts";
import {
  promiseFaults,
  savedFaults,
  writePromise,
  writeSamples,
  type Promised,
  type Samples,
} from "../kit/testing/saved.ts";
import { unzip, zip } from "../kit/print/zip.ts";
import { decodePng } from "../kit/readme/png.ts";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const file = projectFile(version.replace("-dev", ""));
/** These have every number at an end of what it may be, which nobody could print. */
const ENDS = "Ends";
const sum = (all: Iterable<number>) => {
  let n = 0;
  for (const v of all) n += v;
  return n;
};

const samples: Samples<Project> = {
  folder: "tests/saved",
  ending: ".sculptix",
  open: async (bytes) => {
    const { lost, ...project } = await file.read(bytes);
    if (lost.length > 0) throw new Error(`left out: ${lost.join(", ")}`);
    return project;
  },
  settings: ({ name, design }) => ({ name, design }),
  measure: async (p) => {
    const { data } = decodePng(Buffer.from(p.picture));
    const picture = { width: p.width, height: p.height, data: new Uint8ClampedArray(data) };
    const kept = {
      picture: sum(data),
      depth: sum(p.depth?.at ?? []),
      layers: sum(p.labels),
      byHand: sum(p.edit),
    };
    if (p.name === ENDS) return kept;
    const { design } = settled(p.design);
    const seen = adjusted(picture, design);
    const light = brightness(seen);
    const from = { light, gain: gainOf(brightness(picture)), depth: p.depth, labels: p.labels };
    const relief = heightsOf(shapeOf(from, design), p.edit);
    const { paint, heights } = paintOf(seen, light, relief, design, p.labels);
    const pictures = new Map(
      design.marks.flatMap((m) => {
        if (m.picture === "") return [];
        const { width, height, data } = decodePng(Buffer.from(m.picture.split(",")[1], "base64"));
        return [[m.picture, { width, height, data: new Uint8ClampedArray(data) }] as const];
      }),
    );
    const work = { design, heights, paint, light, labels: p.labels, pictures };
    const { size, pieces } = await build(wasm, work);
    const volume = sum(pieces.flatMap((o) => o.parts.map((part) => part.volume * o.count)));
    const [width, depth, height] = size;
    return { ...kept, volume, width, deep: depth, height };
  },
  usual: {
    name: "Sculptix",
    design: {
      ...DEFAULTS,
      map: {
        ...{ projection: "web", x: 0.5, y: 0.5, wide: 1e-4, tall: 0.75, rise: 0.05, sunk: 0.05 },
        ...{ show: MAP_SHOW, route: [], about: null, mirrored: false, turned: 0 },
      },
      layers: [plainLayer("Background")],
      filaments: [plain("", "#000000")],
      bands: [{ filament: 0, from: 0 }],
      marks: [NEW_MARK],
    },
  },
  without: {},
};

const PROMISED = "tests/promised.json";
const ofMarks = <V>(all: Readonly<Record<string, V>>) =>
  Object.fromEntries(Object.entries(all).map(([key, v]) => [`mark.${key}`, v]));
/** What a file may hold, lists by how long they may be. */
const promised: Promised = {
  choices: {
    ...CHOICES,
    "map.projection": PROJECTIONS,
    "filament.finish": FINISHES,
    "map.show": Object.keys(MAP_SHOW),
    ...ofMarks(MARK_CHOICES),
  },
  limits: {
    ...LIMITS,
    ...PART_LIMITS,
    "band.from": [0, LAST_LAYER],
    ...ofMarks(MARK_LIMITS),
    "mark.picture.length": [0, MARK_PICTURE],
    "mark.text.length": [0, MARK_LETTERS],
    "marks.length": [0, MOST_MARKS],
    "bands.length": [0, MOST_CHANGES],
    "filament.cycle.length": [0, SPOOL_LIMITS.colours],
    "filament.metres": SPOOL_LIMITS.metres,
    "filament.name.length": [0, SPOOL_LIMITS.name],
    "filaments.length": [1, MOST_FILAMENTS],
    "layers.length": [1, MOST_LAYERS],
    "map.route.length": [0, ROUTE_POINTS],
    "layer.name.length": [0, NAME_LIMITS.layer],
    "name.length": [0, NAME_LIMITS.work],
    "picture.side": [1, MOST_SIDE],
    "printer.length": [0, NAME_LIMITS.printer],
  },
};

/** A PNG as every browser reads it. */
function png({ width, height, data }: { width: number; height: number; data: Uint8ClampedArray }) {
  const chunk = (name: string, inside: Uint8Array) => {
    const [head, body] = [Buffer.alloc(4), Buffer.concat([Buffer.from(name), inside])];
    head.writeUInt32BE(inside.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, check]);
  };
  const about = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
  about.writeUInt32BE(width, 0);
  about.writeUInt32BE(height, 4);
  const rows = Array.from({ length: height }, (_, y) =>
    Buffer.from([0, ...data.subarray(y * width * 4, (y + 1) * width * 4)]),
  );
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", about),
      chunk("IDAT", deflateSync(Buffer.concat(rows))),
      chunk("IEND", new Uint8Array()),
    ]),
  );
}

if (process.argv.includes("--write")) {
  writePromise(PROMISED, promised);
  const { picture, depth, labels } = ball(40, 30);
  const edit = Float32Array.from(labels, (l, i) => (l === 1 ? 0.05 : 0) - (i % 7 === 0 ? 0.01 : 0));
  const project = (name: string, design: Partial<Design>, more: Partial<Project> = {}) => ({
    ...{ name, picture: png(picture), width: 40, height: 30, depth, labels, edit },
    design: readDesign({ ...DEFAULTS, ...design }),
    ...more,
  });
  const layers = [
    { ...plainLayer("Wall"), lift: 0.1, strength: 0.8, detail: 1.2, round: 0.1, filament: 1 },
    { ...plainLayer("Ball"), piece: true, filament: 2 },
  ];
  const filaments = [
    plain("Bone", "#e8e0d0", 4.5),
    plain("Blue", "#2050a0", 0.9),
    { ...plain("Red", "#c02818", 1.3), finish: "silk" as const },
    { ...plain("Rainbow", "#e03a3e"), cycle: ["#e03a3e", "#fdd017", "#1f7fd1"], metres: 2.5 },
  ];
  /** Every number at one of its ends, and of every choice the one with this number. */
  const end = (i: number): Partial<Design> => ({
    ...Object.fromEntries(Object.entries(LIMITS).map(([key, both]) => [key, both[i % 2]])),
    ...Object.fromEntries(Object.entries(CHOICES).map(([key, all]) => [key, all[i % all.length]])),
    ...Object.fromEntries(
      Object.entries(DEFAULTS).flatMap(([key, v]) =>
        typeof v === "boolean" ? [[key, i % 2 === 1 ? !v : v]] : [],
      ),
    ),
    printer: i % 2 === 1 ? "Prusa XL" : "",
    layers: layers.map((l) => ({ ...l, shown: i % 2 === 0 })),
    filaments,
    bands: [
      { filament: 1, from: 0 },
      { filament: 2, from: 12 },
    ],
    map: {
      ...{ projection: "globe", x: 0.52, y: 0.34, wide: 0.02, tall: 0.6, rise: 0.4, sunk: 0.2 },
      show: {
        ...MAP_SHOW,
        green: false,
        water: false,
        roads: false,
        buildings: false,
        sea: true,
        roofs: i % 2 === 1,
      },
      route: [[0.51, 0.33, 0.52, 0.34, 0.53, 0.34]],
      about:
        i % 2 === 1
          ? { name: "Pass", metres: 12000, climb: 800, when: 1.7e12, titled: true }
          : null,
      ...{ mirrored: i % 2 === 1, turned: i % 4 },
    },
  });
  const usual = { width: 80, fineness: 1, layers, filaments };
  const address = `data:image/png;base64,${Buffer.from(png(picture)).toString("base64")}`;
  const marks = [
    { ...NEW_MARK, text: "For you\n2027", size: 9, font: "slab" as const, filament: 1, y: 0.7 },
    {
      ...{ ...NEW_MARK, kind: "picture" as const, picture: address, convert: "colours" as const },
      ...{ size: 20, x: 0.3, y: 0.3, colours: 3, turn: 20 },
    },
    {
      ...{ ...NEW_MARK, side: "front" as const, look: "raised" as const, text: "Sculptix" },
      ...{ depth: 0.9, x: 0.6, y: 0.1, size: 6 },
    },
    {
      ...{ ...NEW_MARK, side: "front" as const, kind: "picture" as const, picture: address },
      ...{ invert: true, x: 0.8, y: 0.8, size: 12 },
    },
  ];
  const houses = [
    { rings: [[2, 2, 8, 2, 8, 7, 2, 7]], roof: "flat" as const, rise: 0, turn: 0 },
    { rings: [[30, 2, 37, 2, 37, 7, 30, 7]], roof: "gabled" as const, rise: 0.4, turn: 90 },
  ];
  await writeSamples(
    samples,
    await Promise.all(
      [
        // As many as the longest choice has.
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
          project(ENDS, end(i), i === 1 ? { depth: undefined } : {}),
        ),
        project("Areas", { ...usual, style: "areas", frame: "round", hang: "keyhole" }),
        project("Bands", { ...usual, style: "bands", shape: "circle", follow: "relief" }),
        project("Light", { ...usual, style: "lithophane", base: 0.8, depth: 2.4, bend: 60 }),
        project("World", { ...usual, width: 160, ball: true, source: "brightness" }),
        project("Texts", { ...usual, marks }),
        project("Tiles", { ...usual, width: 120, split: "own", joint: "click", copies: 2 }),
        project("Puzzle", { ...usual, split: "own", joint: "puzzle", tray: true, houses }),
        project("Dots", { ...usual, style: "areas", dots: 3 }),
      ].map((p) => file.write(p)),
    ),
  );
}

test("every file that a version wrote opens as it did, and the newest have every setting", async () => {
  assert.deepEqual(await savedFaults(samples), []);
});

test("a file may hold all that it could before", () => {
  assert.deepEqual(promiseFaults(PROMISED, promised), []);
});

test("what is of another program, newer or partly unknown is told", async () => {
  const { picture, depth, labels } = ball(4, 3);
  const small = { name: "x", design: DEFAULTS, picture: png(picture), width: 4, height: 3, depth };
  const files = await unzip(await file.write({ ...small, labels, edit: new Float32Array(12) }));
  const about = JSON.parse(new TextDecoder().decode(files.get("project.json"))) as object;
  const changed = async (part: object) =>
    file.read(
      await zip([
        ...[...files]
          .filter(([name]) => name !== "project.json")
          .map(([name, bytes]) => ({ name, bytes })),
        {
          name: "project.json",
          bytes: new TextEncoder().encode(JSON.stringify({ ...about, ...part })),
        },
      ]),
    );
  assert.deepEqual((await changed({})).lost, []);
  await assert.rejects(changed({ program: "Other" }), /holds no design of this program/);
  await assert.rejects(changed({ format: 99 }), /needs a newer version/);
  const { lost, design } = await changed({ design: { ...DEFAULTS, glitter: 1, shape: "star" } });
  assert.deepEqual(lost, ["shape", "glitter"]);
  assert.equal(design.shape, DEFAULTS.shape);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, readDesign, tidyBands, type Design } from "./design.ts";
import { changesOf, filamentsOn, platesAs, writeDepthPng } from "./files.ts";
import { SETS } from "./filaments.ts";
import { platesOf } from "./plates.ts";
import { projectFile } from "./project.ts";
import { grid } from "./raster.ts";
import { sample } from "./sample.ts";
import { readStl } from "../kit/print/stl.ts";
import { settled } from "./build.ts";
import { takenBy } from "./amounts.ts";
import { plainLayer } from "./relief.ts";
import { ball, design, made } from "./testing.ts";
import { closedVolume } from "../kit/testing/solids.ts";
import { unzip, zip } from "../kit/print/zip.ts";

const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);
const files = async (part: Partial<Design>, format: "3mf" | "stl" | "obj") => {
  const { s, built, paint } = await made(part);
  const layout = platesOf(built.pieces, s);
  return {
    s,
    built,
    layout,
    out: await platesAs(format, "Ball", built, layout, changesOf(s, built, paint.bands)),
  };
};

test("an archive gives back what was put in", async () => {
  const bytes = new TextEncoder().encode("Relief ".repeat(500));
  const back = await unzip(await zip([{ name: "a/b.txt", bytes }]));
  assert.deepEqual(back.get("a/b.txt"), bytes);
  await assert.rejects(unzip(new Uint8Array(200)));
});

test("a 3MF has every body with its filament", async () => {
  const { out, built } = await files(
    { style: "areas", filaments: [...SETS["Red, yellow, blue, white"]] },
    "3mf",
  );
  assert.equal(out.length, 1);
  const parts = await unzip(out[0].bytes);
  const model = [...parts]
    .filter(([n]) => n.endsWith(".model"))
    .map(([, b]) => text(b))
    .join("");
  assert.equal(model.match(/<mesh>/g)?.length, built.pieces[0].parts.length);
  assert.match(model, /unit="millimeter"/);
  assert.ok(parts.has("Metadata/model_settings.config"));
});

test("each plate is a file, and an STL has one for each filament", async () => {
  const { out, layout } = await files({ bedWidth: 62, bedDepth: 62 }, "3mf");
  assert.equal(out.length, layout.plates);
  const stl = await files({ style: "bands", filaments: [...SETS["Black, grey, white"]] }, "stl");
  assert.equal(stl.out.length, stl.built.slots.length);
  for (const f of stl.out) assert.ok(closedVolume(readStl(f.bytes)) > 0 || f.bytes.length > 84);
  const obj = await files({}, "obj");
  assert.match(text(obj.out[0].bytes), /^# Sculptix.*\no Relief\nv /);
});

test("the filaments of a file are those of its bodies", async () => {
  const filaments = [...SETS["Black, grey, white"]];
  const several = await files({ style: "bands", filaments }, "3mf");
  assert.equal(filamentsOn(several.built, several.layout), several.built.slots.length);
  assert.ok(several.built.slots.length > 1);
  // What somebody puts in at a stop is in no body.
  const byHand = await files({ style: "bands", change: "hand", filaments }, "3mf");
  assert.equal(filamentsOn(byHand.built, byHand.layout), 1);
  const one = await files({ style: "one" }, "3mf");
  assert.equal(filamentsOn(one.built, one.layout), 1);
});

test("changes by hand are where the bands begin", async () => {
  const { s, built, paint } = await made({
    style: "bands",
    change: "hand",
    filaments: [...SETS["Black, grey, white"]],
  });
  const { changes, slots } = changesOf(s, built, paint.bands);
  assert.equal(changes.length, paint.bands.length - 1);
  changes.forEach((c, i) => {
    assert.ok(Math.abs(c.next - (s.first + paint.bands[i + 1].from * s.layer)) < 1e-9);
    assert.equal(slots[c.filament - 1].filament, paint.bands[i + 1].filament);
  });
});

test("changes by hand work only for what lies flat, and count for the whole print", async () => {
  const byHand = {
    ...{ style: "bands", change: "hand", autoBands: false },
    filaments: [...SETS["Black, grey, white"]],
    bands: [
      { filament: 0, from: 0 },
      { filament: 2, from: 8 },
    ],
  } satisfies Partial<Design>;
  for (const part of [{ upright: true }, { bend: 90 }]) {
    const { s, built, paint } = await made({ ...byHand, ...part });
    assert.equal(changesOf(s, built, paint.bands).changes.length, 0);
    assert.equal(built.slots.length, 2);
    assert.match(
      settled(s)
        .notes.map((n) => n.text)
        .join(),
      /upright/,
    );
  }
  // A piece of its own would lie lower than the changes count.
  const layers = [plainLayer("Background"), { ...plainLayer("Ball"), piece: true }];
  const { s, built, paint } = await made({ ...byHand, layers });
  assert.deepEqual(
    built.pieces.map((p) => p.name),
    ["Relief"],
  );
  assert.match(
    settled(s)
      .notes.map((n) => n.text)
      .join(),
    /no pieces of their own/,
  );
  const stops = changesOf(s, built, paint.bands);
  const { all, slots } = takenBy(built, s, 2, 1, stops);
  assert.equal(slots.length, 2);
  assert.ok(slots.every((x) => x.weight > 0.1));
  assert.ok(Math.abs(slots[0].weight + slots[1].weight - all.weight) < 1e-6);
});

test("a depth map is a grey PNG with 16 bits", async () => {
  const png = await writeDepthPng(grid(3, 2, Float32Array.of(0, 1, 2, 3, 4, 5)));
  assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47]);
  assert.deepEqual([...png.subarray(16, 26)], [0, 0, 0, 3, 0, 0, 0, 2, 16, 0]);
});

test("a project comes back as it was", async () => {
  const { depth, labels } = ball();
  const edit = new Float32Array(labels.length);
  edit[77] = -0.25;
  const p = {
    name: "Ball",
    design: design({ depth: 9, style: "bands", bands: [{ filament: 1, from: 4 }] }),
    picture: Uint8Array.of(1, 2, 3),
    width: 80,
    height: 60,
    depth,
    labels,
    edit,
  };
  const projects = projectFile("1.0.0");
  const back = await projects.read(await projects.write(p));
  assert.deepEqual(back.design, p.design);
  assert.deepEqual(back.labels, labels);
  assert.deepEqual(back.picture, p.picture);
  assert.ok(Math.abs(back.edit[77] + 0.25) < 1e-4);
  assert.ok(back.depth && Math.abs(back.depth.at[30 * 80 + 40] - depth.at[30 * 80 + 40]) < 1e-4);
  await assert.rejects(projects.read(await zip([{ name: "x", bytes: Uint8Array.of(1) }])));
});

test("a design from elsewhere is made possible", () => {
  assert.deepEqual(readDesign(undefined), DEFAULTS);
  const odd = readDesign({
    width: 1e9,
    depth: "7",
    style: "glitter",
    filaments: [
      { name: "x", colour: "red" },
      { colour: "#aabbcc", distance: -4 },
    ],
    bodyFilament: 12,
    layers: [{ lift: 99, piece: true }],
    bands: [{ filament: 5, from: 3.4 }, null],
  });
  assert.equal(odd.width, 3000);
  assert.equal(odd.depth, DEFAULTS.depth);
  assert.equal(odd.style, "one");
  assert.equal(odd.filaments.length, 1);
  assert.equal(odd.filaments[0].distance, 0.1);
  assert.equal(odd.bodyFilament, 0);
  assert.equal(odd.layers[0].piece, false);
  assert.deepEqual(odd.bands, [{ filament: 0, from: 3 }]);
});

test("filament changes that change nothing go, and the first is where the print begins", () => {
  const band = (filament: number, from: number) => ({ filament, from });
  assert.deepEqual(tidyBands([band(0, 10), band(0, 14), band(1, 20), band(0, 30)]), [
    band(0, 0),
    band(1, 20),
    band(0, 30),
  ]);
  assert.deepEqual(tidyBands([]), []);
});

test("the sample has a picture and its depth", () => {
  const { picture, depth } = sample(60, 45);
  assert.equal(picture.data.length, 60 * 45 * 4);
  assert.ok(depth.at.every((v) => v >= 0 && v <= 1));
  assert.ok(depth.at[24 * 60 + 25] > depth.at[30]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { colourAlong, oklab, rgbOf, squared } from "../kit/print/colour.ts";
import { over } from "./colour.ts";
import { metresOf } from "./amounts.ts";
import { plain, SETS } from "./filaments.ts";
import { changingColours, cutFor, layersIn, mixtures, paintOf, stacks, topOf } from "./paint.ts";
import { grid } from "./raster.ts";
import { design, made } from "./testing.ts";

const CMYW = [...SETS["Cyan, magenta, yellow, white"]];

test("layers and heights agree", () => {
  const s = design({ first: 0.2, layer: 0.12 });
  for (const n of [1, 2, 7, 50]) assert.equal(layersIn(topOf(n - 1, s), s), n);
});

test("a thick filament hides, a thin one lets through", () => {
  const [white, black] = [rgbOf("#ffffff"), rgbOf("#000000")];
  const seen = (thick: number) => over(white, black, thick, 2)[0];
  assert.ok(seen(0) < 3 && seen(0.2) > seen(0.05) && seen(8) > 230, String(seen(8)));
  // Yellow takes the blue out of cyan.
  const [r, g, b] = over(rgbOf("#f4ee2a"), rgbOf("#0086d6"), 0.12, 5.5);
  assert.ok(g > r && g > b * 1.5, `${r} ${g} ${b}`);
});

test("a changing spool goes round its colours", () => {
  const f = { ...plain("x", "#ff0000"), cycle: ["#ff0000", "#00ff00", "#0000ff"], metres: 2 };
  const at = (m: number) => colourAlong(f, m).map(Math.round);
  assert.deepEqual(at(0), [255, 0, 0]);
  assert.deepEqual(at(2), [0, 255, 0]);
  assert.deepEqual(at(12), [255, 0, 0]);
});

test("cutting off a piece brings the colour asked for to the top", () => {
  const f = { ...plain("x", "#ff0000"), cycle: ["#ff0000", "#00ff00", "#0000ff"], metres: 3 };
  const s = design({ filaments: [f], bodyFilament: 0, layer: 0.2 });
  const g = grid(50, 50, new Float32Array(2500).fill(6));
  // 100 by 100 mm and 6 mm high is about 25 m; a band of 3 m takes some layers.
  const area = 4;
  assert.ok(metresOf(10_000 * 6) > 20);
  const small = design({ ...s, filaments: [{ ...f, metres: 12 }] });
  const cutOff = cutFor(small, g, area, "#0000ff");
  const colours = changingColours({ ...small, cutOff }, g, area);
  const upper = colours.slice(colours.length / 2);
  const blue = upper.reduce((sum, c) => sum + c[2], 0) / upper.length;
  assert.ok(blue > 130, String(blue));
});

test("a changing spool goes upwards in a print that stands", () => {
  const f = { ...plain("x", "#ff0000"), cycle: ["#ff0000", "#0000ff"], metres: 0.5 };
  const s = design({ filaments: [f], width: 20, first: 0.2, layer: 0.2, cutOff: 0 });
  // Thick below and thin above: the lower half takes most of the filament.
  const g = grid(
    20,
    40,
    Float32Array.from({ length: 800 }, (_, i) => (i < 400 ? 1 : 9)),
  );
  const up = changingColours({ ...s, upright: true }, g, 1);
  assert.equal(up.length, 200);
  const turns = (from: number, to: number) =>
    up.slice(from, to).reduce((sum, c, i, all) => sum + Math.abs(c[0] - (all[i - 1] ?? c)[0]), 0);
  assert.ok(turns(0, 100) > 3 * turns(100, 200));
  assert.deepEqual(changingColours({ ...s, bend: 90 }, g, 1), up);
  // Cut in two, both rows begin on the bed, and a layer goes through both.
  const cut = changingColours({ ...s, upright: true }, g, 1, [0, 20, 40]);
  assert.equal(cut.length, 100);
  const even = grid(20, 20, new Float32Array(400).fill(10));
  const same = changingColours({ ...s, upright: true }, even, 1);
  for (const [i, c] of cut.entries())
    assert.ok(Math.abs(c[0] - same[i][0]) <= 1, `layer ${i}: ${c[0]} and ${same[i][0]}`);
  // The picture shows both rows alike, and a frame below moves all of it up.
  const p = { width: 20, height: 40, data: new Uint8ClampedArray(3200).fill(255) };
  const flat = grid(20, 40, new Float32Array(800).fill(0.5));
  const red = (rows?: number[]) => {
    const { seen } = paintOf(
      p,
      flat,
      flat,
      { ...s, upright: true },
      new Uint8Array(800),
      rows,
    ).paint;
    return Array.from({ length: 40 }, (_, y) => seen.data[(39 - y) * 80]);
  };
  const both = red([0, 20, 40]);
  assert.deepEqual(both.slice(0, 20), both.slice(20));
  assert.notDeepEqual(red().slice(0, 20), red().slice(20));
  const framed = changingColours({ ...s, upright: true }, flat, 1, [-5, 45]);
  assert.equal(framed.length, 250);
});

test("four filaments make many colours, melted or in thin layers", () => {
  const s = design({ filaments: CMYW, stack: 5, bodyFilament: 0 });
  const all = stacks(s);
  assert.equal(all.length, 1024);
  assert.ok(all.every((t) => t.stack?.length === 5));
  const green = oklab(rgbOf("#5c9a50"));
  const best = (tones: { colour: string }[]) =>
    Math.min(...tones.map((t) => squared(oklab(rgbOf(t.colour)), green)));
  assert.ok(best(all) < best(CMYW) / 2);
  const melted = mixtures(s);
  assert.ok(best(melted) < best(CMYW) / 2);
  for (const t of melted)
    if (t.shares) assert.ok(Math.abs(t.shares.reduce((a, b) => a + b, 0) - 1) < 1e-6);
});

test("a painting starts at the bottom, stays in its colours and changes upwards", async () => {
  for (const follow of ["picture", "relief"] as const) {
    const { paint, s } = await made({
      style: "bands",
      follow,
      colours: 4,
      filaments: [
        plain("k", "#111111", 0.6),
        plain("b", "#3355aa", 1.5),
        plain("r", "#c03020", 1.5),
      ],
    });
    assert.equal(paint.bands[0].from, 0);
    assert.ok(paint.bands.length <= s.colours);
    for (let i = 1; i < paint.bands.length; i++) {
      assert.ok(paint.bands[i].from > paint.bands[i - 1].from);
      assert.notEqual(paint.bands[i].filament, paint.bands[i - 1].filament);
    }
  }
});

test("a painting may have more layers than a byte counts", async () => {
  const { paint, heights } = await made({
    ...{ style: "bands", autoBands: false, follow: "relief", layer: 0.04, depth: 16 },
    filaments: [plain("b", "#2040c0", 0.3), plain("r", "#c03020", 0.3)],
    bands: [
      { filament: 0, from: 0 },
      { filament: 1, from: 330 },
    ],
  });
  let top = 0;
  for (let i = 0; i < heights.at.length; i++) if (heights.at[i] > heights.at[top]) top = i;
  const [r, , b] = paint.seen.data.subarray(top * 4);
  assert.ok(heights.at[top] > 15 && r > b, `${heights.at[top]} mm, ${r} ${b}`);
  const free = await made({
    ...{ style: "bands", autoBands: false, layer: 0.04, depth: 16 },
    filaments: [plain("k", "#101010", 0.3), plain("r", "#c03020", 0.3)],
    bands: [
      { filament: 0, from: 0 },
      { filament: 1, from: 330 },
    ],
  });
  assert.ok(Math.max(...free.heights.at) > 13);
});

test("a layer keeps the filament it was given", async () => {
  const { paint } = await made({
    style: "areas",
    filaments: [plain("w", "#ffffff"), plain("g", "#00aa00"), plain("r", "#cc3322")],
    layers: design().layers.map((l, i) => ({ ...l, filament: i === 1 ? 1 : -1 })),
  });
  assert.equal(paint.tones[paint.map[30 * 80 + 40]].filament, 1);
});

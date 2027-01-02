// A picture as dots: tones between the filaments, in dots that can be printed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { linear, type Rgb } from "../kit/print/colour.ts";
import { build } from "./build.ts";
import { DEFAULTS } from "./design.ts";
import { dotted } from "./dots.ts";
import { dotsOf, paintOf } from "./paint.ts";
import { brightness, grid, type Pixels } from "./raster.ts";
import { wasm } from "./testing.ts";
import { closedVolume } from "../kit/testing/solids.ts";

const plain = (w: number, h: number, colour: (x: number, y: number) => Rgb): Pixels => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...colour(i % w, Math.floor(i / w)), 255], i * 4);
  return { width: w, height: h, data };
};
const BLACK_WHITE: Rgb[] = [
  [0, 0, 0],
  [255, 255, 255],
];

test("the dots together are as light as the picture", () => {
  for (const grey of [90, 150, 188, 220]) {
    const map = dotted(
      plain(240, 240, () => [grey, grey, grey]),
      BLACK_WHITE,
      20,
      3,
    );
    const white = map.reduce((n, k) => n + k, 0) / map.length;
    assert.ok(Math.abs(white - linear(grey)) < 0.05, `${grey}: ${white} for ${linear(grey)}`);
  }
  const white = dotted(
    plain(60, 60, () => [255, 255, 255]),
    BLACK_WHITE,
    20,
    3,
  );
  assert.ok(white.every((k) => k === 1));
});

test("no dot is smaller than can be printed", () => {
  // Almost white: a dot would be about 2 points wide.
  const map = dotted(
    plain(200, 200, () => [253, 253, 253]),
    BLACK_WHITE,
    12,
    4,
  );
  assert.ok(map.every((k) => k === 1));
});

test("dots are coloured areas that can be built", async () => {
  const p = plain(200, 150, (x) => [x * 1.2, x * 1.2, x * 1.2]);
  const filaments = BLACK_WHITE.map((_, i) => ({
    ...DEFAULTS.filaments[0],
    name: i ? "White" : "Black",
    colour: i ? "#ffffff" : "#000000",
  }));
  const design = { ...DEFAULTS, style: "areas" as const, filaments, width: 50, dots: 2.5 };
  const labels = new Uint8Array(200 * 150);
  const light = brightness(p);
  const { paint } = paintOf(p, light, grid(200, 150), design, labels);
  assert.equal(paint.tones.length, 2);
  const heights = grid(200, 150, new Float32Array(200 * 150).fill(3));
  const { pieces } = await build(wasm, { design, heights, paint, light, labels });
  const all = pieces[0].parts.reduce((sum, part) => sum + closedVolume(part), 0);
  assert.ok(Math.abs(all - 50 * 37.5 * 3) < 5, String(all));
  assert.equal(dotsOf(design, 200), 2.5);
  assert.ok(dotsOf({ dots: 1, width: 400 }, 200) > 10, "a picture of few points has larger dots");
});

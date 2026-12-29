import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blur,
  boxBlur,
  distanceInside,
  grid,
  guided,
  lowest,
  rearranged,
  resize,
  sizeAfter,
  withoutSpecks,
} from "./raster.ts";

const noisy = (w: number, h: number) =>
  grid(
    w,
    h,
    Float32Array.from({ length: w * h }, (_, i) => Math.abs(Math.sin(i * 12.9898) * 43758.5) % 1),
  );

test("a running mean is the mean, also at the edges", () => {
  const [w, h, r] = [13, 9, 2];
  const g = noisy(w, h);
  const b = boxBlur(g, r);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let v = y - r; v <= y + r; v++)
        for (let u = x - r; u <= x + r; u++)
          sum += g.at[Math.min(h - 1, Math.max(0, v)) * w + Math.min(w - 1, Math.max(0, u))];
      assert.ok(Math.abs(b.at[y * w + x] - sum / 25) < 1e-5, `${x}, ${y}`);
    }
});

test("blurring and resizing leave an even surface even", () => {
  const g = grid(20, 10, new Float32Array(200).fill(0.7));
  for (const out of [
    blur(g, 0.5),
    blur(g, 3),
    resize(g, 7, 5),
    resize(g, 50, 31),
    guided(g, g, 3, 0.01),
  ])
    for (const v of out.at) assert.ok(Math.abs(v - 0.7) < 1e-5);
});

test("the guided filter gives a soft step the sharp edge of its guide", () => {
  const w = 40;
  const guide = grid(
    w,
    20,
    Float32Array.from({ length: w * 20 }, (_, i) => (i % w < 20 ? 0 : 1)),
  );
  const soft = blur(guide, 3);
  const out = guided(soft, guide, 4, 1e-4);
  const row = 10 * w;
  const step = (g: Float32Array) => g[row + 20] - g[row + 19];
  assert.ok(step(out.at) > 3 * step(soft.at));
  for (const v of out.at) assert.ok(v > -0.1 && v < 1.1);
});

test("distances are counted from the edge", () => {
  const marked = Uint8Array.from({ length: 11 * 11 }, (_, i) => {
    const [x, y] = [i % 11, Math.floor(i / 11)];
    return x > 1 && x < 9 && y > 1 && y < 9 ? 1 : 0;
  });
  const d = distanceInside(marked, 11, 11);
  assert.equal(d.at[0], 0);
  assert.ok(Math.abs(d.at[5 * 11 + 5] - 4) < 0.51);
});

test("the lowest around a point", () => {
  const g = grid(5, 1, Float32Array.of(5, 4, 1, 4, 5));
  assert.deepEqual([...lowest(g, 1).at], [4, 1, 1, 1, 4]);
});

test("specks take what is around them", () => {
  const labels = new Uint8Array(100);
  labels[55] = 3;
  assert.ok(withoutSpecks(labels, 10, 4).every((l) => l === 0));
});

test("pictures are cut, mirrored and turned", () => {
  const from = Uint8Array.of(1, 2, 3, 4, 5, 6);
  assert.deepEqual([...rearranged(from, 3, 2, { do: "mirror" })], [3, 2, 1, 6, 5, 4]);
  assert.deepEqual([...rearranged(from, 3, 2, { do: "turn" })], [4, 1, 5, 2, 6, 3]);
  assert.deepEqual(sizeAfter(3, 2, { do: "turn" }), { width: 2, height: 3 });
  const crop = { do: "crop", x: 1, y: 0, width: 2, height: 2 } as const;
  assert.deepEqual([...rearranged(from, 3, 2, crop)], [2, 3, 5, 6]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { boxMask, combined, lassoMask, tidied, wand } from "./select.ts";

test("a box and an ellipse select what lies in them, whichever corner comes first", () => {
  const sum = (m: Uint8Array) => m.reduce((a, b) => a + b, 0);
  const box = boxMask(20, 10, [12, 7], [3, 2]);
  assert.equal(sum(box), 10 * 6);
  assert.equal(box[2 * 20 + 3], 1);
  assert.equal(sum(boxMask(20, 10, [-50, -50], [500, 500])), 200);
  assert.equal(sum(boxMask(20, 10, [30, 0], [40, 9])), 0);
  const round = boxMask(100, 100, [10, 10], [90, 90], true);
  assert.ok(Math.abs(sum(round) / (Math.PI * 40 * 40) - 1) < 0.02);
});

test("a lasso selects what its line goes around, also around a hollow", () => {
  const u = lassoMask(10, 10, [
    [1, 1],
    [8, 1],
    [8, 8],
    [6, 8],
    [6, 3],
    [3, 3],
    [3, 8],
    [1, 8],
  ]);
  assert.equal(u[6 * 10 + 2], 1);
  assert.equal(u[6 * 10 + 7], 1);
  assert.equal(u[6 * 10 + 5], 0);
  assert.equal(u[0], 0);
});

test("only the overlap stays when asked", () => {
  const both = combined(Uint8Array.of(1, 1, 0, 0), Uint8Array.of(0, 1, 1, 0), "cross");
  assert.deepEqual([...both], [0, 1, 0, 0]);
  assert.deepEqual([...combined(undefined, Uint8Array.of(1, 1), "cross")], [0, 0]);
});

test("the wand finds the same colour elsewhere, too, when it need not hang together", () => {
  const p = { width: 30, height: 10, data: new Uint8ClampedArray(30 * 10 * 4).fill(255) };
  for (let i = 0; i < 300; i++) if (i % 30 > 9 && i % 30 < 20) p.data.set([200, 0, 0, 255], i * 4);
  const sum = (m: Uint8Array) => m.reduce((a, b) => a + b, 0);
  assert.equal(sum(wand(p, 2, 5, 0.2)), 100);
  assert.equal(sum(wand(p, 2, 5, 0.2, false)), 200);
});

test("tidying fills small holes and drops small islands", () => {
  const m = boxMask(60, 60, [10, 10], [49, 49]);
  m[30 * 60 + 30] = 0;
  m[2 * 60 + 2] = 1;
  const t = tidied(m, 60);
  assert.equal(t[30 * 60 + 30], 1);
  assert.equal(t[2 * 60 + 2], 0);
});

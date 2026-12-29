import assert from "node:assert/strict";
import { test } from "node:test";
import { dragged, shaped } from "./crop.ts";

const size = { width: 200, height: 100 };
const all = { x0: 0, y0: 0, x1: 200, y1: 100 };

test("a handle moves only its own edges", () => {
  assert.deepEqual(dragged(all, [1, 0], { x: 150, y: 5 }, size), { ...all, x1: 150 });
  assert.deepEqual(dragged(all, [-1, -1], { x: 20, y: 10 }, size), { ...all, x0: 20, y0: 10 });
});

test("the frame stays in the picture and never turns over", () => {
  assert.deepEqual(dragged(all, [1, 1], { x: 900, y: 900 }, size), all);
  const f = dragged(all, [1, 0], { x: -50, y: 0 }, size);
  assert.ok(f.x1 - f.x0 >= 16);
});

test("with a ratio every handle keeps it, also at the edge of the picture", () => {
  const from = { x0: 40, y0: 20, x1: 100, y1: 80 };
  for (const x of [-1, 0, 1] as const)
    for (const y of [-1, 0, 1] as const) {
      if (x === 0 && y === 0) continue;
      for (const to of [
        { x: 60, y: 50 },
        { x: 500, y: 500 },
        { x: -500, y: -500 },
      ]) {
        const f = dragged(from, [x, y], to, size, 1);
        assert.ok(Math.abs(f.x1 - f.x0 - (f.y1 - f.y0)) < 1e-9);
        assert.ok(f.x0 >= -1e-9 && f.y0 >= -1e-9 && f.x1 <= 200 + 1e-9 && f.y1 <= 100 + 1e-9);
      }
    }
});

test("a ratio takes the largest frame around the middle", () => {
  assert.deepEqual(shaped(all, 1), { x0: 50, y0: 0, x1: 150, y1: 100 });
  assert.deepEqual(shaped(all, 4), { x0: 0, y0: 25, x1: 200, y1: 75 });
});

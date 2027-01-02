// 3D models as pictures: the right side, the right way up, and their real depth.
import assert from "node:assert/strict";
import { test } from "node:test";
import { writeStl } from "../kit/print/stl.ts";
import { isModel, readModel, readObj, seenFrom } from "./model.ts";

/** A box from 0 to x, y and z, with a tower on its left front corner. */
const box = ([x0, y0, z0]: number[], [x1, y1, z1]: number[], from: number) => {
  const v = [0, 1, 2, 3, 4, 5, 6, 7].map(
    (i) => `v ${i & 1 ? x1 : x0} ${i & 2 ? y1 : y0} ${i & 4 ? z1 : z0}`,
  );
  const f = ["1 3 4 2", "5 6 8 7", "1 2 6 5", "3 7 8 4", "1 5 7 3", "2 4 8 6"].map(
    (l) =>
      `f ${l
        .split(" ")
        .map((n) => `${Number(n) + from}/1/1`)
        .join(" ")}`,
  );
  return [...v, ...f].join("\n");
};
const OBJ = `# model\n${box([0, 0, 0], [40, 20, 10], 0)}\n${box([0, 0, 10], [10, 5, 30], 8)}\n`;

test("a model is seen from each side with its depth", () => {
  const m = readObj(OBJ);
  const at = (side: Parameters<typeof seenFrom>[1], x: number, y: number) => {
    const { depth, on, picture } = seenFrom(m, side, 200);
    const i = Math.floor(y * depth.height) * depth.width + Math.floor(x * depth.width);
    assert.equal(on.length * 4, picture.data.length);
    return on[i] ? depth.at[i] : undefined;
  };
  // From the front the tower is on the left, and as near as the box.
  assert.ok(Math.abs((at("front", 0.15, 0.2) ?? 0) - 1) < 0.01);
  assert.equal(at("front", 0.6, 0.2), undefined);
  // From behind it is on the right, and far away.
  assert.ok((at("back", 0.85, 0.2) ?? 1) < 0.1);
  assert.equal(at("back", 0.15, 0.2), undefined);
  // From above the tower is the nearest, in the lower left; from below all is level.
  assert.ok(Math.abs((at("top", 0.1, 0.85) ?? 0) - 1) < 0.01);
  assert.ok((at("top", 0.7, 0.3) ?? 1) < 0.1);
  assert.ok(at("below", 0.7, 0.7) !== undefined);
  assert.equal(at("right", 0.1, 0.2) !== undefined, true);
  assert.equal(at("left", 0.1, 0.2), undefined);
});

test("slopes keep their heights between the corners", () => {
  const ramp = readObj("v 0 0 0\nv 10 0 10\nv 10 10 10\nv 0 10 0\nf 1 2 3 -1\n");
  const { depth, on } = seenFrom(ramp, "top", 100);
  const row = Math.floor(depth.height / 2) * depth.width;
  const line = [...depth.at.slice(row, row + depth.width)].filter((_, x) => on[row + x]);
  assert.ok(line.length > 85);
  for (let i = 1; i < line.length; i++) assert.ok(line[i] > line[i - 1]);
});

test("STL and OBJ are read, and other files are not", () => {
  const m = readObj(OBJ);
  const stl = readModel("a.STL", writeStl("test", [m]));
  assert.equal(stl.triangles.length, m.triangles.length);
  assert.ok(isModel("a.obj") && !isModel("a.3mf"));
  assert.throws(() => readModel("a.stl", new Uint8Array(10)), /damaged/);
  assert.throws(() => readModel("a.obj", new TextEncoder().encode("v 1 2\nf 1 2 3")), /damaged/);
});

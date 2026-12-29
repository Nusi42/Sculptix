import assert from "node:assert/strict";
import { test } from "node:test";
import { fromSlopes } from "./poisson.ts";
import { brightness, grid } from "./raster.ts";
import { leaning, plainLayer, shapeOf, squashed } from "./relief.ts";
import { dab, heightsOf, ramp, type Stroke } from "./sculpt.ts";
import { byDepth, combined, depthSteps, grown, nearer, sharpMask, wand } from "./select.ts";
import { ball, design } from "./testing.ts";

test("a surface comes back from its slopes", () => {
  const [w, h] = [70, 45];
  const g = grid(w, h);
  for (let i = 0; i < g.at.length; i++)
    g.at[i] = Math.sin((i % w) / 9) + Math.cos(Math.floor(i / w) / 7);
  const gx = g.at.map((v, i) => (i % w < w - 1 ? g.at[i + 1] - v : 0));
  const gy = g.at.map((v, i) => (i < w * (h - 1) ? g.at[i + w] - v : 0));
  const out = fromSlopes(gx, gy, grid(w, h), 8);
  const off = out.at[0] - g.at[0];
  for (let i = 0; i < g.at.length; i++) assert.ok(Math.abs(out.at[i] - off - g.at[i]) < 0.02);
});

test("evening out gives a thing more of the height", () => {
  const { depth } = ball();
  const share = (g: { at: Float32Array }) => {
    const [middle, edge] = [g.at[30 * 80 + 40], g.at[30 * 80 + 40 + 18]];
    return (middle - edge) / (middle - g.at[0]);
  };
  assert.ok(share(squashed(depth, 0.8)) > share(depth) * 1.2);
});

test("leaning back takes height from the ground", () => {
  const slope = grid(
    4,
    5,
    Float32Array.from({ length: 20 }, (_, i) => Math.floor(i / 4) / 4),
  );
  slope.at[1] = 0.9;
  const out = leaning(slope, 1);
  assert.ok(out.at[1] > out.at[17]);
});

test("a layer is lifted, hidden and rounded by itself", () => {
  const { picture, depth, labels } = ball();
  const from = { light: brightness(picture), depth, labels };
  const at = (part: object) =>
    shapeOf(from, design({ smooth: 0, layers: [plainLayer("a"), { ...plainLayer("b"), ...part }] }))
      .at;
  const [plain, lifted, hidden] = [at({}), at({ lift: 0.3 }), at({ shown: false })];
  const middle = 30 * 80 + 40;
  assert.ok(Math.abs(lifted[middle] - plain[middle] - 0.3) < 1e-5);
  assert.equal(lifted[0], plain[0]);
  assert.equal(hidden[middle], 0);
  const flat = { source: "flat", detail: 0, smooth: 0 } as const;
  const round = shapeOf(
    from,
    design({ ...flat, layers: [plainLayer("a"), { ...plainLayer("b"), round: 1 }] }),
  ).at;
  assert.ok(round[middle] > round[middle + 17] && round[middle + 17] > round[0]);
});

test("the brushes do what they are called and keep to the selection", () => {
  const shape = grid(41, 41, new Float32Array(41 * 41).fill(0.5));
  const middle = 20 * 41 + 20;
  const with_ = (s: Partial<Stroke>, from = new Float32Array(41 * 41)) => {
    const edit = from.slice();
    dab(shape, edit, 20, 20, { brush: "raise", radius: 10, strength: 1, level: 0.5, ...s });
    return edit;
  };
  const raised = with_({});
  assert.ok(raised[middle] > 0 && raised[0] === 0);
  assert.ok(with_({ brush: "lower" })[middle] < 0);
  assert.ok(with_({ brush: "restore" }, raised)[middle] < raised[middle]);
  assert.ok(with_({ brush: "smooth" }, raised)[middle] < raised[middle]);
  assert.ok(with_({ brush: "flatten" }, raised)[middle] < raised[middle]);
  assert.ok(with_({ brush: "sharpen" }, raised)[middle] > raised[middle]);
  assert.ok(with_({ only: new Uint8Array(41 * 41) }).every((v) => v === 0));
  const tilted = new Float32Array(41 * 41);
  ramp(shape, tilted, [0, 20], [40, 20], 0.4, () => true);
  assert.ok(Math.abs(tilted[20 * 41 + 20] - 0.2) < 1e-5);
  assert.ok(Math.abs(heightsOf(shape, tilted).at[20 * 41 + 40] - 0.9) < 1e-5);
});

test("selections find the ball", () => {
  const { picture, depth, labels } = ball();
  const count = (m: Uint8Array) => m.reduce((a, b) => a + b, 0);
  const all = count(labels);
  const near = (m: Uint8Array) =>
    assert.ok(Math.abs(count(m) - all) < all * 0.05, String(count(m)));
  near(wand(picture, 40, 30, 0.3));
  near(nearer(depth, 40, 30, 1.6));
  near(byDepth(depth, depthSteps(depth, 2)));
  const soft = grid(
    80,
    60,
    Float32Array.from(labels, (l) => (l ? 6 : -6)),
  );
  near(sharpMask(soft, brightness(picture)));
  assert.ok(count(grown(labels, 80, 3)) > all && count(grown(labels, 80, -3)) < all);
  assert.equal(count(combined(labels, labels, "remove")), 0);
  assert.equal(count(combined(undefined, labels, "add")), all);
});

// The houses of a map: what is drawn of them, what is built, and what of it is left alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "./build.ts";
import { DEFAULTS, readDesign, type Design } from "./design.ts";
import {
  blocksOf,
  filled,
  frameOf,
  largest,
  movedHouses,
  ridgeOf,
  roofAt,
  type House,
} from "./houses.ts";
import { buildingsIn, buildingsQuery } from "./osm.ts";
import { adjusted, paintOf } from "./paint.ts";
import { brightness, grid, rearranged } from "./raster.ts";
import { plainLayer } from "./relief.ts";
import { wasm } from "./testing.ts";
import { closedVolume } from "../kit/testing/solids.ts";

const W = 200;
const H = 150;
/** Turned by 20°, so that no wall lies along the points. */
const ring = (x: number, y: number, a: number, b: number, degrees = 20): number[] => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return [
    [-a, -b],
    [a, -b],
    [a, b],
    [-a, b],
  ].flatMap(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
};
const house = (r: number[], more: Partial<House> = {}): House => ({
  ...{ rings: [r], roof: "flat", rise: 0, turn: 0 },
  ...more,
});
/** Heights with these houses on a plain of 2 mm. */
function drawn(houses: readonly House[], tall: number) {
  const heights = grid(W, H, new Float32Array(W * H).fill(2));
  const labels = new Uint8Array(W * H);
  for (const one of houses) {
    const f = frameOf(one.rings[0], one.turn);
    for (let i = 0; i < W * H; i++) {
      const [x, y] = [(i % W) + 0.5, Math.floor(i / W) + 0.5];
      const s = Math.abs((x - f.x) * f.u + (y - f.y) * f.v) / f.long;
      const t = Math.abs((y - f.y) * f.u - (x - f.x) * f.v) / f.wide;
      if (s > 1 || t > 1) continue;
      labels[i] = 1;
      heights.at[i] = 2 + tall * (1 - one.rise + one.rise * roofAt(one.roof, f, x, y));
    }
  }
  return { heights, labels };
}
async function print(houses: House[], tall: number, more: Partial<Design> = {}) {
  const { heights, labels } = drawn(houses, tall);
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let i = 0; i < labels.length; i++) if (labels[i]) data.set([190, 30, 30, 255], i * 4);
  const layers = [plainLayer("Land"), plainLayer("Buildings")];
  const design = { ...DEFAULTS, layers, width: 100, houses, ...more };
  const picture = adjusted({ width: W, height: H, data }, design);
  const light = brightness(picture);
  const { paint } = paintOf(picture, light, grid(W, H), design, labels);
  return build(wasm, { design, heights, paint, light, labels });
}
/** How many of the triangles' corners between floor and roof are not on one of these walls. */
const ragged = (positions: Float32Array, low: number, high: number): number => {
  let n = 0;
  for (let i = 2; i < positions.length; i += 3) if (positions[i] > low && positions[i] < high) n++;
  return n;
};

test("a house gets straight walls and sharp corners", async () => {
  const one = house(ring(100, 75, 40, 20), { turn: 110 });
  const { pieces } = await print([one], 5);
  const { parts } = pieces[0];
  assert.equal(parts.length, 1);
  // 80 × 40 points of half a mm.
  const plain = 100 * 75 * 2;
  assert.ok(Math.abs(closedVolume(parts[0]) - plain - 40 * 20 * 5) < 3);
  assert.equal(ragged(parts[0].positions, 2.1, 6.9), 0);
  // The same from points only: its walls lean and are full of steps.
  const old = await print([one], 5, { houses: [] });
  assert.ok(ragged(old.pieces[0].parts[0].positions, 2.1, 6.9) > 20);
});

test("in colours a house is of its own filament all through", async () => {
  const one = house(ring(100, 75, 40, 20), { turn: 110 });
  const red = { ...DEFAULTS.filaments[0], name: "Red", colour: "#be1e1e" };
  const filaments = [{ ...red, name: "White", colour: "#ffffff" }, red];
  const built = await print([one], 5, { style: "areas", filaments, bodyFilament: 0 });
  const parts = built.pieces[0].parts;
  const ofRed = parts.filter((p) => built.slots[p.slot].name === "Red");
  assert.equal(ofRed.length, 1);
  // With its foot in the ground.
  assert.ok(Math.abs(closedVolume(ofRed[0]) - 40 * 20 * 5.4) < 3, String(closedVolume(ofRed[0])));
  const all = parts.reduce((sum, p) => sum + closedVolume(p), 0);
  assert.ok(Math.abs(all - 100 * 75 * 2 - 40 * 20 * 5) < 5);
});

test("roofs are built as they are drawn", async () => {
  const share = { gabled: 1 / 2, hipped: 5 / 12, pyramidal: 1 / 3, skillion: 1 / 2 };
  for (const [roof, full] of Object.entries(share) as [keyof typeof share, number][])
    // Along the longer side, and across it, as some say of their roofs.
    for (const turn of [110, 20]) {
      const one = house(ring(100, 75, 40, 20), { roof, rise: 0.4, turn });
      const { heights, labels } = drawn([one], 6);
      const seen = [...heights.at].filter((_, i) => labels[i] === 1).map((z) => (z - 2) / 6);
      const mean = seen.reduce((x, y) => x + y, 0) / seen.length;
      assert.ok(Math.abs(mean - 0.6 - 0.4 * full) < 0.01, `${roof} ${turn}: drawn ${mean}`);
      const { pieces } = await print([one], 6);
      const [part] = pieces[0].parts;
      const volume = closedVolume(part) - 100 * 75 * 2;
      const wanted = 40 * 20 * 6 * (0.6 + 0.4 * full);
      const what = `${roof} ${turn}`;
      assert.ok(Math.abs(volume - wanted) < wanted * 0.02, `${what}: ${volume} for ${wanted}`);
      assert.equal(ragged(part.positions, 2.1, 2 + 6 * 0.6 - 0.1), 0, `${what}: no straight walls`);
    }
});

test("of too many houses the largest stay, in their order", () => {
  const [hut, hall, home] = [5, 40, 20].map((a) => house(ring(100, 75, a, a)));
  assert.deepEqual(largest([hut, hall, home], 16), [hall, home]);
  assert.deepEqual(largest([hut, hall, home], 24), [hut, hall, home]);
});

test("what somebody made of a house counts more than its outline", () => {
  const one = house(ring(100, 75, 40, 20), { turn: 110 });
  const { heights, labels } = drawn([one], 5);
  const all = () => true;
  const blocks = (h = heights, l = labels, takes: (k: number) => boolean = all) =>
    blocksOf([one], h, 0.5, l, takes, 2).blocks;
  assert.equal(blocks().length, 1);
  const raised = grid(
    W,
    H,
    heights.at.map((v) => (v > 3 ? v + 2 : v)),
  );
  assert.ok(Math.abs(blocks(raised)[0].top - 9) < 0.01);
  const sculpted = grid(
    W,
    H,
    heights.at.map((v, i) => (v > 3 ? v + (i % W) / 40 : v)),
  );
  assert.equal(blocks(sculpted).length, 0, "no longer level");
  assert.equal(blocks(grid(W, H, new Float32Array(W * H).fill(2))).length, 0, "flattened");
  const route = labels.map((l, i) => (i % W === 100 ? 2 : l));
  assert.equal(blocks(heights, route).length, 0, "a route goes over it");
  assert.equal(blocks(heights, labels, (k) => k !== 1).length, 0, "its layer is hidden");
});

test("the ground below a house is filled in from around it", () => {
  const slope = grid(
    64,
    48,
    Float32Array.from({ length: 64 * 48 }, (_, i) => (i % 64) * 0.1),
  );
  const hole = new Uint8Array(64 * 48);
  for (let y = 15; y < 30; y++) hole.fill(1, y * 64 + 20, y * 64 + 40);
  const broken = grid(
    64,
    48,
    slope.at.map((v, i) => (hole[i] ? 99 : v)),
  );
  const whole = filled(broken, hole);
  whole.at.forEach((v, i) => {
    assert.ok(Math.abs(v - slope.at[i]) < (hole[i] ? 0.7 : 1e-6));
  });
});

test("houses go with the picture when it is cropped, turned or mirrored", () => {
  const one = house(ring(70, 50, 25, 12), { roof: "gabled", rise: 0.5, turn: 110 });
  const size = { width: W, height: H };
  for (const how of [
    { do: "turn" },
    { do: "mirror" },
    { do: "crop", x: 30, y: 20, width: 90, height: 70 },
  ] as const) {
    const { heights } = drawn([one], 5);
    const there = rearranged(heights.at, W, H, how);
    const [moved] = movedHouses([one], W, H, how);
    const w = how.do === "turn" ? size.height : how.do === "crop" ? how.width : size.width;
    const f = frameOf(moved.rings[0], moved.turn);
    let most = 0;
    for (let i = 0; i < there.length; i++) {
      if (there[i] < 2.01) continue;
      const up = roofAt("gabled", f, (i % w) + 0.5, Math.floor(i / w) + 0.5);
      most = Math.max(most, Math.abs(there[i] - 2 - 5 * (0.5 + 0.5 * up)));
    }
    assert.ok(most < 0.02, `${how.do}: ${most}`);
  }
  const beside = { do: "crop", x: 150, y: 0, width: 40, height: 40 } as const;
  assert.deepEqual(movedHouses([one], W, H, beside), []);
});

test("a file holds its houses, and nothing that is none", () => {
  const one = house(ring(70, 50, 25, 12), { roof: "gabled", rise: 0.5, turn: 110 });
  assert.deepEqual(readDesign(JSON.parse(JSON.stringify({ houses: [one] }))).houses, [one]);
  const wrong = [{}, { rings: [] }, { rings: [[1, 2]] }, { rings: [[1, 2, 3, 4, 5, "a"]] }, 7];
  assert.deepEqual(readDesign({ houses: wrong }).houses, []);
  assert.deepEqual(readDesign({}).houses, []);
});

test("a ridge runs along the longer side", () => {
  const turn = ridgeOf(ring(0, 0, 40, 20));
  assert.ok(Math.abs((turn % 180) - 110) < 1e-6, String(turn));
  assert.ok(Math.abs((ridgeOf(ring(0, 0, 20, 40)) % 180) - 20) < 1e-6);
});

test("roofs are read from what OpenStreetMap says", () => {
  const spot = (lon: number, lat: number) => ({ x: lon, y: -lat });
  const line = (x: number, y: number, a: number, b: number) =>
    [
      [x, y],
      [x + a, y],
      [x + a, y + b],
      [x, y + b],
      [x, y],
    ].map(([lon, lat]) => ({ lon, lat }));
  const way = (tags: Record<string, string>, geometry: unknown) => ({
    type: "way",
    tags,
    geometry,
  });
  const read = (...elements: unknown[]) => buildingsIn({ elements }, spot) ?? [];
  const gabled = { building: "yes", height: "12", "roof:shape": "gabled", "roof:height": "3" };
  const [a] = read(way(gabled, line(0, 0, 4, 2)));
  assert.deepEqual([a.tall, a.roof, a.rise, a.turn], [12, "gabled", 0.25, undefined]);
  assert.equal(a.rings[0].length, 8);
  const more = (tags: Record<string, string>) =>
    read(way({ building: "yes", ...tags }, line(0, 0, 4, 2)))[0];
  assert.equal(more({ "building:levels": "4" }).tall, 12);
  assert.equal(more({ height: "30'6\"" }).tall.toFixed(2), "9.30");
  assert.equal(more({}).tall, 6);
  assert.equal(more({ "roof:shape": "skillion", "roof:direction": "SW" }).turn, 225);
  assert.equal(more({ "roof:shape": "gabled", "roof:direction": "90" }).turn, 180);
  assert.equal(more({ "roof:shape": "quadruple_saltbox" }).roof, "flat");
  assert.deepEqual(read(way({ building: "yes", layer: "-1" }, line(0, 0, 1, 1))), []);
  // A church in parts is not drawn as a whole, too; one with a small tower is.
  const whole = way({ building: "church", height: "40" }, line(0, 0, 10, 4));
  const part = (w: number) => way({ "building:part": "yes", height: "20" }, line(0, 0, w, 4));
  assert.deepEqual(
    read(whole, part(9)).map((b) => b.tall),
    [20],
  );
  assert.equal(read(whole, part(1)).length, 2);
  // A tower in tiers covers no more than its foot, however many there are.
  assert.equal(read(whole, part(3), part(3), part(3), part(3)).length, 5);
  // A yard, and an outline in two pieces.
  const [p, q, r, s, t] = line(0, 0, 10, 10);
  const ring2 = {
    type: "relation",
    tags: { building: "yes" },
    members: [
      { type: "way", role: "outer", geometry: [p, q, r] },
      { type: "way", role: "outer", geometry: [t, s, r] },
      { type: "way", role: "inner", geometry: line(3, 3, 2, 2) },
    ],
  };
  assert.deepEqual(
    read(ring2)[0].rings.map((x) => x.length),
    [8, 8],
  );
  assert.equal(buildingsIn({ elements: [], remark: "runtime error" }, spot), undefined);
  assert.equal(buildingsIn("<html>", spot), undefined);
  assert.match(buildingsQuery(49, 8, 49.01, 8.01), /way\["building"\]\(49\.00000,8\.00000,/);
  // "out tags" would leave out what a relation is made of.
  assert.match(buildingsQuery(49, 8, 49.01, 8.01), /;out geom qt;$/);
});

test("a low house in the yard of something taller is built, too", () => {
  const low = house(ring(100, 75, 10, 8), { roof: "skillion", rise: 0.3, turn: 110 });
  const { heights, labels } = drawn([low], 3);
  // All around it stands something tall that is no longer level, so that is no block.
  const round = house(ring(100, 75, 90, 70, 0));
  const yard = drawn([round], 7).labels;
  const tall = grid(
    W,
    H,
    heights.at.map((v, i) => (labels[i] || !yard[i] ? v : 9 + (i % W) / 40)),
  );
  const all = labels.map(() => 1);
  const { blocks, ground } = blocksOf([round, low], tall, 0.5, all, () => true, 2);
  assert.equal(blocks.length, 1);
  const [{ bottom, eaves, top }] = blocks;
  assert.ok(bottom < eaves && eaves < top, `${bottom} ${eaves} ${top}`);
  assert.ok(ground.at.every(Number.isFinite));
});

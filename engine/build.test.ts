import assert from "node:assert/strict";
import { test } from "node:test";
import { testCard } from "./card.ts";
import { DEFAULTS, type Design } from "./design.ts";
import { SETS } from "./filaments.ts";
import { bedFor, layOut } from "./plates.ts";
import { plainLayer } from "./relief.ts";
import { design, made, volumeOf, wasm } from "./testing.ts";
import { loadKernel } from "../kit/print/kernel.ts";
import { gathered, settled, type Built } from "./build.ts";

/** Every part is closed and stands on the plate, and the volumes are what is told. */
function sound(built: Built): number {
  let sum = 0;
  for (const p of built.pieces) {
    let low = Infinity;
    for (const part of p.parts) {
      const v = volumeOf(part);
      assert.ok(v > 0, `${p.name}, ${part.name}: ${v}`);
      sum += v * p.count;
      for (let i = 2; i < part.positions.length; i += 3) low = Math.min(low, part.positions[i]);
    }
    assert.ok(Math.abs(low) < 1e-3, p.name);
  }
  const told = built.volumes.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(told - sum) < sum * 0.002, `${told} and ${sum}`);
  return sum;
}
const filaments = [...SETS["Red, yellow, blue, white"]];

test("the relief is as large as set, and as thick as its heights", async () => {
  const { built, heights } = await made();
  const v = sound(built);
  assert.deepEqual(built.size.slice(0, 2), [80, 60]);
  const mean = heights.at.reduce((a, b) => a + b, 0) / heights.at.length;
  assert.ok(Math.abs(v / (mean * 80 * 60) - 1) < 0.03, String(v));
});

const styles: Record<string, Partial<Design>> = {
  areas: { style: "areas" },
  "bands by the printer": { style: "bands", change: "printer" },
  "bands by hand": { style: "bands", change: "hand" },
  "thin layers": { style: "layers", stack: 4 },
  "a mixing nozzle": { style: "nozzle" },
};
for (const [name, part] of Object.entries(styles))
  test(`in colours, the bodies fill the same space without overlapping: ${name}`, async () => {
    const { built, heights } = await made({ ...part, filaments });
    const v = sound(built);
    const mean = heights.at.reduce((a, b) => a + b, 0) / heights.at.length;
    assert.ok(Math.abs(v / (mean * 80 * 60) - 1) < 0.05, String(v / (mean * 80 * 60)));
    if (part.change !== "hand") assert.ok(built.slots.length > 1);
    else assert.equal(built.pieces[0].parts.length, 1);
  });

for (const joint of ["keys", "click", "pins", "none"] as const)
  test(`what is too large is split, and every tile fits: ${joint}`, async () => {
    const whole = sound((await made({ split: "none" })).built);
    const { built, s } = await made({ bedWidth: 62, bedDepth: 62, joint });
    const v = sound(built);
    assert.ok(built.pieces.filter((p) => p.name.startsWith("Relief")).length >= 2);
    for (const p of built.pieces) assert.ok(p.size[0] <= 62 && p.size[1] <= 62, p.name);
    assert.ok(Math.abs(v / whole - 1) < 0.08, `${v} of ${whole}`);
    const layout = layOut(built.pieces, bedFor(s), 1);
    assert.equal(
      layout.placed.length,
      built.pieces.reduce((n, p) => n + p.count, 0),
    );
  });

for (const part of [{ style: "lithophane", base: 0.8, depth: 2.4 }, { upright: true }] as const)
  test(`what is too large is split as well: ${Object.keys(part)[0]}`, async () => {
    const whole = sound((await made({ ...part, split: "none" })).built);
    const { built } = await made({ ...part, bedWidth: 62, bedDepth: 62 });
    const v = sound(built);
    assert.ok(built.pieces.length >= 2);
    for (const p of built.pieces)
      assert.ok(
        p.size.every((x) => x <= 62),
        p.name,
      );
    assert.ok(Math.abs(v / whole - 1) < 0.08, `${v} of ${whole}`);
    assert.deepEqual(built.notes, []);
  });

test("the cuts that the view shows are those of the tiles", async () => {
  const { built } = await made({ width: 160, split: "own", across: 3, down: 2, joint: "none" });
  const { x, y } = built.cuts;
  assert.deepEqual([x.length, y.length], [2, 1]);
  const lefts = new Set(built.pieces.map((p) => Math.round(p.at?.[0] ?? -1)));
  assert.deepEqual(
    [...lefts].sort((a, b) => a - b),
    [0, ...x.map(Math.round)],
  );
  assert.deepEqual((await made()).built.cuts, { x: [], y: [] });
});

test("a print is split into as many tiles as asked for, each on its own plate if wanted", async () => {
  const { built, s } = await made({ width: 160, split: "own", across: 3, down: 2, apart: true });
  sound(built);
  assert.equal(built.pieces.length, 6);
  assert.deepEqual(built.notes, []);
  assert.equal(layOut(built.pieces, bedFor(s), 2, s.apart).plates, 12);
  assert.equal(layOut(built.pieces, bedFor(s)).plates, 1);
});

test("tabs lie free in the next tile, and catch when it is pulled away", async () => {
  const { built } = await made({ width: 160, split: "own", across: 2, down: 1, joint: "click" });
  const k = await loadKernel(wasm);
  const [left, right] = built.pieces.map((p) => {
    const { positions, triangles } = p.parts[0];
    const mesh = new k.Mesh({ numProp: 3, vertProperties: positions, triVerts: triangles });
    mesh.merge();
    return new k.Manifold(mesh).translate(p.at ?? [0, 0, 0]);
  });
  const shared = (x: number, z = 0) => left.intersect(right.translate(x, 0, z)).volume();
  assert.ok(shared(0) < 0.01, String(shared(0)));
  assert.ok(shared(1) > 0.3, String(shared(1)));
  assert.ok(shared(16) < 0.01, String(shared(16)));
});

test("tiles too small for their joints get none, and that is told", async () => {
  const { built } = await made({ split: "own", across: 4, down: 4, joint: "click" });
  sound(built);
  assert.ok(built.notes.some((n) => n.text.includes("too small")));
});

test("frame, hanging, stand, shapes and bending give closed solids", async () => {
  const parts: Partial<Design>[] = [
    { shape: "heart", frame: "round", hang: "loop" },
    { shape: "circle", frame: "bevel", hang: "keyhole" },
    { shape: "hexagon", frame: "stepped", hang: "magnets", stand: true },
    { shape: "subject", frame: "flat" },
    { shape: "arch", upright: true },
    { style: "lithophane", bend: 180, base: 0.8, depth: 2.4 },
  ];
  for (const part of parts) sound((await made(part)).built);
});

test("a base too thin for what is in it becomes thicker, and that is told", () => {
  const { design: s, notes } = settled(design({ hang: "keyhole", base: 1 }));
  assert.ok(s.base > 3 && notes.some((n) => n.text.includes("keyhole")));
});

test("a layer can be a piece of its own that fits its pocket", async () => {
  const { built } = await made({
    layers: [plainLayer("Background"), { ...plainLayer("Ball"), piece: true }],
  });
  sound(built);
  const own = built.pieces.find((p) => p.name === "Ball");
  assert.ok(own && own.size[0] < 41 && own.size[0] > 38, String(own?.size[0]));
});

test("the pieces on a plate do not touch and stay on it", () => {
  const pieces = [
    [100, 80],
    [60, 150],
    [40, 40],
    [150, 30],
  ].map(([w, d], i) => ({
    name: String(i),
    parts: [],
    count: 1,
    size: [w, d, 5] as [number, number, number],
  }));
  const { placed, plates } = layOut(pieces, { width: 200, depth: 200 }, 3);
  assert.equal(placed.length, 12);
  const box = placed.map((p) => {
    const [w, d] = pieces[p.piece].size;
    const [a, b] = p.turned ? [d, w] : [w, d];
    return { plate: p.plate, x0: p.x, y0: p.y, x1: p.x + a, y1: p.y + b };
  });
  for (const a of box) {
    assert.ok(a.x0 >= -1e-6 && a.y0 >= -1e-6 && a.x1 <= 200 + 1e-6 && a.y1 <= 200 + 1e-6);
    for (const b of box)
      if (a !== b && a.plate === b.plate)
        assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0);
  }
  assert.ok(plates <= 5, String(plates));
});

test("colour changes leave room for a prime tower", () => {
  assert.equal(bedFor(design()).depth, DEFAULTS.bedDepth);
  assert.equal(bedFor(design({ style: "areas" })).depth, DEFAULTS.bedDepth - 45);
  assert.equal(bedFor(design({ style: "bands", change: "hand" })).depth, DEFAULTS.bedDepth);
});

test("the test card has a field for every filament and thickness", async () => {
  const built = await testCard(wasm, design({ filaments }));
  sound(built);
  assert.equal(built.pieces[0].parts.length, 4);
});

test("tiles built apart are the same print as tiles built together", async () => {
  const part = {
    style: "areas",
    bedWidth: 62,
    bedDepth: 62,
    tower: false,
    stand: true,
  } as const;
  const { built: whole } = await made(part);
  const apart = await Promise.all(
    [0, 1, 2].map(async (nth) => (await made(part, { nth, of: 3 })).built),
  );
  const built = gathered(apart);
  sound(built);
  const brief = (b: Built) =>
    b.pieces.map((p) => [p.name, p.at, p.parts.map((x) => [x.name, b.slots[x.slot], x.positions])]);
  assert.ok(whole.pieces.length > 3);
  assert.deepEqual(brief(built), brief(whole));
  assert.deepEqual(built.slots, whole.slots);
});

test("a ball is two closed halves as large as said, in colours, too", async () => {
  const picture = { ball: true, width: Math.PI * 50, depth: 2 };
  const solid = (4 / 3) * Math.PI;
  for (const part of [
    {},
    { style: "areas", filaments, stand: true },
    { style: "bands", change: "printer", filaments },
  ] as Partial<Design>[]) {
    const { built } = await made({ ...picture, ...part });
    const v = sound(built);
    const halves = built.pieces.filter((p) => p.name.endsWith("half"));
    assert.equal(halves.length, 2);
    for (const { size, pose } of halves) {
      assert.ok(size[0] > 49.9 && size[0] < 54.2 && size[2] > 24.9 && size[2] < 27.1, String(size));
      assert.equal(pose?.length, 16);
    }
    if (part.stand) continue;
    assert.ok(v > solid * 25 ** 3 * 0.99 && v < solid * 27 ** 3, String(v / solid / 25 ** 3));
    // The core sends no part of it elsewhere: the bodies lie side by side.
    assert.ok(built.pieces.every((p) => p.parts.length === (part.style ? p.parts.length : 1)));
  }
});

test("a ball as a lamp is hollow and open below, and layers cannot colour a ball", async () => {
  const { built } = await made({
    ...{ ball: true, width: Math.PI * 60, style: "lithophane", base: 0.8, depth: 2 },
  });
  const v = sound(built);
  assert.ok(v < 4 * Math.PI * 31 ** 2 * 2.8, String(v));
  const said = settled(design({ ball: true, style: "layers", hang: "keyhole", shape: "heart" }));
  assert.ok(said.notes.some((n) => n.text.includes("ball")));
  assert.deepEqual([said.design.hang, said.design.shape], ["none", "rectangle"]);
});

test("printed pins fit the holes of both halves, with the play around them", async () => {
  for (const across of [20, 60]) {
    const part = { ball: true, width: Math.PI * across, depth: 1 } as const;
    const of = async (more: Partial<Design>) => (await made({ ...part, ...more })).built;
    const [full, tight, loose, filament] = await Promise.all([
      of({ halves: "none" }),
      of({ halves: "pins", play: 0 }),
      of({ halves: "pins", play: 0.3 }),
      of({ halves: "filament" }),
    ]);
    for (const b of [full, tight, loose, filament]) sound(b);
    const pin = tight.pieces.find((p) => p.name === "Pin");
    assert.equal(pin?.count, 3);
    assert.ok(![...full.pieces, ...filament.pieces].some((p) => p.name === "Pin"));
    const half = (b: Built) => volumeOf(b.pieces[0].parts[0]);
    const [long, , high] = pin.size;
    // What is missing in a half is three holes, each as wide as the pin and half as long, and more.
    const room = (r: number) => 3 * Math.PI * r ** 2 * (long / 2 + 0.5);
    const gone = half(full) - half(tight);
    const least = room(high / Math.cos(Math.PI / 8) / 2);
    assert.ok(gone > least * 0.98 && gone < least * 1.35, `${across}: ${gone} of ${least}`);
    assert.ok(half(tight) > half(loose));
    assert.ok(half(full) > half(filament));
    assert.ok(high >= 2.7 && long > 5, String(pin.size));
  }
});

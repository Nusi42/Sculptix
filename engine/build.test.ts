import assert from "node:assert/strict";
import { test } from "node:test";
import { testCard } from "./card.ts";
import { rowsOf } from "./cuts.ts";
import { DEFAULTS, type Design } from "./design.ts";
import { SETS } from "./filaments.ts";
import { bedFor, platesOf } from "./plates.ts";
import { plainLayer } from "./relief.ts";
import { ball, design, made, wasm, solidsIn } from "./testing.ts";
import { closedVolume } from "../kit/testing/solids.ts";
import {
  gathered,
  hasStand,
  isHalf,
  outerSize,
  PARTS,
  reachOf,
  settled,
  takesMarks,
  type Built,
} from "./build.ts";

/** Every part is closed and stands on the plate, and its volume is what is told. */
function sound(built: Built): number {
  let sum = 0;
  for (const p of built.pieces) {
    let low = Infinity;
    for (const part of p.parts) {
      const v = closedVolume(part);
      assert.ok(v > 0, `${p.name}, ${part.name}: ${v}`);
      assert.ok(Math.abs(part.volume - v) < v * 0.002 + 0.01, `${part.volume} and ${v}`);
      sum += v * p.count;
      for (let i = 2; i < part.positions.length; i += 3) low = Math.min(low, part.positions[i]);
    }
    assert.ok(Math.abs(low) < 1e-3, p.name);
  }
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

test("put together, the parts are the whole: each where it belongs, and as large as is told", async () => {
  const tiles = { split: "own", across: 2, down: 2 } as const;
  for (const part of [
    {},
    { ...tiles, joint: "none" },
    { ...tiles, joint: "keys", frame: "round", hang: "loop" },
    { ...tiles, copies: 3, stand: true },
    { upright: true },
    { ...tiles, upright: true, joint: "none", frame: "flat" },
    { bend: 90 },
    { bend: 350, frame: "flat" },
  ] satisfies Partial<Design>[]) {
    const { s, built } = await made(part);
    const name = JSON.stringify(part);
    const { low, high } = reachOf(built.pieces);
    const own = built.pieces.filter((p) => p.at);
    const [wide, tall, deep] = outerSize(built, s);
    const told = s.bend > 0 ? [wide, deep, tall] : [wide, tall, deep];
    told.forEach((v, a) => {
      assert.ok(Math.abs(high[a] - low[a] - v) < 0.05, `${name}: ${high[a] - low[a]}, ${v}`);
    });
    assert.ok(Math.abs(low[2]) < 0.01, name);
    // No two lie in the same place, and together they cover all of it.
    if (s.joint === "none" && own.length === 4) {
      const covers = own.map((p) => reachOf([p]));
      const area = covers.reduce((n, r) => n + (r.high[0] - r.low[0]) * (r.high[1] - r.low[1]), 0);
      assert.ok(Math.abs(area / (wide * tall) - 1) < 0.01, `${name}: ${area}`);
      assert.equal(new Set(covers.map((r) => r.low.slice(0, 2).map(Math.round).join())).size, 4);
    }
  }
  // A screen of half a circle is narrower than flat, and far deeper than a relief.
  const { s, built } = await made({ bend: 180 });
  const [wide, tall, deep] = outerSize(built, s);
  assert.ok(wide < 75 && Math.abs(tall - 60) < 0.05 && deep > 20, [wide, tall, deep].join());
});

test("rows of tiles that stand are as high as they are built", async () => {
  const loop = { frame: "round", hang: "loop", upright: true } as const;
  for (const part of [
    { upright: true },
    loop,
    { ...loop, shape: "heart" },
    { ...loop, split: "own", across: 1, down: 2, joint: "none" },
    { bend: 90, hang: "loop" },
  ] satisfies Partial<Design>[]) {
    const { s, built, heights } = await made(part);
    const rows = rowsOf({ design: s, labels: ball().labels, light: heights }, built.cuts);
    const high = built.pieces.map((p) => p.size[2]);
    assert.equal(high.length, rows.length - 1);
    for (const [i, h] of high.entries())
      assert.ok(
        Math.abs(rows[i + 1] - rows[i] - h) < 0.3,
        `${JSON.stringify(part)}: ${rows.join()}, ${h}`,
      );
  }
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
    const layout = platesOf(built.pieces, s);
    assert.equal(
      layout.items.length,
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
  assert.equal(platesOf(built.pieces, { ...s, copies: 2 }).plates, 12);
  assert.equal(platesOf(built.pieces, { ...s, apart: false }).plates, 1);
});

test("tabs lie free in the next tile, and catch when it is pulled away", async () => {
  const { built } = await made({ width: 160, split: "own", across: 2, down: 1, joint: "click" });
  const [left, right] = await solidsIn(built);
  const shared = (x: number, z = 0) => left.intersect(right.translate(x, 0, z)).volume();
  assert.ok(shared(0) < 0.01, String(shared(0)));
  assert.ok(shared(1) > 0.3, String(shared(1)));
  assert.ok(shared(16) < 0.01, String(shared(16)));
});

test("tiles too small for their joints get none, and that is told", async () => {
  const { built } = await made({ split: "own", across: 4, down: 4, joint: "click" });
  sound(built);
  assert.ok(built.notes.some((n) => n.text.includes("too small")));
  assert.deepEqual(built.tiles, { joint: "none", numbered: true });
  const thin = await made({ split: "own", across: 2, down: 1, joint: "keys", base: 1 });
  assert.deepEqual(thin.built.tiles, { joint: "none", numbered: false });
  assert.equal((await made({})).built.tiles, undefined);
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

test("a layer as a piece of one filament keeps all of itself, and leaves the frame whole", async () => {
  // The right half, up to the edge and under the frame.
  const half = Uint8Array.from({ length: 80 * 60 }, (_, i) => (i % 80 >= 40 ? 1 : 0));
  const layers = (filament: number) => [
    plainLayer("Background"),
    { ...plainLayer("Half"), piece: true, filament },
  ];
  const volume = async (part: Partial<Design>) => {
    const { built } = await made({ filaments, frame: "flat", ...part }, undefined, half);
    sound(built);
    const own = built.pieces.find((p) => p.name === "Half");
    return own?.parts.reduce((sum, p) => sum + p.volume, 0) ?? 0;
  };
  const alike = await volume({ layers: layers(-1), frameFilament: 1 });
  const own = await volume({ layers: layers(2), frameFilament: 1 });
  assert.ok(alike > 5000 && Math.abs(own / alike - 1) < 0.01, `${own} and ${alike}`);
  // What of the frame is in the relief is as much as without the piece.
  const framed = async (piece: boolean) => {
    const { built } = await made(
      {
        ...{ filaments, frame: "flat", shape: "circle", frameFilament: 1 },
        layers: [plainLayer("Background"), { ...plainLayer("Half"), piece, filament: 2 }],
      },
      undefined,
      half,
    );
    const at = built.slots.findIndex((slot) => slot.filament === 1);
    const of = (name: string) =>
      built.pieces
        .filter((p) => p.name === name)
        .flatMap((p) => p.parts.filter((x) => x.slot === at))
        .reduce((sum, p) => sum + p.volume, 0);
    return { relief: of("Relief"), half: of("Half") };
  };
  const [whole, apart] = [await framed(false), await framed(true)];
  assert.ok(Math.abs(apart.relief / whole.relief - 1) < 0.01, JSON.stringify([whole, apart]));
  assert.equal(apart.half, 0);
});

test("pieces of another filament get beds of their own when the printer cannot change it", async () => {
  const { built, s } = await made({
    filaments,
    layers: [plainLayer("Background"), { ...plainLayer("Ball"), piece: true, filament: 2 }],
    copies: 2,
  });
  const beds = (part: Partial<Design>) => {
    const { plates, items } = platesOf(built.pieces, { ...s, ...part });
    return { plates, on: items.map((i) => [i.plate, built.pieces[i.thing].parts[0].slot]) };
  };
  assert.equal(beds({}).plates, 1);
  const { plates, on } = beds({ oneFilament: true });
  assert.equal(plates, 2);
  // Both copies of a filament are on the same one.
  assert.deepEqual(new Set(on.map(String)), new Set(["0,0", "1,1"]));
  assert.equal(beds({ oneFilament: true, style: "nozzle" }).plates, 1);
});

test("copies lie on the plates, in front of the prime tower", () => {
  const pieces = [
    { size: [100, 80, 5] as [number, number, number], count: 1, parts: [] },
    { size: [150, 30, 5] as [number, number, number], count: 2, parts: [] },
  ];
  const s = design({ style: "areas", filaments, bedWidth: 200, bedDepth: 200, copies: 3 });
  const { items, bed, tooLarge } = platesOf(pieces, s);
  assert.equal(items.length, 9);
  assert.equal(bed.bedDepth, 155);
  assert.deepEqual(tooLarge, []);
  for (const { thing, turned, x, y } of items) {
    const [w, d] = pieces[thing].size;
    // Turned around 0, 0, a piece reaches to the left of it.
    const box = turned ? [x - d, y, x, y + w] : [x, y, x + w, y + d];
    assert.ok(box[0] >= 0 && box[1] >= 0 && box[2] <= 200 && box[3] <= 155, box.join());
  }
});

test("a layer that is called as half of a ball is none", () => {
  assert.ok(isHalf({ name: "Upper half" }) && isHalf({ name: "Lower half" }));
  assert.ok(!isHalf({ name: "Upper half", layer: true }) && !isHalf({ name: "Left half" }));
});

test("colour changes leave room for a prime tower", () => {
  assert.equal(bedFor(design()).bedDepth, DEFAULTS.bedDepth);
  assert.equal(bedFor(design({ style: "areas" })).bedDepth, DEFAULTS.bedDepth - 45);
  const byHand = { style: "bands", change: "hand" } as const;
  assert.equal(bedFor(design(byHand)).bedDepth, DEFAULTS.bedDepth);
  // Nobody can change it by hand in what stands, so the printer does.
  assert.equal(bedFor(design({ ...byHand, upright: true })).bedDepth, DEFAULTS.bedDepth - 45);
});

test("texts and pictures go on every flat side that light does not show", () => {
  const takes = (part: Partial<Design>) =>
    (["front", "back", "stand"] as const).filter((side) => takesMarks(design(part), side));
  assert.deepEqual(takes({}), ["front", "back"]);
  assert.deepEqual(takes({ stand: true }), ["front", "back", "stand"]);
  assert.deepEqual(takes({ stand: true, bend: 90 }), ["front", "back"]);
  assert.deepEqual(takes({ stand: true, style: "lithophane" }), ["stand"]);
  assert.deepEqual(takes({ stand: true, ball: true }), []);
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
  assert.deepEqual(built.tiles, whole.tiles);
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

test("a stand is made exactly where the page says that there is one", async () => {
  for (const [part, wanted] of [
    [{ stand: true }, true],
    [{ stand: false }, false],
    [{ stand: true, bend: 90 }, false],
    [{ stand: true, ball: true, depth: 2 }, true],
    [{ stand: true, ball: true, depth: 2, bend: 90 }, true],
  ] satisfies [Partial<Design>, boolean][]) {
    const { built } = await made(part);
    assert.equal(hasStand(design(part)), wanted);
    assert.equal(
      built.pieces.some((p) => p.name === PARTS.stand),
      wanted,
      JSON.stringify(part),
    );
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
    const half = (b: Built) => closedVolume(b.pieces[0].parts[0]);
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

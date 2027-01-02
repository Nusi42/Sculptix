import assert from "node:assert/strict";
import { test } from "node:test";
import { groundOf, type Built } from "./build.ts";
import { readDesign, type Design } from "./design.ts";
import {
  artOf,
  depthOf,
  highestUnder,
  NEW_MARK,
  placeOfMark,
  readMark,
  type Mark,
} from "./marks.ts";
import { design, made } from "./testing.ts";
import { closedVolume } from "../kit/testing/solids.ts";

const mark = (part: Partial<Mark>): Mark => ({ ...NEW_MARK, text: "Hi\nyou", size: 10, ...part });
const near = (a: number, b: number, by: number, say = "") => {
  assert.ok(Math.abs(a - b) <= by, `${say} ${a}, not ${b}`);
};
/** The volume of each filament; every body has to be closed. */
const volumes = (built: Built): Map<number, number> => {
  const out = new Map<number, number>();
  for (const p of built.pieces)
    for (const part of p.parts) {
      const { filament } = built.slots[part.slot];
      out.set(filament, (out.get(filament) ?? 0) + closedVolume(part));
    }
  return out;
};
const all = (built: Built) => [...volumes(built).values()].reduce((a, b) => a + b, 0);

/** How much of the plane z = `at` the points of a print near a place reach. */
const lowest = (built: Built, x0: number, x1: number): number => {
  let count = 0;
  for (const p of built.pieces)
    for (const { positions } of p.parts)
      for (let i = 0; i < positions.length; i += 3)
        if (positions[i] > x0 && positions[i] < x1 && Math.abs(positions[i + 2] - 0.56) < 0.01)
          count++;
  return count;
};

test("text on the back is cut in, mirrored, and can lie flush in another filament", async () => {
  const plain = (await made()).built;
  const cut = (await made({ marks: [mark({})] })).built;
  const gone = all(plain) - all(cut);
  assert.ok(gone > 10, `${gone} mm³ are cut out`);
  assert.deepEqual(cut.size, plain.size);
  // Flush, nothing is missing: it is only of another filament.
  const flush = (await made({ marks: [mark({ filament: 2 })] })).built;
  near(all(flush), all(plain), 1, "flush");
  near(volumes(flush).get(2) ?? 0, gone, 1, "of its own");
  // Left as one looks at the back is right as one looks at the front.
  const left = (await made({ marks: [mark({ x: 0.2 })] })).built;
  assert.ok(lowest(left, 45, 80) > 20);
  assert.equal(lowest(left, 0, 35), 0);
});

test("on the front it follows the relief, raised or cut in", async () => {
  const front = (part: Partial<Mark>) => mark({ side: "front", ...part });
  for (const style of ["one", "areas", "bands", "layers"] as const) {
    const s: Partial<Design> = { style, fineness: 1.2 };
    const plain = all((await made(s)).built);
    const up = (await made({ ...s, marks: [front({ look: "raised" })] })).built;
    const down = (await made({ ...s, marks: [front({})] })).built;
    const [more, less] = [all(up) - plain, plain - all(down)];
    assert.ok(more > 10 && less > 10, `${style}: ${more}, ${less}`);
    // The same letters, as far up as down.
    near(more, less, more * 0.06, style);
  }
  const plain = all((await made()).built);
  const own = (await made({ marks: [front({ look: "raised", filament: 1 })] })).built;
  near(volumes(own).get(0) ?? 0, plain, 1);
  assert.ok((volumes(own).get(1) ?? 0) > 10);
  const flush = (await made({ marks: [front({ filament: 1 })] })).built;
  near(all(flush), plain, 1);
});

test("it is cut into tiles with the print, is bent with it, and keeps clear of holes", async () => {
  const marks = [mark({ filament: 2, x: 0.5, y: 0.5 })];
  const whole = volumes((await made({ marks })).built).get(2) ?? 0;
  const split = { split: "own", across: 2, down: 2, joint: "none" } as const;
  const tiles = (await made({ marks, ...split })).built;
  near(volumes(tiles).get(2) ?? 0, whole, whole * 0.02, "tiles");
  const bent = (await made({ marks, bend: 90 })).built;
  assert.ok((volumes(bent).get(2) ?? 0) > whole * 0.5);
  const upright = (await made({ marks, upright: true })).built;
  near(volumes(upright).get(2) ?? 0, whole, 0.5, "upright");
  const hung = (await made({ marks: [mark({ filament: 2, y: 1 })], hang: "keyhole" })).built;
  assert.ok((volumes(hung).get(2) ?? 0) < whole * 0.95);
  // Neither a ball nor a lithophane takes any.
  for (const s of [{ ball: true }, { style: "lithophane" }] as Partial<Design>[])
    assert.equal(volumes((await made({ marks, ...s })).built).get(2), undefined);
});

test("a picture is split into the filaments there are", async () => {
  const [width, height] = [60, 30];
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 5; y < 25; y++)
    for (let x = 5; x < 55; x++) {
      const at = (y * width + x) * 4;
      data.set(x < 30 ? [220, 30, 30] : [30, 30, 220], at);
    }
  const filaments = ["#ffffff", "#dc1e1e", "#1e1edc"].map((colour, i) => ({
    ...design().filaments[0],
    name: String(i),
    colour,
  }));
  const picture = "data:image/png;base64,AA";
  const marks = [mark({ kind: "picture", picture, convert: "colours", size: 20 })];
  const pictures = new Map([[picture, { width, height, data }]]);
  const { built } = await made({ marks, filaments }, undefined, undefined, pictures);
  const own = volumes(built);
  assert.ok((own.get(1) ?? 0) > 50 && (own.get(2) ?? 0) > 50, JSON.stringify([...own]));
  near(own.get(1) ?? 0, own.get(2) ?? 0, 20);
});

test("it stays on the object, and as deep as the base allows", () => {
  const art = artOf(mark({ text: "A long dedication" }), undefined, []);
  assert.ok(art);
  const wide = placeOfMark(mark({ size: 500, x: 0, y: 1 }), art, 80, 60);
  assert.ok(wide.wide <= 80 && wide.x >= wide.wide / 2 && wide.y + wide.tall / 2 <= 60.001);
  const s = design({ base: 2, layer: 0.12 });
  const deep = mark({ depth: 5 });
  near(depthOf(deep, [deep], groundOf(s, 60)), 1.16, 1e-9);
  const front = mark({ side: "front", depth: 5 });
  // Both together leave something between them.
  const both = [deep, front];
  const sum = both.reduce((n, m) => n + depthOf(m, both, groundOf(s, 60)), 0);
  assert.ok(sum <= 1.2 + 1e-9, String(sum));
  near(
    depthOf(mark({ side: "front", look: "raised", depth: 0.5 }), [], groundOf(s, 60)),
    0.48,
    1e-9,
  );
});

test("a mark from a file is what it may be", () => {
  const read = readMark({ text: "x".repeat(999), size: 1e9, font: "?", filament: 9, x: -1 }, 4);
  assert.deepEqual(
    [read.text.length, read.size, read.font, read.filament, read.x],
    [400, 1000, "rounded", 3, 0],
  );
  assert.equal(readMark({ picture: "https://example.org/a.png" }, 4).picture, "");
  const marks = [mark({ text: "Für dich", turn: 30 })];
  assert.deepEqual(readDesign(JSON.parse(JSON.stringify(design({ marks })))).marks, marks);
  assert.deepEqual(readDesign({}).marks, []);
});

const front = (part: Partial<Mark>) => mark({ side: "front", ...part });

test("what hangs it stays open, and what is cut in from both sides stays as it is", async () => {
  const over = front({ look: "raised", text: "HHH", size: 20 });
  for (const hang of ["keyhole", "magnets"] as const) {
    const at = hang === "keyhole" ? { y: 0.9 } : { x: 0.1, y: 0.1 };
    const s = { hang, base: 5 } as const;
    const cutOut = async (marks: Mark[]) =>
      all((await made({ ...s, hang: "none", marks })).built) -
      all((await made({ ...s, marks })).built);
    const [free, under] = [await cutOut([]), await cutOut([{ ...over, ...at }])];
    near(under, free, 0.5, hang);
  }
  // In any order the text on the back is the same.
  const [back, plate] = [mark({}), front({ look: "raised", text: "HHH", size: 20 })];
  const [one, two] = [
    (await made({ marks: [back, plate] })).built,
    (await made({ marks: [plate, back] })).built,
  ];
  near(all(one), all(two), 0.1);
  const gone = all((await made()).built) - all((await made({ marks: [back] })).built);
  near(all((await made({ marks: [plate] })).built) - all(one), gone, 0.5);
});

test("marks in one place do not add up: the later lies over the earlier", async () => {
  const one = front({ depth: 1.2 });
  const s = { base: 2 } as const;
  const single = (await made({ ...s, marks: [one] })).built;
  const twice = (await made({ ...s, marks: [one, one, one] })).built;
  near(all(twice), all(single), 0.1);
  const own = (await made({ marks: [mark({ filament: 1 }), mark({ filament: 2 })] })).built;
  assert.equal(volumes(own).get(1), undefined);
  assert.ok((volumes(own).get(2) ?? 0) > 10);
});

test("its own filament fills it, also where that is the one around it", async () => {
  const plain = (await made()).built;
  for (const side of ["front", "back"] as const) {
    const same = (await made({ marks: [mark({ side, filament: 0 })] })).built;
    near(all(same), all(plain), 0.5, side);
  }
  // Over a frame of another filament it is seen.
  const s = { frame: "flat", frameFilament: 1, frameWidth: 12 } as const;
  const framed = volumes((await made(s)).built);
  const text = volumes(
    (await made({ ...s, marks: [mark({ filament: 0, text: "I", y: 1, size: 40 })] })).built,
  );
  assert.ok((text.get(0) ?? 0) >= (framed.get(0) ?? 0) - 0.5);
});

test("it leaves something before and behind whatever is in the base", () => {
  const most = (m: Mark, part: Partial<Design>) => {
    const s = design({ base: 4, layer: 0.1, first: 0.2, ...part });
    return depthOf({ ...m, depth: 5 }, [m], groundOf(s, 60));
  };
  const [before, behind] = [front({}), mark({})];
  const tiles = { split: "own", across: 2, down: 1 } as const;
  near(most(before, {}), 3.2, 1e-6);
  near(most(before, { ...tiles, joint: "keys" }), 0.4, 1e-6);
  near(most(before, { ...tiles, joint: "pins" }), 0.6, 1e-6);
  near(most(behind, { ...tiles, joint: "pins" }), 0.6, 1e-6);
  near(most(behind, { frame: "flat", frameHeight: 1 }), 0.6, 1e-6);
  const layers = [design().layers[0], { ...design().layers[0], piece: true }];
  near(most(before, { layers }), 0.8, 1e-6);
  // Every part of it is in whole layers, and the first one from behind is the first of the print.
  for (const share of [0.25, 0.5, 0.75]) {
    const g = groundOf(design({ base: 4, layer: 0.12, first: 0.2 }), 60);
    const deep = depthOf(behind, [behind], g, share);
    near((deep - 0.2) / 0.12, Math.round((deep - 0.2) / 0.12), 1e-6);
  }
});

test("what cannot be printed is told", async () => {
  const notes = async (m: Mark) => (await made({ marks: [m] })).built.notes.map((n) => n.text);
  assert.deepEqual(await notes(mark({})), []);
  assert.match((await notes(mark({ text: "Ж ж" }))).join(), /this font lacks/);
  const corner = mark({ text: "i", size: 2, x: 0, y: 0 });
  const round = (await made({ shape: "circle", marks: [corner] })).built;
  assert.match(round.notes.map((n) => n.text).join(), /beside the object/);
});

test("long texts are built in a moment", async () => {
  const text = Array.from({ length: 10 }, () => "In memory of a long summer by the sea").join("\n");
  const marks = Array.from({ length: 12 }, (_, i) =>
    mark({ text, size: 3, filament: 1, side: i % 2 ? "front" : "back", y: (i + 1) / 13 }),
  );
  const from = performance.now();
  await made({ width: 200, marks });
  assert.ok(performance.now() - from < 20_000, `${Math.round(performance.now() - from)} ms`);
});

test("several front marks of different depths are built with many filaments", async () => {
  const marks = Array.from({ length: 8 }, (_, i) =>
    front({
      text: "Hi",
      size: 8,
      depth: 0.3 + 0.2 * (i % 4),
      filament: (i % 4) - 1,
      y: (i + 1) / 9,
    }),
  );
  for (const style of ["layers", "nozzle"] as const) {
    const from = performance.now();
    const plain = all((await made({ style, width: 100, base: 3 })).built);
    near(all((await made({ style, width: 100, base: 3, marks })).built), plain, 60, style);
    assert.ok(performance.now() - from < 25_000, style);
  }
});

test("nothing is cut through a thin base, and what is covered is told", async () => {
  const both = [mark({ text: "HHH" }), front({ text: "HHH" })];
  for (const [base, first, layer] of [
    [0.4, 0.4, 0.12],
    [0.4, 0.2, 0.28],
    [0.5, 0.3, 0.24],
    [0.6, 0.3, 0.32],
  ]) {
    const s = design({ base, first, layer, marks: both });
    const sum = both.reduce((n, m) => n + depthOf(m, both, groundOf(s, 60)), 0);
    assert.ok(base - sum >= layer - 1e-6, `${base}, ${first}, ${layer}: ${sum}`);
    const { notes } = (await made(s)).built;
    assert.match(notes.map((n) => n.text).join(), /too thin for what is cut in/);
  }
  const depths = (base: number, first: number, layer: number) =>
    both.map((m) => depthOf(m, both, groundOf(design({ base, first, layer }), 60)));
  // The thickness that a note names is rounded, in inches to 0.022 for 0.56 mm.
  assert.ok(depths(0.022 * 25.4, 0.2, 0.18).every((d) => d > 0));
  // Where the back is left out, the front has the base for itself.
  const [back, before] = depths(0.5, 0.3, 0.24);
  assert.equal(back, 0);
  near(before, 0.24, 1e-9);
  const over = (await made({ marks: [mark({}), mark({})] })).built;
  assert.match(over.notes.map((n) => n.text).join(), /covered by another/);
});

test("the slot of a stand takes what is raised on the relief, not on the frame", async () => {
  const foot = async (part: Partial<Design>) =>
    (await made({ stand: true, depth: 0.4, ...part })).built.pieces.find((p) => p.name === "Stand")
      ?.size[0] ?? 0;
  const marks = [front({ look: "raised", text: "HHHHH", y: 0, depth: 3, size: 8 })];
  near((await foot({ marks })) - (await foot({})), 3, 0.1);
  const beside = [front({ look: "raised", text: "I", x: 0.02, y: 0, depth: 3, size: 5 })];
  near(await foot({ marks: beside }), await foot({}), 0.01);
  const frame = { frame: "flat", frameHeight: 9, frameWidth: 6 } as const;
  near(await foot({ ...frame, marks }), await foot(frame), 0.01);
});

const stand = (built: Built) => {
  const found = built.pieces.find((p) => p.name === "Stand");
  assert.ok(found);
  return found;
};
/** The volume of each filament of the stand; it has to be closed. */
const ofStand = (built: Built): Map<number, number> =>
  volumes({ ...built, pieces: [stand(built)] });

test("the stand has a filament of its own, also that of a ball, but not where it is changed by hand", async () => {
  for (const s of [{}, { ball: true }, { style: "lithophane" }] as Partial<Design>[]) {
    const plain = (await made({ ...s, stand: true })).built;
    const own = (await made({ ...s, stand: true, standFilament: 2 })).built;
    assert.deepEqual([...ofStand(own).keys()], [2], JSON.stringify(s));
    near(all(own), all(plain), 1e-3);
    assert.deepEqual(stand(own).size, stand(plain).size);
  }
  const byHand = { style: "bands", change: "hand", stand: true, standFilament: 2 } as const;
  const { built } = await made(byHand);
  const without = (await made({ ...byHand, standFilament: -1 })).built;
  assert.deepEqual([...ofStand(built).keys()], [...ofStand(without).keys()]);
});

test("texts on the stand are on a slope in front, which it only has for them", async () => {
  const on = (part: Partial<Mark>) => mark({ side: "stand", text: "HI", size: 8, ...part });
  const foot = async (marks: Mark[], s: Partial<Design> = {}) =>
    (await made({ stand: true, marks, ...s })).built;
  const plain = await foot([]);
  assert.equal(stand(plain).slope, undefined);
  // Flush, the stand is whole: what all others are measured by.
  const flush = await foot([on({ filament: 2 })]);
  const whole = all({ ...flush, pieces: [stand(flush)] });
  const letters = ofStand(flush).get(2) ?? 0;
  assert.ok(letters > 5, `${letters} mm³`);
  const engraved = ofStand(await foot([on({})])).get(0) ?? 0;
  near(whole - engraved, letters, 0.05, "engraved");
  const raised = ofStand(await foot([on({ look: "raised" })])).get(0) ?? 0;
  near(raised - whole, letters, 0.05, "raised");
  const own = ofStand(await foot([on({ look: "raised", filament: 2 })]));
  near(own.get(2) ?? 0, letters, letters * 0.15, "raised of its own");
  // Nothing of the relief changes, and where nothing can be on the relief, the stand still takes it.
  const relief = (built: Built) => all({ ...built, pieces: [built.pieces[0]] });
  near(relief(flush), relief(plain), 1e-6);
  const light = await foot([on({ filament: 2 })], { style: "lithophane" });
  assert.ok((ofStand(light).get(2) ?? 0) > 5);
  // Without a stand, or with one that is round, it is left out.
  for (const s of [{ stand: false }, { ball: true }, { bend: 90 }] as Partial<Design>[])
    assert.equal(volumes(await foot([on({ filament: 2 })], s)).get(2), undefined);
});

test("the slope of the stand is where its letters are seen, upright and from the left", async () => {
  const spread = async (part: Partial<Mark>) => {
    const { built } = await made({
      ...{ stand: true, standFilament: 1 },
      marks: [mark({ side: "stand", text: "I", size: 5, look: "raised", filament: 2, ...part })],
    });
    const { slope, pose, parts } = stand(built);
    assert.ok(slope && pose);
    const at = parts.find((p) => built.slots[p.slot].filament === 2)?.positions ?? [];
    // Each point in the whole, and then along, up and out of the slope.
    const ends = [0, 1, 2].map(() => [Infinity, -Infinity]);
    for (let i = 0; i < at.length; i += 3) {
      const p = [0, 1, 2].map(
        (a) => pose[a] * at[i] + pose[4 + a] * at[i + 1] + pose[8 + a] * at[i + 2] + pose[12 + a],
      );
      for (const c of [0, 1, 2]) {
        const v = [0, 1, 2].reduce((n, a) => n + (p[a] - slope[12 + a]) * slope[c * 4 + a], 0);
        ends[c] = [Math.min(ends[c][0], v), Math.max(ends[c][1], v)];
      }
    }
    return ends;
  };
  const [across, up, out] = await spread({ x: 0.2, y: 0.5, depth: 1 });
  // A stand for 80 mm is 40 wide, its slope about 20 high.
  const wide = Math.max(30, design().width / 2);
  near((across[0] + across[1]) / 2, wide * 0.2, 0.1);
  near((up[0] + up[1]) / 2, 10.1, 0.1);
  near(up[1] - up[0], 5, 0.1);
  near(out[0], 0, 0.06);
  near(out[1], 1, 0.01);
  const engraved = await spread({ look: "engraved", depth: 5 });
  near(engraved[2][0], -2, 0.01, "never through to the slot or the bed");
});

test("what is level has one height, whatever is below it, and leaves no gap", async () => {
  const level = front({ look: "level", text: "HHH", size: 14, filament: 2, depth: 0.6 });
  const wavy: Partial<Design> = { base: 2, depth: 6, first: 0.2, layer: 0.2 };
  const plain = (await made(wavy)).built;
  const { built } = await made({ ...wavy, marks: [level] });
  const own = built.pieces[0].parts.find((p) => built.slots[p.slot].filament === 2);
  assert.ok(own);
  const top = built.tops?.get(0) ?? 0;
  const highest = own.positions.reduce((n, v, i) => (i % 3 === 2 ? Math.max(n, v) : n), 0);
  near(highest, top, 1e-3);
  // All that looks up is at that height: the sum of it is as large as the letters are from above.
  const faces = { up: 0, other: 0 };
  const at = (n: number) => [0, 1, 2].map((a) => own.positions[own.triangles[n] * 3 + a]);
  for (let i = 0; i < own.triangles.length; i += 3) {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
    const turn = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    if (turn < 1e-6) continue;
    faces[[a, b, c].every((p) => Math.abs(p[2] - top) < 2e-3) ? "up" : "other"] += turn;
  }
  assert.ok(faces.up > 50, `${faces.up} mm²`);
  near(faces.other, 0, 0.05, "slopes that look up");
  // The relief is as before, and what follows it has less to fill.
  near(volumes(built).get(0) ?? 0, all(plain), 0.5);
  const following = (await made({ ...wavy, marks: [{ ...level, look: "raised" }] })).built;
  assert.ok((volumes(built).get(2) ?? 0) > (volumes(following).get(2) ?? 0) * 1.3);
  // In the filament of what is below it there is as much of it, in one or in several colours.
  for (const style of ["one", "areas", "bands", "layers"] as const) {
    const s: Partial<Design> = { ...wavy, style, fineness: 1.2 };
    const without = all((await made(s)).built);
    const filled = all((await made({ ...s, marks: [level] })).built) - without;
    const same = all((await made({ ...s, marks: [{ ...level, filament: -1 }] })).built) - without;
    assert.ok(filled > 50, `${style}: ${filled}`);
    near(same, filled, filled * 0.02, style);
  }
  // In tiles it has the same height in all of them.
  const tiles = { split: "own", across: 2, down: 1, joint: "none" } as const;
  const split = (await made({ ...wavy, ...tiles, marks: [level] })).built;
  const ends = split.pieces.flatMap((p) =>
    p.parts
      .filter((part) => split.slots[part.slot].filament === 2)
      .map((part) => part.positions.reduce((n, v, i) => (i % 3 === 2 ? Math.max(n, v) : n), 0)),
  );
  assert.equal(ends.length, 2);
  for (const end of ends) near(end, top, 1e-3);
});

test("the highest place below an outline is found, also below one thinner than a point", () => {
  const g = { width: 10, height: 10, at: new Float32Array(100).fill(1) };
  g.at[3 * 10 + 4] = 5;
  // A point is 2 mm wide; that one lies at 9, 13 from the lower left.
  const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  assert.equal(highestUnder(g, 2, [box(2, 2, 18, 18)]), 5);
  assert.equal(highestUnder(g, 2, [box(2, 2, 18, 9)]), 1);
  // Not within a hole.
  assert.equal(highestUnder(g, 2, [box(0, 0, 20, 20), box(4, 8, 14, 18)]), 1);
  assert.ok(highestUnder(g, 2, [box(8.9, 12.9, 9.1, 13.1)]) > 4.5);
});

test("a stand holds what is tall, also where its edge is thinner than the slot", async () => {
  for (const part of [
    { width: 60 },
    { width: 192, depth: 11, base: 2 },
    { width: 192, depth: 11, base: 2, frame: "bevel", frameWidth: 6, frameHeight: 7 },
    { width: 300, depth: 5 },
  ] as const) {
    const { built, s } = await made({ split: "none", stand: true, ...part });
    const { parts, size } = stand(built);
    const [long] = size;
    const points: [number, number][] = [];
    for (const { positions } of parts)
      for (let i = 0; i < positions.length; i += 3) points.push([positions[i], positions[i + 2]]);
    // As far back as it goes: its front edge at the front of the slot, its back against the highest
    // place behind it.
    const top = Math.max(...points.map(([, z]) => z));
    // The front of the slot may be as high: what is behind it ends farthest back.
    const level = points.filter(([, z]) => z > top - 0.01).map(([x]) => Math.round(x * 100) / 100);
    const restX = [...new Set(level)].sort((a, b) => b - a)[1];
    const [dx, dz] = [restX - 10, top - 5];
    const turn = Math.atan2(dx, dz) - Math.asin(s.base / Math.hypot(dx, dz));
    const tall = built.pieces[0].size[1];
    const middle = 10 + s.base * Math.cos(turn) + (tall / 2) * Math.sin(turn);
    assert.ok(middle < long - 0.03 * tall, `${JSON.stringify(part)}: ${middle} of ${long}`);
    assert.ok(turn < 0.6, String(turn));
  }
});

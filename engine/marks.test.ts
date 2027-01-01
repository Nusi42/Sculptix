import assert from "node:assert/strict";
import { test } from "node:test";
import { groundOf, type Built } from "./build.ts";
import { readDesign, type Design } from "./design.ts";
import { artOf, depthOf, NEW_MARK, placeOfMark, readMark, type Mark } from "./marks.ts";
import { design, made, volumeOf } from "./testing.ts";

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
      out.set(filament, (out.get(filament) ?? 0) + volumeOf(part));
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
        if (positions[i] > x0 && positions[i] < x1 && Math.abs(positions[i + 2] - 0.6) < 0.01)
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
  near(depthOf(deep, [deep], groundOf(s)), 1.2, 1e-9);
  const front = mark({ side: "front", depth: 5 });
  // Both together leave something between them.
  const both = [deep, front];
  const sum = both.reduce((n, m) => n + depthOf(m, both, groundOf(s)), 0);
  assert.ok(sum <= 1.2 + 1e-9, String(sum));
  near(depthOf(mark({ side: "front", look: "raised", depth: 0.5 }), [], groundOf(s)), 0.48, 1e-9);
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

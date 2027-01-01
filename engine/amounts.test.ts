import assert from "node:assert/strict";
import { test } from "node:test";
import { changesIn, takenBy } from "./amounts.ts";
import type { Design } from "./design.ts";
import { SETS } from "./filaments.ts";
import { platesOf } from "./plates.ts";
import { made } from "./testing.ts";

const taken = async (part: Partial<Design>, copies = 1) => {
  const { built, s } = await made(part);
  const solid = built.pieces.flatMap((p) => p.parts.map((x) => x.volume * p.count));
  return {
    ...takenBy(built, s, copies, copies),
    solid: (solid.reduce((a, b) => a + b, 0) / 1000) * 1.24,
  };
};

test("a thick print is mostly infill, but light and mixed colours need it solid", async () => {
  const thick = await taken({ base: 12 });
  assert.ok(thick.all.weight < thick.solid * 0.6, `${thick.all.weight} of ${thick.solid}`);
  const lit = await taken({ style: "lithophane", base: 0.8, depth: 2.4 });
  assert.ok(Math.abs(lit.all.weight - lit.solid) < 0.01);
});

test("copies count, and the filaments add up to the whole", async () => {
  const part: Partial<Design> = {
    style: "areas",
    filaments: [...SETS["Red, yellow, blue, white"]],
  };
  const [one, three] = [await taken(part), await taken(part, 3)];
  assert.ok(one.slots.length > 1);
  const sum = one.slots.reduce((a, b) => a + b.weight, 0);
  assert.ok(Math.abs(sum - one.all.weight) < 0.01);
  assert.ok(Math.abs(three.all.weight - 3 * one.all.weight) < 0.01);
  assert.ok(Math.abs(three.all.time - 3 * one.all.time) < 0.01);
});

test("one nozzle changes the filament once a plate, however many copies share it", async () => {
  const times = async (part: Partial<Design>) => {
    const { built, s } = await made(part);
    return changesIn(built, platesOf(built.pieces, s), s);
  };
  const areas: Partial<Design> = {
    style: "areas",
    filaments: [...SETS["Red, yellow, blue, white"]],
  };
  const one = await times(areas);
  assert.ok(one > 0);
  assert.equal(await times({ ...areas, copies: 2 }), one);
  assert.equal(await times({ ...areas, copies: 2, apart: true }), 2 * one);
  assert.equal(await times({}), 0);
  // By hand it is once for each change that the print is high enough for, and on every plate.
  const byHand = {
    ...{ ...areas, style: "bands", change: "hand", autoBands: false },
    bands: [0, 8, 14, 1500].map((from, filament) => ({ filament, from })),
  } satisfies Partial<Design>;
  assert.equal(await times(byHand), 2);
  assert.equal(await times({ ...byHand, copies: 2, apart: true }), 4);
});

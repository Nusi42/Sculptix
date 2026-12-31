import assert from "node:assert/strict";
import { test } from "node:test";
import { takenBy } from "./amounts.ts";
import type { Design } from "./design.ts";
import { SETS } from "./filaments.ts";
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

// A puzzle: pieces that fit into each other and into their tray.
import assert from "node:assert/strict";
import { test } from "node:test";
import { knobOf } from "./cuts.ts";
import { made } from "./testing.ts";
import { closedVolume } from "../kit/testing/solids.ts";

const PUZZLE = { split: "own", across: 2, down: 2, joint: "puzzle", play: 0.2 } as const;

test("the pieces of a puzzle have knobs and fill the picture but for the clearance", async () => {
  const whole = (await made({ split: "none" })).built.pieces[0];
  const { built } = await made(PUZZLE);
  assert.deepEqual(built.tiles, { joint: "puzzle", numbered: true });
  const pieces = built.pieces.filter((p) => p.name.startsWith("Relief"));
  assert.equal(pieces.length, 4);
  const volume = (list: typeof pieces) =>
    list.reduce((sum, p) => sum + p.parts.reduce((n, part) => n + closedVolume(part), 0), 0);
  const share = volume(pieces) / volume([whole]);
  assert.ok(share < 1 && share > 0.95, String(share));
  // A knob makes a piece wider than its share of the 80 × 60 mm.
  const { long } = knobOf(30);
  assert.ok(pieces.some((p) => p.size[0] > 40 + long - 1));
});

test("the tray holds all of the pieces", async () => {
  const { built } = await made({ ...PUZZLE, tray: true });
  const tray = built.pieces.find((p) => p.name === "Tray");
  assert.ok(tray);
  assert.ok(Math.abs(tray.size[0] - 87) < 0.1 && Math.abs(tray.size[1] - 67) < 0.1);
  const [part] = tray.parts;
  const floor = 87 * 67 * 1.2;
  assert.ok(closedVolume(part) > floor * 0.98 && closedVolume(part) < floor * 1.6);
  const keys = await made({ ...PUZZLE, joint: "keys", tray: true });
  assert.ok(keys.built.pieces.every((p) => p.name !== "Tray"));
});

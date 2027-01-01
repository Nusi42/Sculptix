// What a change of the filaments does to designs, over all that were ever saved.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULTS, holder } from "../engine/design.ts";
import { SETS } from "../engine/filaments.ts";
import { projectFile } from "../engine/project.ts";
import { design } from "../engine/testing.ts";
import { filamentFaults } from "../kit/testing/filaments.ts";
import { inOne, removed } from "../kit/work/filaments.ts";

const FOUR = SETS["Cyan, magenta, yellow, white"];

test("every use of a filament follows when one goes or all go into one", async () => {
  const files = readdirSync("tests/saved").filter((name) => name.endsWith(".sculptix"));
  assert.ok(files.length > 3);
  const saved = await Promise.all(
    files.map((name) =>
      projectFile("0.0.0").read(new Uint8Array(readFileSync(`tests/saved/${name}`))),
    ),
  );
  const designs = [DEFAULTS, ...saved.map((p) => p.design)];
  assert.deepEqual(filamentFaults(holder, designs, SETS["Earth and stone"]), []);
});

test("changes of a filament that is gone go with it, and the best are found where none is left", () => {
  const bands = [0, 1, 0, 2].map((filament, i) => ({ filament, from: i * 5 }));
  const s = design({ filaments: [...FOUR], style: "bands", autoBands: false, bands });
  assert.deepEqual(removed(holder, s, 1).bands, [
    { filament: 0, from: 0 },
    { filament: 1, from: 15 },
  ]);
  const one = design({ ...s, filaments: FOUR.slice(0, 2), bands: [{ filament: 1, from: 0 }] });
  const left = removed(holder, one, 1);
  assert.deepEqual([left.bands, left.autoBands], [[], true]);
});

test("all in one filament keeps the list, and a lithophane its heights", () => {
  const s = design({ filaments: [...FOUR], style: "lithophane", base: 0.8, frameFilament: 2 });
  const { style, base, frameFilament, filaments } = inOne(holder, s);
  assert.deepEqual([style, base, frameFilament, filaments.length], ["lithophane", 0.8, -1, 4]);
  assert.equal(inOne(holder, design({ ...s, style: "areas" })).style, "one");
});

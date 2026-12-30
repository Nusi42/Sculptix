// Every text the page can show, found in the code: what goes through `t`, the
// notes of the engine, and what it says when something goes wrong.
import { readdirSync, readFileSync } from "node:fs";
import { SETS } from "../engine/filaments.ts";
import { textsIn } from "../kit/testing/words.ts";

const NOTE = /\bnote\(\s*("(?:[^"\\]|\\.)*")/g;

/** The notes of the engine, which knows nothing of `t`. */
const notes = (): string[] =>
  readdirSync("engine")
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .flatMap((f) => [...readFileSync(`engine/${f}`, "utf8").matchAll(NOTE)])
    .map(([, text]) => JSON.parse(text) as string);

export function allTexts(): string[] {
  const filaments = Object.entries(SETS).flatMap(([name, set]) => [
    name,
    ...set.map((f) => f.name),
  ]);
  // The parts, as app/guide.ts takes their names apart.
  const parts = ["Relief", "Stand", "Upper half", "Lower half", "Pin", "Test card"];
  return [...new Set([...textsIn(["app", "engine"]), ...notes(), ...filaments, ...parts])].sort();
}

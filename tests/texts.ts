// Every text the page can show, found in the code: what goes through `t`, the
// notes of the engine, and what it says when something goes wrong.
import { SETS } from "../engine/filaments.ts";
import { textsIn } from "../kit/testing/words.ts";

export function allTexts(): string[] {
  const filaments = Object.entries(SETS).flatMap(([name, set]) => [
    name,
    ...set.map((f) => f.name),
  ]);
  // The parts, as app/guide.ts takes their names apart.
  const parts = ["Relief", "Stand", "Upper half", "Lower half", "Pin", "Tray", "Test card"];
  return [
    ...new Set([...textsIn(["app", "engine"], { calls: ["note"] }), ...filaments, ...parts]),
  ].sort();
}

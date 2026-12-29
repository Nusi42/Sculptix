// Every text the page can show, found in the code: what goes through `t`, the
// notes of the engine, and what it says when something goes wrong.
import { readdirSync, readFileSync } from "node:fs";
import { MESSAGES } from "../kit/messages.ts";
import { SETS } from "../engine/filaments.ts";

const STRING = String.raw`"((?:[^"\\]|\\.)*)"`;

function sources(folder: string): string[] {
  const at = new URL(`../${folder}/`, import.meta.url);
  return readdirSync(at)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "testing.ts")
    .map((f) => readFileSync(new URL(f, at), "utf8"));
}
const all = (code: string, pattern: RegExp) =>
  [...code.matchAll(pattern)].map((m) => JSON.parse(`"${m[1]}"`) as string);

export function allTexts(): string[] {
  const out = new Set<string>();
  for (const code of sources("app")) {
    for (const s of all(code, new RegExp(String.raw`\bt\(\s*${STRING}`, "g"))) out.add(s);
    for (const s of all(code, new RegExp(String.raw`new Error\(\s*${STRING}`, "g")))
      // The others are for whoever reads the code.
      if (/^[A-Z]/.test(s)) out.add(s);
  }
  for (const code of sources("engine")) {
    for (const s of all(code, new RegExp(String.raw`\bnote\(\s*${STRING}`, "g"))) out.add(s);
    for (const s of all(code, new RegExp(String.raw`new Error\(\s*${STRING}`, "g")))
      if (/^[A-Z]/.test(s)) out.add(s);
  }
  // Of the kit only what the page uses.
  for (const s of MESSAGES.zip) out.add(s);
  for (const [name, filaments] of Object.entries(SETS)) {
    out.add(name);
    for (const f of filaments) out.add(f.name);
  }
  // The parts, as app/guide.ts takes their names apart.
  for (const s of ["Relief", "Stand", "Test card"]) out.add(s);
  out.delete("test");
  return [...out].sort();
}

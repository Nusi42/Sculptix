// For the tests of an app: whether its languages have every text, with its values.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES } from "../ui/lang.ts";

const values = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
const wordsOf = (file: string) =>
  existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};

/**
 * What is wrong with the translations in a folder, a line each: a language or a text
 * that is missing, one nobody needs, lost values, and short texts that get too long.
 * Texts the kit has in its own words need none, but may have one.
 */
export function wordFaults(texts: readonly string[], folder: string): string[] {
  const codes = LANGUAGES.map(([code]) => code).filter((code) => code !== "en");
  const known = new Set(texts);
  const out = readdirSync(folder)
    .filter((f) => !codes.some((code) => f === `${code}.json`))
    .map((f) => `${f} is of no language of the list`);
  for (const code of codes) {
    const own = wordsOf(join(folder, `${code}.json`));
    const kit = wordsOf(join(import.meta.dirname, "..", "words", `${code}.json`));
    for (const text of known)
      if (!own[text]?.trim() && !kit[text]?.trim()) out.push(`${code}: missing: ${text}`);
    for (const [from, to] of Object.entries(own)) {
      if (!known.has(from)) out.push(`${code}: not needed: ${from}`);
      if (values(to) !== values(from)) out.push(`${code}: other values: ${from}`);
      // A button or a label has to fit; explanations have room.
      if (from.length < 30 && !from.includes("{") && to.length > from.length + 32)
        out.push(`${code}: too long: ${from}`);
    }
  }
  return out;
}

/**
 * The texts in the code of some folders that a user reads: what goes through `t`, and
 * errors that begin with a capital; the others are for whoever reads the code.
 */
export function textsIn(folders: readonly string[]): string[] {
  const out = new Set<string>();
  for (const folder of folders)
    for (const file of readdirSync(folder, { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
      const code = readFileSync(join(folder, file), "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
      for (const [, call, text] of code.matchAll(/\b(t|new Error)\(\s*("(?:[^"\\\n]|\\.)*")/g)) {
        const said = JSON.parse(text ?? '""') as string;
        if (call === "t" || /^\p{Lu}/u.test(said)) out.add(said);
      }
    }
  return [...out];
}

// The languages: every text is translated, with its values, and none is forgotten.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { LANGUAGES } from "../kit/ui/lang.ts";
import { allTexts } from "./texts.ts";

const texts = allTexts();
const folder = new URL("../app/lang/", import.meta.url);
const files = readdirSync(folder);

test("there is a file for every language of the list", () => {
  assert.deepEqual(
    files.sort(),
    LANGUAGES.map(([code]) => code)
      .filter((c) => c !== "en")
      .map((c) => `${c}.json`)
      .sort(),
  );
});

const values = (s: string) => (s.match(/\{\d\}/g) ?? []).sort();
for (const file of files)
  test(`${file} translates every text and no other`, () => {
    const words = JSON.parse(readFileSync(new URL(file, folder), "utf8")) as Record<string, string>;
    assert.deepEqual(
      texts.filter((s) => !words[s]?.trim()),
      [],
      "missing",
    );
    assert.deepEqual(
      Object.keys(words).filter((s) => !texts.includes(s)),
      [],
      "not needed",
    );
    for (const [from, to] of Object.entries(words)) {
      assert.deepEqual(values(to), values(from), from);
      // A button or a label has to fit; explanations have room.
      if (from.length < 30 && !from.includes("{"))
        assert.ok(to.length <= from.length + 32, `${from}: ${to}`);
    }
  });

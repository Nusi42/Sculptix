// The languages: every text is translated, with its values, and none is forgotten.
import assert from "node:assert/strict";
import { test } from "node:test";
import { wordFaults } from "../kit/testing/words.ts";
import { allTexts } from "./texts.ts";

test("every text is translated into every language, and nothing else", () => {
  assert.deepEqual(wordFaults(allTexts(), "app/lang"), []);
});

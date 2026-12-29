// The private-data guard on made-up patterns only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COMMIT_IDENTITY, CREATOR, WEBSITE } from "../lib/identity.mjs";
import { findPrivate, parsePatterns } from "../lib/private-patterns.mjs";

const sets = [
  parsePatterns("# a note\n\\bsecretword\\b\n(?-i:(?<![\\w/-])Zorbo(?![\\w-]))\n", "x/p.txt"),
];

test("a pattern is found, named by file and line, never by value", () => {
  assert.deepEqual(findPrivate("ok\nsee SecretWord here", sets, "a.md"), [
    "a.md:2:5: private pattern x/p.txt:2",
  ]);
});

test("a case-sensitive pattern keeps its case and skips path segments", () => {
  assert.equal(findPrivate("zorbo", sets, "a").length, 0);
  assert.equal(findPrivate("Shader/Zorbo/Steam", sets, "a").length, 0);
  assert.equal(findPrivate("a Zorbo b", sets, "a").length, 1);
});

test("the creator's name is allowed in its public spelling only", () => {
  const plain = CREATOR.slice(0, -1);
  const name = [parsePatterns(`\\b${plain}`, "x/p.txt")];
  assert.equal(findPrivate(`Made by ${CREATOR}`, name, "a").length, 0);
  for (const other of [plain, `${plain}42`, CREATOR.toLowerCase()])
    assert.equal(findPrivate(`Made by ${other}`, name, "a").length, 1);
});

test("the page names its creator in the spelling that is allowed", () => {
  const page = readFileSync(new URL("../../app/main.ts", import.meta.url), "utf8");
  assert.ok(page.includes(`const CREATOR = "${CREATOR}";`));
});

test("the website's address is allowed, no other with the login", () => {
  const login = [parsePatterns(`\\b${COMMIT_IDENTITY.name}\\b`, "x/p.txt")];
  assert.equal(findPrivate(`Open <${WEBSITE}>`, login, "a").length, 0);
  assert.equal(findPrivate(WEBSITE.replace("Sculptix", "other"), login, "a").length, 1);
});

test("a login is allowed in its GitHub forms only", () => {
  const login = [parsePatterns("\\bsomeone\\b", "x/p.txt")];
  assert.equal(findPrivate("someone <1+someone@users.noreply.github.com>", login, "a").length, 0);
  assert.equal(findPrivate("https://github.com/someone/repo", login, "a").length, 0);
  assert.equal(findPrivate("https://someone.example.com/", login, "a").length, 1);
  assert.equal(findPrivate("by someone", login, "a").length, 1);
});

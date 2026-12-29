// Secrets by their shape. The examples are put together here, so that this
// file holds none itself.
import assert from "node:assert/strict";
import test from "node:test";
import { findSecrets } from "../lib/secrets.mjs";

const examples = {
  "private key": `-----BEGIN OPENSSH ${"PRIVATE"} KEY-----`,
  "GitHub token": `token = ghp${"_"}${"a1".repeat(18)}`,
  "npm token": `npm${"_"}${"b2".repeat(18)}`,
  "API key": `sk${"-"}ant-api03-${"c3".repeat(20)}`,
  "AWS access key": `AKIA${"D4".repeat(8)}`,
  "password in a URL": `https:/${"/me"}:word@example.com/`,
};

test("each kind is found and named by place and kind, never by value", () => {
  for (const [kind, text] of Object.entries(examples)) {
    assert.deepEqual(findSecrets(`fine\n${text}`, "a.md"), [`a.md:2: a ${kind}`]);
  }
});

test("ordinary text holds none", () => {
  const text = "https://example.com:8080/a@b sk-short task-list_with-many-words-in-it npm_config";
  assert.deepEqual(findSecrets(text, "a.md"), []);
});

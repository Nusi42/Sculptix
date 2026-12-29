// The content guard (scripts/check-clean.mjs) as the hooks run it: in a work
// folder, with made-up patterns only.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { LOCAL_ENV, ROLE_KEY } from "../lib/checkout-role.mjs";
import { COMMIT_IDENTITY } from "../lib/identity.mjs";
import { PATTERNS_ENV } from "../lib/private-patterns.mjs";

const SCRIPT = path.join(import.meta.dirname, "..", "check-clean.mjs");
const PUBLIC = [
  "-c",
  `user.name=${COMMIT_IDENTITY.name}`,
  "-c",
  `user.email=${COMMIT_IDENTITY.email}`,
];
const OTHER = ["-c", "user.name=Sam", "-c", "user.email=sam@example.net"];
let base = "";
let work = "";
let patterns = "";

const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
const run = (dir, file, args, input = "", env = {}) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dir,
    input,
    encoding: "utf8",
    env: { ...process.env, [PATTERNS_ENV]: file, ...env },
  });
  return { status: r.status, text: r.stdout + r.stderr };
};
const commit = (who, name, text, message) => {
  fs.writeFileSync(path.join(work, name), text);
  git(work, "add", "-A");
  git(work, ...who, "commit", "-q", "-m", message);
  return `refs/heads/main ${git(work, "rev-parse", "HEAD")} refs/heads/main ${git(work, "rev-parse", "HEAD~1")}\n`;
};

before(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "Sculptix-clean-"));
  patterns = path.join(base, "patterns.txt");
  fs.writeFileSync(patterns, "\\bsecretword\\b\n");
  const master = path.join(base, "master");
  fs.mkdirSync(master);
  git(master, "init", "-q", "-b", "main");
  git(master, ...PUBLIC, "commit", "-q", "--allow-empty", "-m", "chore: start");
  fs.writeFileSync(path.join(master, LOCAL_ENV), `${ROLE_KEY}=master\n`);
  work = path.join(base, "work");
  git(base, "clone", "-q", master, work);
});
after(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

test("without a pattern file a work folder fails and a plain clone passes", () => {
  const none = path.join(base, "none.txt");
  assert.equal(run(work, none, ["--all"]).status, 1);
  const plain = path.join(base, "plain");
  fs.mkdirSync(plain);
  git(plain, "init", "-q");
  assert.equal(run(plain, none, ["--all"]).status, 0);
});

test("a commit in a work folder carries the public identity", () => {
  const message = path.join(base, "message");
  fs.writeFileSync(message, "fix: a thing\n");
  const as = (name, email) => ({
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
  });
  const args = ["--message", message];
  const good = as(COMMIT_IDENTITY.name, COMMIT_IDENTITY.email);
  assert.equal(run(work, patterns, args, "", good).status, 0);
  const bad = run(work, patterns, args, "", as("Sam", "sam@example.net"));
  assert.equal(bad.status, 1);
  assert.match(bad.text, /not the public identity/);
  assert.ok(!bad.text.includes("sam@"), "the identity itself is never printed");
});

test("a push is read commit by commit: what a later commit removed is still found", () => {
  assert.equal(
    run(work, patterns, ["--push"], commit(OTHER, "a.md", "fine\n", "docs: a")).status,
    0,
  );
  const before = git(work, "rev-parse", "HEAD");
  commit(OTHER, "b.md", "the secretword\n", "docs: b");
  commit(OTHER, "b.md", "gone\n", "docs: c");
  const head = git(work, "rev-parse", "HEAD");
  const found = run(
    work,
    patterns,
    ["--push"],
    `refs/heads/main ${head} refs/heads/main ${before}\n`,
  );
  assert.equal(found.status, 1);
  assert.match(found.text, /b\.md \(added lines\)/);
  assert.ok(!found.text.includes("secretword"), "the value is never printed");

  const token = `ghp${"_"}${"a1".repeat(18)}`;
  assert.equal(run(work, patterns, ["--push"], commit(OTHER, "c.md", token, "docs: d")).status, 1);
  assert.equal(
    run(work, patterns, ["--push"], commit(OTHER, "d.md", "x", "docs: secretword")).status,
    1,
  );
});

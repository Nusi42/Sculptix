#!/usr/bin/env node
// Refuses a commit or a push that would put someone else's material, private
// data or a secret into this repository.
//
//   node kit/tools/check-clean.mjs                 the staged files (pre-commit)
//   node kit/tools/check-clean.mjs --all           every file git would see
//   node kit/tools/check-clean.mjs --message <f>   a commit message and the
//                                                commit's identity (commit-msg)
//   node kit/tools/check-clean.mjs --push [--remote <name>]  the commits a push
//       adds: messages, identities, tags, file names and every new version of
//       a file in full (pre-push; reads git's ref lines on stdin)
//
// Rules:
// 1. Only UTF-8 text files of the kinds listed below, plus the README's
//    pictures and the samples of saved files (tests/saved/), which may be a
//    ZIP: each entry is read. In any other encoding a private word would not
//    be found.
// 2. No file over 512 KiB, apart from the lock file; no picture over 4 MiB, no
//    sample that is a ZIP over 64 KiB.
// 3. No match of the private patterns (lib/private-patterns.mjs), in a
//    file's name or text. The patterns live outside the repository; the master
//    and its work folders must have them, a plain clone passes without.
// 4. No secret (lib/secrets.mjs).
// 5. In the master and its work folders, a commit carries the public identity
//    (lib/identity.mjs).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { PUBLIC } from "./lib/identity.mjs";
import {
  findPrivate,
  loadPatterns,
  patternsPaths,
  patternsLabel,
} from "./lib/private-patterns.mjs";
import {
  checkoutRole,
  hasCommit,
  PAGES_BRANCH,
  parsePushLines,
  pushedRange,
  remoteArg,
} from "./lib/push-plan.mjs";
import { MAX_SAMPLE, SAMPLE, wholeZip } from "./lib/saved-sample.mjs";
import { findSecrets } from "./lib/secrets.mjs";

const TEXT =
  /\.(ts|tsx|mjs|js|json|md|html|css|txt|yml|yaml|svg|webmanifest|ps1|gitignore|gitattributes|prettierignore)$/i;
// The README's pictures (npm run readme:media).
const PICTURES = /^docs\/media\/[^/]+\.(png|gif)$/;
const NAMED = new Set(["LICENSE", "package-lock.json", "pre-commit", "commit-msg", "pre-push"]);
const LOCKS = new Set(["package-lock.json"]);
const MAX = 512 * 1024;
const MAX_PICTURE = 4 * 1024 * 1024;

/** git's answer as bytes: a staged file may be larger than node's own limit. */
const gitBytes = (...args) => execFileSync("git", args, { maxBuffer: Infinity });
const git = (...args) => gitBytes(...args).toString("utf8");
const root = git("rev-parse", "--show-toplevel").trim();
const maintainer = checkoutRole(root) !== "plain";

const patterns = loadPatterns();
const problems = [];
if (!patterns) {
  const looked = patternsPaths().map(patternsLabel).join(", ");
  if (maintainer) {
    problems.push(
      `no private-pattern file (${looked}): the master and its work folders need one, ` +
        "outside the repository",
    );
  } else console.warn(`check-clean: no pattern file (${looked}), the private rule is skipped`);
}
const check = (text, where) => {
  if (patterns) problems.push(...findPrivate(text, patterns, where));
  problems.push(...findSecrets(text, where));
};

/** The text of a file; undefined for one that is no UTF-8 text, whose words nobody would find. */
const textOf = (bytes) => {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\0") ? undefined : text;
  } catch {
    return undefined;
  }
};
const isPicture = (bytes) =>
  ["89504e47", "47494638"].includes(bytes.subarray(0, 4).toString("hex"));

/** Searches bytes of any kind for words in every encoding they are likely to have. */
const checkBytes = (bytes, where) => {
  const text = textOf(bytes);
  if (text !== undefined) return check(text, where);
  // UTF-16 begins at an even or at an odd place. Read from a copy: Node 26 breaks its
  // memory when it reads UTF-16 from an odd address.
  const wide = (from) => Buffer.from(bytes.subarray(from)).toString("utf16le");
  const found = [bytes.toString("latin1"), bytes.toString("utf8"), wide(0), wide(1)];
  for (const as of found) check(as, where);
};
/** Checks a sample of a saved file that is no text, and all it holds. */
const checkSample = (bytes, where) => {
  const entries = wholeZip(bytes);
  if (!entries) return problems.push(`${where}: neither text nor a ZIP that can be read in full`);
  if (bytes.length > MAX_SAMPLE)
    problems.push(`${where}: ${bytes.length} bytes, more than ${MAX_SAMPLE}`);
  checkBytes(bytes, where);
  for (const { name, data } of entries) {
    check(name, `${where} (name of an entry)`);
    if (data.subarray(0, 2).toString("latin1") === "PK") checkSample(data, `${where}!${name}`);
    else checkBytes(data, `${where}!${name}`);
  }
};

/** Checks the content of a file, and that it is what its name says. */
const checkContent = (name, bytes, where) => {
  if (PICTURES.test(name)) {
    if (!isPicture(bytes)) problems.push(`${where}: not a picture`);
    return;
  }
  const text = textOf(bytes);
  if (text === undefined && SAMPLE.test(name) && !TEXT.test(name)) checkSample(bytes, where);
  else if (text === undefined) problems.push(`${where}: not UTF-8 text, so it cannot be checked`);
  else check(text, where);
};
const isKnown = (name) =>
  PICTURES.test(name) || SAMPLE.test(name) || TEXT.test(name) || NAMED.has(name.split("/").pop());

/** What an annotated tag says, and who made it; also of a tag that points to a tag. */
function checkTag(sha) {
  for (let at = sha; !/^0+$/.test(at) && git("cat-file", "-t", at).trim() === "tag";) {
    const tag = git("cat-file", "tag", at);
    check(tag, "tag");
    const who = /^tagger (.*>)/m.exec(tag)?.[1];
    if (maintainer && who !== PUBLIC)
      problems.push("tag: the tagger is not the public identity (lib/identity.mjs)");
    at = /^object (\w+)/.exec(tag)?.[1] ?? "0";
  }
}

/** The commits of a push: messages, identities, file names, and every file in full. */
function checkPushed(range, website) {
  const log = git("log", "-z", "--format=%h%n%an <%ae>%n%cn <%ce>%n%B", ...range);
  for (const commit of log.split("\0").filter(Boolean)) {
    const end = commit.indexOf("\n");
    check(commit.slice(end + 1), `${commit.slice(0, end)} message`);
  }
  const names = git("log", "-z", "-m", "--format=", "--name-only", ...range).split("\0");
  for (const name of new Set(names.map((n) => n.trim()).filter(Boolean)))
    check(name, `${name} (file name)`);
  // Read as objects: git leaves out of a patch what it takes for binary.
  const objects = git("rev-list", "--objects", ...range)
    .split("\n")
    .map((line) => [line.slice(0, line.indexOf(" ")), line.slice(line.indexOf(" ") + 1)])
    .filter(([sha, name]) => sha !== "" && name !== "");
  const types = execFileSync("git", ["cat-file", "--batch-check=%(objecttype)"], {
    input: objects.map(([sha]) => `${sha}\n`).join(""),
    maxBuffer: Infinity,
  })
    .toString("utf8")
    .split("\n");
  for (const [i, [sha, name]] of objects.entries()) {
    if (types[i] !== "blob") continue;
    const where = `${name} (${sha.slice(0, 9)}, pushed)`;
    // The website may ship other files; check-shipped.mjs has searched them.
    if (isKnown(name)) checkContent(name, gitBytes("cat-file", "blob", sha), where);
    else if (!website) problems.push(`${where}: not a kind of file this repository holds`);
  }
}

const at = process.argv.indexOf("--message");
if (at > 0) {
  check(readFileSync(process.argv[at + 1], "utf8"), "commit message");
  for (const who of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
    const ident = git("var", who).replace(/>.*$/s, ">");
    check(ident, who);
    if (maintainer && ident !== PUBLIC) {
      problems.push(`${who}: not the public identity (lib/identity.mjs)`);
    }
  }
} else if (process.argv.includes("--push")) {
  const input = readFileSync(0, "utf8");
  for (const ref of parsePushLines(input)) {
    check(`${ref.localRef} ${ref.remoteRef}`, "(ref name)");
    checkTag(ref.localSha);
    const range = pushedRange(ref, (sha) => hasCommit(root, sha), remoteArg(process.argv));
    if (range) checkPushed(range, ref.remoteRef === `refs/heads/${PAGES_BRANCH}`);
  }
} else {
  const all = process.argv.includes("--all");
  // -z: names as they are; git quotes one that is not plain ASCII otherwise.
  const files = (
    all
      ? git("ls-files", "-z", "-co", "--exclude-standard")
      : git("diff", "-z", "--cached", "--name-only", "--diff-filter=ACMR")
  )
    .split("\0")
    // A tracked file deleted from the folder is still listed.
    .filter((f) => f !== "" && (!all || existsSync(f)));
  const read = (f) => (all ? readFileSync(f) : gitBytes("show", `:${f}`));
  for (const file of files) {
    const base = file.split("/").pop();
    check(file, `${file} (file name)`);
    if (!isKnown(file)) {
      problems.push(`${file}: not a kind of file this repository holds`);
      continue;
    }
    const bytes = read(file);
    const max = PICTURES.test(file) ? MAX_PICTURE : MAX;
    if (bytes.length > max && !LOCKS.has(base))
      problems.push(`${file}: ${bytes.length} bytes, more than ${max}`);
    checkContent(file, bytes, file);
  }
}
if (problems.length) {
  console.error(problems.join("\n"));
  console.error(
    `\ncheck-clean: ${problems.length} problem(s), nothing goes on. Remove the value ` +
      "(a finding names its pattern by file and line); never copy it anywhere else.",
  );
  process.exit(1);
}
console.log("check-clean: clean");

#!/usr/bin/env node
// Refuses a commit or a push that would put someone else's material, private
// data or a secret into this repository.
//
//   node scripts/check-clean.mjs                 the staged files (pre-commit)
//   node scripts/check-clean.mjs --all           every file git would see
//   node scripts/check-clean.mjs --message <f>   a commit message and the
//                                                commit's identity (commit-msg)
//   node scripts/check-clean.mjs --push [--remote <name>]  the commits a push
//       adds: messages, identities, added lines and file names (pre-push;
//       reads git's ref lines on stdin)
//
// Rules:
// 1. Only text files of the kinds listed below, plus the README's pictures.
// 2. No file over 512 KiB, apart from the lock file; no picture over 4 MiB.
// 3. No match of the private patterns (scripts/lib/private-patterns.mjs), in a
//    file's name or text. The patterns live outside the repository; the master
//    and its work folders must have them, a plain clone passes without.
// 4. No secret (scripts/lib/secrets.mjs).
// 5. In the master and its work folders, a commit carries the public identity
//    (scripts/lib/identity.mjs).

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { PUBLIC } from "./lib/identity.mjs";
import {
  findPrivate,
  loadPatterns,
  patternsPaths,
  patternsLabel,
} from "./lib/private-patterns.mjs";
import { checkoutRole, parsePushLines, pushedRanges, remoteArg } from "./lib/push-plan.mjs";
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

const at = process.argv.indexOf("--message");
if (at > 0) {
  check(readFileSync(process.argv[at + 1], "utf8"), "commit message");
  for (const who of ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"]) {
    const ident = git("var", who).replace(/>.*$/s, ">");
    check(ident, who);
    if (maintainer && ident !== PUBLIC) {
      problems.push(`${who}: not the public identity (scripts/lib/identity.mjs)`);
    }
  }
} else if (process.argv.includes("--push")) {
  const input = readFileSync(0, "utf8");
  for (const ref of parsePushLines(input)) check(`${ref.localRef} ${ref.remoteRef}`, "(ref name)");
  for (const range of pushedRanges(root, input, remoteArg(process.argv))) {
    // \x01 opens a commit, \x02 ends its message; the patch follows.
    const format = "--format=%x01%h%x00%an <%ae>%n%cn <%ce>%n%B%x02";
    const log = git("log", "-p", "-U0", "--no-color", "--no-ext-diff", format, ...range);
    for (const commit of log.split("\x01").slice(1)) {
      const [head, patch = ""] = commit.split("\x02");
      const [sha, message] = head.split("\0");
      check(message, `${sha} message`);
      for (const file of patch.split(/^diff --git /m).slice(1)) {
        const name = file.slice(0, file.indexOf("\n"));
        check(name, `${sha} (file name)`);
        const added = file.split("\n").filter((l) => l.startsWith("+"));
        check(added.join("\n"), `${sha} ${name.split(" b/").pop()} (added lines)`);
      }
    }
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
    const picture = PICTURES.test(file);
    if (!picture && !TEXT.test(file) && !NAMED.has(base)) {
      problems.push(`${file}: not a kind of file this repository holds`);
      continue;
    }
    const bytes = read(file);
    const max = picture ? MAX_PICTURE : MAX;
    if (bytes.length > max && !LOCKS.has(base))
      problems.push(`${file}: ${bytes.length} bytes, more than ${max}`);
    if (!picture) check(bytes.toString("utf8"), file);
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

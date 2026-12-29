#!/usr/bin/env node
// Version guard: the version lives in package.json, and package-lock.json
// must record the same one. In a program that uses the kit its copy must be as
// it was made, too: a release runs this guard even where it leaves tests out.
//
//   node kit/tools/check-version.mjs   (also `npm run check:version`)
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { faults } from "../sums.mjs";
import { ROOT } from "./lib/config.mjs";

const read = (name) => JSON.parse(readFileSync(join(ROOT, name), "utf8"));
const { version } = read("package.json");
const lock = read("package-lock.json");
const recorded = [lock.version, lock.packages[""].version];

if (!/^\d+\.\d+\.\d+(-dev)?$/.test(version)) {
  console.error(`version guard: package.json has "${version}", not X.Y.Z or X.Y.Z-dev`);
  process.exit(1);
}
if (recorded.some((v) => v !== version)) {
  console.error(`version guard: package.json has ${version}, package-lock.json ${recorded}`);
  process.exit(1);
}
const kit = join(import.meta.dirname, "..");
// The kit's own repository has the files, but no list of them.
if (existsSync(join(ROOT, "kit"))) {
  const wrong = faults(kit);
  if (wrong.length > 0) {
    console.error(`version guard: the copy of the kit was changed:\n  ${wrong.join("\n  ")}`);
    process.exit(1);
  }
}
console.log(`version guard: clean, version ${version}`);

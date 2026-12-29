#!/usr/bin/env node
// Version guard: the version lives in package.json, and package-lock.json
// must record the same one.
//
//   node scripts/check-version.mjs   (also `npm run check:version`)
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (name) => JSON.parse(readFileSync(join(import.meta.dirname, "..", name), "utf8"));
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
console.log(`version guard: clean, version ${version}`);

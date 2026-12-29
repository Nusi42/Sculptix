#!/usr/bin/env node
// Fails when this copy of the kit is not what kit.json says: a change made here
// would be lost with the next copy. Change it in Schichtarbeit and copy it again.
//
//   node kit/check.mjs
//
// It checks whenever it is loaded, never behind an "is this the main module"
// test: one that silently did nothing would let every change through.
import { faults } from "./sums.mjs";

const found = faults(import.meta.dirname);
for (const line of found) console.error(`kit: ${line}`);
if (found.length > 0) {
  console.error("kit: change it in Schichtarbeit, and copy it from there again.");
  process.exitCode = 1;
} else console.log("kit: as it was copied");

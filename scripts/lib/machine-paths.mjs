// The folders of this machine that must never be named in what a release
// ships (scripts/lib/ship-scan.mjs searches for them, docs/releasing.md).
// Read from the live environment, never written down.
import fs from "node:fs";
import os from "node:os";

/** A shorter path (a drive root, a one-letter folder) would match everything. */
export const MIN_PATH_LENGTH = 4;

const trimSeparators = (/** @type {string} */ p) => p.replace(/[\\/]+$/, "");

/**
 * The spellings of one path a tool may have used: as given, its real casing
 * on disk, and both cases of a drive letter.
 *
 * @param {string} p
 * @param {string} [real]
 * @returns {string[]}
 */
export function spellings(p, real) {
  const out = new Set();
  for (const s of [p, real]) {
    if (!s) continue;
    const t = trimSeparators(s);
    out.add(t);
    if (/^[A-Za-z]:/.test(t)) {
      out.add(t[0].toUpperCase() + t.slice(1));
      out.add(t[0].toLowerCase() + t.slice(1));
    }
  }
  return [...out];
}

/**
 * The home folder, the checkout, the temp folder and the cloud-sync folders.
 *
 * @param {{ repoRoot: string, env?: NodeJS.ProcessEnv }} o
 * @returns {{ kind: string, path: string, real?: string }[]}
 */
export function machinePaths({ repoRoot, env = process.env }) {
  const list = [
    ["home", os.homedir()],
    ["checkout", repoRoot],
    ["temp", os.tmpdir()],
    ["cloud-sync", env.OneDrive],
    ["cloud-sync", env.OneDriveConsumer],
    ["cloud-sync", env.OneDriveCommercial],
  ];
  return list.flatMap(([kind, raw]) => {
    const p = trimSeparators(raw ?? "");
    if (p.length < MIN_PATH_LENGTH) return [];
    let real;
    try {
      real = fs.realpathSync.native(p);
    } catch {
      real = undefined;
    }
    return [{ kind, path: p, ...(real && real !== p && { real }) }];
  });
}

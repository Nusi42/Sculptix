// What the tools have to know about the repository they lie in, from the file
// kit.config.json in its root:
//
//   name     as people write it, "KrimsKramsBoxMaker"
//   id       small letters and digits: the name of its settings and of its
//            folder of private patterns, ~/.config/<id>/
//   website  its public address, if it has one
//
// Without a valid file every tool fails. One that went on without it would
// take the master for a plain clone, where less is checked.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The root of the repository: the tools lie in kit/tools/lib, in the kit itself in src/tools/lib. */
export const ROOT = join(import.meta.dirname, "..", "..", "..");
export const CONFIG_FILE = "kit.config.json";

/**
 * @param {string} text
 * @returns {{ name: string, id: string, website?: string }}
 */
export function parseConfig(text) {
  const { name, id, website } = JSON.parse(text);
  const bad = (what) => new Error(`${CONFIG_FILE}: ${what}`);
  if (typeof name !== "string" || name.trim() === "") throw bad('"name" is missing');
  if (typeof id !== "string" || !/^[a-z][a-z0-9]*$/.test(id))
    throw bad('"id" has to be small letters and digits');
  // It is let through by the private-data guard, so it must be no more than an address.
  if (website !== undefined && !/^https:\/\/[\w.-]+\/[\w./-]*$/.test(website))
    throw bad('"website" is not an https address with a path');
  return { name, id, ...(website !== undefined && { website }) };
}

export const CONFIG = Object.freeze(parseConfig(readFileSync(join(ROOT, CONFIG_FILE), "utf8")));

/** The name of a setting of this repository in the environment: `<ID>_<NAME>`. */
export const setting = (name) => `${CONFIG.id.toUpperCase()}_${name}`;

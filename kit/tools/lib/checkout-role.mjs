// Which checkout this is: the master, a work folder of the master, or a plain
// clone (kit/docs/contributing.md, "Checkouts and pushes"). The role is explicit
// configuration, never a path test: `<ID>_CHECKOUT_ROLE=master` (kit.config.json) in the
// checkout's gitignored `.env.local` (or in the environment, which wins)
// marks the master. A work folder is a checkout whose `origin` is a local
// path to a marked master. Without any configuration a clone is plain.
//
// The CLI is checkout-role.mjs; tests in test/push-plan.test.mjs.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

import { setting } from "./config.mjs";

/** The checkout's local settings file (gitignored, never committed). */
export const LOCAL_ENV = ".env.local";

/** The setting that names the checkout's role. */
export const ROLE_KEY = setting("CHECKOUT_ROLE");

/** The role that makes a checkout the master. */
export const MASTER_ROLE = "master";

/** The tracked git hooks, relative to a checkout's root. */
export const HOOKS_DIR = ".githooks";

/**
 * The checkout's settings: `.env.local` overlaid with `env`.
 *
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Record<string, string | undefined>}
 */
export function localSettings(root, env = process.env) {
  const file = path.join(root, LOCAL_ENV);
  const local = fs.existsSync(file) ? parseEnv(fs.readFileSync(file, "utf8")) : {};
  return { ...local, ...env };
}

/**
 * Whether the checkout at `root` is the master.
 *
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {boolean}
 */
export function isMaster(root, env = process.env) {
  const own = localSettings(root, {});
  // Left from another repository, or from this one under another name: then
  // nobody can say what this checkout is, and guessing "plain" checks less.
  const other = Object.keys(own).find((key) => key.endsWith("_CHECKOUT_ROLE") && key !== ROLE_KEY);
  if (other !== undefined && own[ROLE_KEY] === undefined)
    throw new Error(`${LOCAL_ENV} has ${other}, but this repository's setting is ${ROLE_KEY}`);
  return { ...own, ...env }[ROLE_KEY] === MASTER_ROLE;
}

/**
 * `.env.local` text with the master role set; every other line is kept.
 *
 * @param {string} text the current `.env.local`, empty when there is none
 * @returns {string}
 */
export function markedAsMaster(text) {
  const own = new RegExp(`^\\s*${ROLE_KEY}\\s*=`);
  const kept = text.split(/\r?\n/).filter((line) => line.trim() !== "" && !own.test(line));
  return `${[...kept, `${ROLE_KEY}=${MASTER_ROLE}`].join("\n")}\n`;
}

/**
 * The URL of the checkout's `origin`, or `undefined` when it has none.
 *
 * @param {string} root
 * @returns {string | undefined}
 */
export function originOf(root) {
  try {
    const url = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return url === "" ? undefined : url;
  } catch {
    return undefined;
  }
}

/** The push URL a work folder's `origin` has, so that nothing is pushed into the master. */
export const NO_PUSH = "no-push-pull-from-the-master";

/**
 * Whether the checkout is set up as a work folder, wherever its master is now.
 *
 * @param {string} root
 * @returns {boolean}
 */
export function saysWorkFolder(root) {
  try {
    const url = execFileSync("git", ["config", "remote.origin.pushurl"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return url.trim() === NO_PUSH;
  } catch {
    return false;
  }
}

/**
 * The root of the git checkout that contains `dir`.
 *
 * @param {string} dir
 * @returns {string}
 */
export function checkoutRoot(dir) {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: dir,
    encoding: "utf8",
  }).trim();
}

/**
 * Points the checkout at the tracked hooks (`core.hooksPath`).
 *
 * @param {string} root
 */
export function installHooks(root) {
  execFileSync("git", ["config", "core.hooksPath", HOOKS_DIR], { cwd: root, stdio: "ignore" });
}

/**
 * Marks the checkout at `root` as the master: writes the role into its
 * `.env.local` and turns its hooks on, so its pushes go through the
 * pre-push hook.
 *
 * @param {string} root
 */
export function guardMaster(root) {
  const file = path.join(root, LOCAL_ENV);
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  fs.writeFileSync(file, markedAsMaster(text));
  installHooks(root);
}

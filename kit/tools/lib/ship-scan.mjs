// The release privacy scanner (docs/releasing.md, "The privacy scan"):
// searches shipped files for this machine's own values (the home folder, the
// Windows user name, the checkout, the temp and cloud-sync folders) and for
// the private patterns (lib/private-patterns.mjs).
//
// Every file is read byte for byte and searched as UTF-8 and as UTF-16LE.
// A zip is unpacked (nested too), and so is a base64 `data:` URI.
// Packed files (`*.z`, and as `<script type="text/plain" data-…="name.z">` in the
// page) are unpacked, too. In millions of random letters a short pattern turns
// up by chance, so a file that is byte for byte a public one of the list
// `pinned` in kit.config.json passes unread.
//
// A finding names the file, the byte offset and the KIND of value, never the
// value. The public GitHub account and the creator's public name
// (lib/identity.mjs) are allowed.
//
// Tests: ship-scan.test.mjs.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

import { CONFIG, ROOT } from "./config.mjs";
import { MIN_PATH_LENGTH, spellings } from "./machine-paths.mjs";
import { COMMIT_IDENTITY, CREATOR } from "./identity.mjs";

/**
 * @typedef {{ kind: string, path: string, real?: string }} MachinePath
 * @typedef {{ kind: string, bytes: Buffer, fold: boolean, word: boolean, encoding: string }} Needle
 * @typedef {{ file: string, offset: number, kind: string, encoding: string }} Finding
 */

/** The strings that may ship although they contain a searched value. */
export const ALLOWED = Object.freeze([COMMIT_IDENTITY.email, COMMIT_IDENTITY.name, CREATOR]);

/** The hashes of the public files that need no scan. */
const PINNED = new Set(
  CONFIG.release?.pinned === undefined
    ? []
    : Object.values(
        JSON.parse(fs.readFileSync(path.join(ROOT, CONFIG.release.pinned), "utf8")),
      ).map((m) => m.sha256),
);

/** ASCII lower case of every byte; other bytes stay. */
function foldAscii(/** @type {Buffer} */ buf) {
  const out = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    out[i] = b >= 0x41 && b <= 0x5a ? b | 0x20 : b;
  }
  return out;
}

/**
 * The needles for a set of values: each path in its `\`, `/` and `\\`
 * spellings (folded to lower case: Windows paths are case-blind), each user
 * name as a whole word, as given and in lower case. Every needle exists in
 * UTF-8 and UTF-16LE.
 *
 * @param {{ paths: MachinePath[], userNames: string[] }} values
 * @returns {Needle[]}
 */
export function needles({ paths, userNames }) {
  const out = [];
  const seen = new Set();
  const add = (/** @type {string} */ kind, /** @type {string} */ text, fold, word) => {
    for (const encoding of /** @type {const} */ (["utf8", "utf16le"])) {
      const key = `${encoding}\0${fold}\0${text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind, bytes: Buffer.from(text, encoding), fold, word, encoding });
    }
  };
  for (const p of paths) {
    for (const spelled of spellings(p.path, p.real)) {
      const base = spelled.toLowerCase();
      if (base.length < MIN_PATH_LENGTH) continue;
      const parts = base.split(/[\\/]+/);
      for (const sep of ["\\", "/", "\\\\"]) add(p.kind, parts.join(sep), true, false);
    }
  }
  const allowed = ALLOWED.map((a) => a.toLowerCase());
  for (const name of userNames) {
    if (!name || name.length < 2 || allowed.includes(name.toLowerCase())) continue;
    for (const spelled of new Set([name, name.toLowerCase()]))
      add("user-name", spelled, false, true);
  }
  return out;
}

/**
 * This machine's user names: USERNAME, USER and the home folder's last part.
 *
 * @param {NodeJS.ProcessEnv} env
 * @param {string} [home]
 * @returns {string[]}
 */
export function userNames(env, home) {
  const names = [env.USERNAME, env.USER, home ? path.basename(home) : undefined];
  return [...new Set(names.filter((n) => n !== undefined && n !== ""))];
}

const isWordByte = (/** @type {number|undefined} */ b) =>
  b !== undefined &&
  ((b >= 0x30 && b <= 0x39) || ((b | 0x20) >= 0x61 && (b | 0x20) <= 0x7a) || b === 0x5f);

/** Whether the needle at `at` stands as a whole word in `buf`. */
function wholeWord(/** @type {Buffer} */ buf, at, len, encoding) {
  if (encoding === "utf16le") {
    const before = at >= 2 && buf[at - 1] === 0 ? buf[at - 2] : undefined;
    const after = buf[at + len + 1] === 0 ? buf[at + len] : undefined;
    return !isWordByte(before) && !isWordByte(after);
  }
  return !isWordByte(at > 0 ? buf[at - 1] : undefined) && !isWordByte(buf[at + len]);
}

/**
 * The byte ranges of the allowed strings, in both encodings.
 *
 * @param {Buffer} folded
 * @returns {[number, number][]}
 */
function allowedRanges(folded) {
  const ranges = [];
  for (const text of ALLOWED) {
    for (const encoding of /** @type {const} */ (["utf8", "utf16le"])) {
      const n = Buffer.from(text.toLowerCase(), encoding);
      for (let at = folded.indexOf(n); at !== -1; at = folded.indexOf(n, at + 1)) {
        ranges.push([at, at + n.length]);
      }
    }
  }
  return ranges;
}

/**
 * The findings in one buffer: one per place, the longest (most specific)
 * value winning — a registry path inside the home folder is `registry`.
 *
 * @param {Buffer} buf
 * @param {Needle[]} list
 * @param {{ file: string, line: number, re: RegExp }[]} [patterns] the private patterns
 * @returns {{ offset: number, end: number, kind: string, encoding: string }[]}
 */
export function scanBuffer(buf, list, patterns = []) {
  const folded = foldAscii(buf);
  const hits = [];
  for (const n of list) {
    const hay = n.fold ? folded : buf;
    for (let at = hay.indexOf(n.bytes); at !== -1; at = hay.indexOf(n.bytes, at + 1)) {
      if (n.word && !wholeWord(buf, at, n.bytes.length, n.encoding)) continue;
      hits.push({ offset: at, end: at + n.bytes.length, kind: n.kind, encoding: n.encoding });
    }
  }
  if (patterns.length > 0) {
    // UTF-16LE is decoded from an unpooled copy: Node 26 corrupted its heap
    // decoding a pooled slice (a small base64-decoded data URI) — the
    // process died at exit with 0xC0000374.
    const utf16 = (/** @type {number} */ shift) => {
      const copy = Buffer.alloc(Math.max(0, buf.length - shift));
      buf.copy(copy, 0, shift);
      return copy.toString("utf16le");
    };
    const views = [
      { text: buf.toString("latin1"), scale: 1, shift: 0, encoding: "utf8" },
      { text: utf16(0), scale: 2, shift: 0, encoding: "utf16le" },
      { text: utf16(1), scale: 2, shift: 1, encoding: "utf16le" },
    ];
    for (const p of patterns) {
      const re = new RegExp(p.re.source, "gim");
      for (const v of views) {
        for (const m of v.text.matchAll(re)) {
          if (m[0].length === 0) continue;
          const offset = m.index * v.scale + v.shift;
          hits.push({
            offset,
            end: offset + m[0].length * v.scale,
            kind: `private-pattern ${p.file}:${p.line}`,
            encoding: v.encoding,
          });
        }
      }
    }
  }
  const allowed = allowedRanges(folded);
  const kept = hits.filter((h) => !allowed.some(([a, b]) => a <= h.offset && h.end <= b));
  // Longest first, then drop every hit inside one already kept.
  kept.sort((a, b) => b.end - b.offset - (a.end - a.offset) || a.offset - b.offset);
  const out = [];
  for (const h of kept) {
    if (out.some((o) => o.offset <= h.offset && h.end <= o.end)) continue;
    out.push(h);
  }
  return out.sort((a, b) => a.offset - b.offset);
}

/**
 * The entries of a zip archive, or `undefined` when `buf` is not one. An entry
 * compressed some other way than stored or deflated comes back without data:
 * the caller reports it as unscannable rather than passing it.
 *
 * @param {Buffer} buf
 * @returns {{ name: string, data?: Buffer }[] | undefined}
 */
export function zipEntries(buf) {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return undefined;
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return undefined;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    let data;
    try {
      data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : undefined;
    } catch {
      data = undefined;
    }
    out.push({ name, data });
  }
  return out;
}

/**
 * The base64 `data:` URIs in a buffer, decoded, with their byte offsets.
 *
 * @param {Buffer} buf
 * @returns {{ offset: number, data: Buffer }[]}
 */
export function dataUris(buf) {
  const text = buf.toString("latin1");
  const out = [];
  for (const m of text.matchAll(/data:[\w.+/-]*(?:;[\w=.-]+)*;base64,([A-Za-z0-9+/=]{16,})/g)) {
    out.push({ offset: m.index, data: Buffer.from(m[1], "base64") });
  }
  return out;
}

/**
 * The files packed in a page, and the page without them. A block that is
 * not plain base64 stays in the page and is searched there.
 *
 * @param {Buffer} buf
 * @returns {{ rest: Buffer, blocks: { name: string, data: Buffer }[] }}
 */
export function packedBlocks(buf) {
  const blocks = [];
  let rest = buf;
  const START = Buffer.from('<script type="text/plain" data-');
  for (let at = buf.indexOf(START); at !== -1; at = buf.indexOf(START, at + 1)) {
    const named = buf.indexOf('="', at + START.length) + 2;
    const open = buf.indexOf('">', named);
    const close = buf.indexOf("</script>", at);
    if (named === 1 || open === -1 || close < open) break;
    const text = buf.toString("latin1", open + 2, close);
    const data = Buffer.from(text, "base64");
    if (data.toString("base64") !== text) continue;
    if (rest === buf) rest = Buffer.from(buf);
    rest.fill(0x20, open + 2, close);
    blocks.push({ name: buf.toString("latin1", named, open), data });
  }
  return { rest, blocks };
}

/** Every finding in a packed file: in what it holds, unless that is a pinned public file. */
function scanPacked(/** @type {Buffer} */ data, name, list, patterns, pinned) {
  let content;
  try {
    // With `info` it says how much it read: nothing may hide behind the end.
    const { buffer, engine } = zlib.inflateRawSync(data, { info: true });
    if (engine.bytesWritten === data.length) content = buffer;
  } catch {
    // Reported below.
  }
  if (!content) return [{ file: name, offset: 0, kind: "unscannable-packed-file", encoding: "-" }];
  if (pinned.has(crypto.createHash("sha256").update(content).digest("hex"))) return [];
  return scanBytes(content, name, list, patterns, pinned);
}

/**
 * Every finding in one file's bytes, its zip entries and data URIs included.
 * `name` is what the findings call the file; an entry is `<name>!<entry>`.
 *
 * @param {Buffer} buf
 * @param {string} name
 * @param {Needle[]} list
 * @param {{ file: string, line: number, re: RegExp }[]} [patterns]
 * @param {Set<string>} [pinned] the hashes of files that pass unread
 * @returns {Finding[]}
 */
export function scanBytes(buf, name, list, patterns = [], pinned = PINNED) {
  if (name.endsWith(".z")) return scanPacked(buf, name.slice(0, -2), list, patterns, pinned);
  const { rest, blocks } = packedBlocks(buf);
  const found = scanBuffer(rest, list, patterns).map((h) => ({
    file: name,
    offset: h.offset,
    kind: h.kind,
    encoding: h.encoding,
  }));
  for (const e of zipEntries(buf) ?? []) {
    const inner = `${name}!${e.name}`;
    if (e.data === undefined) {
      found.push({ file: inner, offset: 0, kind: "unscannable-zip-entry", encoding: "-" });
    } else {
      found.push(...scanBytes(e.data, inner, list, patterns));
    }
  }
  for (const b of blocks) {
    found.push(
      ...scanPacked(b.data, `${name}!${b.name.replace(/\.z$/, "")}`, list, patterns, pinned),
    );
  }
  for (const u of dataUris(rest)) {
    found.push(...scanBytes(u.data, `${name}!data-uri@${u.offset}`, list, patterns));
  }
  return found;
}

/**
 * Every finding under the given files and folders (folders recursively).
 * Findings name a file relative to the folder it was found under.
 *
 * @param {string[]} targets
 * @param {Needle[]} list
 * @param {{ file: string, line: number, re: RegExp }[]} [patterns]
 * @returns {{ files: number, found: Finding[] }}
 */
export function scanPaths(targets, list, patterns = []) {
  let files = 0;
  const found = [];
  const visit = (/** @type {string} */ full, /** @type {string} */ shown) => {
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(full).sort()) {
        visit(path.join(full, child), `${shown}/${child}`);
      }
      return;
    }
    files++;
    found.push(...scanBytes(fs.readFileSync(full), shown, list, patterns));
  };
  for (const t of targets) visit(t, path.basename(t));
  return { files, found };
}

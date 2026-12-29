// The release privacy scanner (scripts/lib/ship-scan.mjs, docs/releasing.md
// "The privacy scan"). Neutral made-up paths only.
// Run: npm test
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";

import { COMMIT_IDENTITY, CREATOR } from "../../kit/tools/lib/identity.mjs";
import { PATTERNS_ENV } from "../../kit/tools/lib/private-patterns.mjs";
import { needles, scanBytes, scanPaths, userNames, zipEntries } from "../lib/ship-scan.mjs";

const LIST = needles({
  paths: [
    { kind: "home", path: "C:\\Users\\dev" },
    { kind: "registry", path: "C:\\Users\\dev\\.cargo" },
    { kind: "checkout", path: "C:\\work\\project" },
    { kind: "home", path: "/home/dev" },
  ],
  userNames: ["dev"],
});

/** A zip of `entries` (name to bytes), deflated. */
function zip(/** @type {Record<string, Buffer>} */ entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of Object.entries(entries)) {
    const packed = zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, packed);
    centrals.push(central, n);
    offset += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const kinds = (/** @type {{ kind: string }[]} */ found) => found.map((f) => f.kind);

test("a path is found in UTF-8, any case, any separator; the most specific kind wins", () => {
  const buf = Buffer.from(
    "x c:\\users\\DEV\\.cargo\\registry\\src\\foo.rs y C:/work/project/src/main.rs z C:\\\\work\\\\project",
  );
  const found = scanBytes(buf, "a.exe", LIST);
  assert.deepEqual(kinds(found), ["registry", "checkout", "checkout"]);
  assert.equal(found[0].offset, 2);
  assert.equal(found[0].encoding, "utf8");
});

test("a path is found in UTF-16LE", () => {
  const buf = Buffer.concat([Buffer.alloc(7), Buffer.from("C:\\Work\\Project\\a.pdb", "utf16le")]);
  const found = scanBytes(buf, "a.dll", LIST);
  assert.deepEqual(found, [{ file: "a.dll", offset: 7, kind: "checkout", encoding: "utf16le" }]);
});

test("the user name counts only as a whole word, and the public account is allowed", () => {
  assert.deepEqual(kinds(scanBytes(Buffer.from("built by dev."), "f", LIST)), ["user-name"]);
  assert.deepEqual(kinds(scanBytes(Buffer.from("device developer"), "f", LIST)), []);
  const own = needles({ paths: [], userNames: [COMMIT_IDENTITY.name.slice(0, 4)] });
  const url = Buffer.from(`https://github.com/${COMMIT_IDENTITY.name}/x ${COMMIT_IDENTITY.email}`);
  assert.deepEqual(scanBytes(url, "f", own), []);
  assert.deepEqual(scanBytes(Buffer.from(`by ${CREATOR}`), "f", own), []);
  assert.deepEqual(kinds(scanBytes(Buffer.from(`by ${CREATOR.slice(0, 4)}`), "f", own)), [
    "user-name",
  ]);
});

test("zips are unpacked, nested ones too, and a finding names the entry", () => {
  const inner = zip({ "deep/b.txt": Buffer.from("/home/dev/.config", "utf16le") });
  const outer = zip({ "a.txt": Buffer.from("clean"), "inner.zip": inner });
  assert.equal(zipEntries(outer)?.length, 2);
  const found = scanBytes(outer, "pack.zip", LIST);
  assert.deepEqual(found, [
    { file: "pack.zip!inner.zip!deep/b.txt", offset: 0, kind: "home", encoding: "utf16le" },
  ]);
});

test("a base64 data URI is decoded and scanned", () => {
  const payload = Buffer.from("panic at C:\\work\\project\\src\\lib.rs").toString("base64");
  const found = scanBytes(
    Buffer.from(`<script src="data:application/wasm;base64,${payload}">`),
    "a.html",
    LIST,
  );
  assert.deepEqual(kinds(found), ["checkout"]);
  assert.match(found[0].file, /^a\.html!data-uri@\d+$/);
});

test("private patterns are found in both encodings and named by line", () => {
  const patterns = [{ file: "common/private-patterns.txt", line: 3, re: /secret-place/i }];
  const buf = Buffer.concat([
    Buffer.from("a Secret-Place b "),
    Buffer.from("x secret-place", "utf16le"),
  ]);
  assert.deepEqual(kinds(scanBytes(buf, "f", [], patterns)), [
    "private-pattern common/private-patterns.txt:3",
    "private-pattern common/private-patterns.txt:3",
  ]);
});

test("a short value counts wherever it stands, between random bytes too", () => {
  const patterns = [{ file: "common/private-patterns.txt", line: 3, re: /\bsam\b/i }];
  const buf = Buffer.concat([Buffer.from([0xe4, 0x91]), Buffer.from("SaM"), Buffer.from([0x7f])]);
  assert.deepEqual(kinds(scanBytes(buf, "a.html", LIST, patterns)), [
    "private-pattern common/private-patterns.txt:3",
  ]);
});

test("user names come from the environment and the home folder", () => {
  assert.deepEqual(userNames({ USERNAME: "dev", USER: "dev" }, "/home/sam"), ["dev", "sam"]);
});

test("the command reports file, offset and kind, never the value", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ship-scan-"));
  const scan = path.join(dir, "scan");
  fs.mkdirSync(scan);
  const tmp = os.tmpdir(); // always searched, as the temp folder
  fs.writeFileSync(path.join(scan, "leak.bin"), Buffer.from(`prefix ${tmp}/file`));
  fs.writeFileSync(path.join(scan, "clean.bin"), Buffer.from("nothing here"));
  fs.writeFileSync(path.join(dir, "patterns.txt"), "");
  const script = path.join(import.meta.dirname, "..", "check-shipped.mjs");
  const run = () =>
    execFileSync(process.execPath, [script, scan], {
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, [PATTERNS_ENV]: path.join(dir, "patterns.txt") },
    });
  let stderr = "";
  assert.throws(run, (/** @type {any} */ e) => ((stderr = e.stderr), e.status === 1));
  assert.match(stderr, /scan\/leak\.bin @0x7: temp \(utf8\)/);
  assert.ok(!stderr.toLowerCase().includes(tmp.toLowerCase()), "the value itself is never printed");
  fs.rmSync(path.join(scan, "leak.bin"));
  assert.match(run(), /shipped: clean \(1 file\(s\)\)/);
  fs.rmSync(dir, { recursive: true });
});

test("folders are walked", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ship-scan-"));
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "sub", "a.js"), "//# sourceMappingURL=file:///home/dev/x.map");
  const { files, found } = scanPaths([dir], LIST);
  assert.equal(files, 1);
  assert.deepEqual(kinds(found), ["home"]);
  assert.equal(found[0].file, `${path.basename(dir)}/sub/a.js`);
  fs.rmSync(dir, { recursive: true });
});

test("the AI's files are searched unpacked, and only pinned ones pass unread", () => {
  const leak = Buffer.from("models from C:\\Users\\dev\\models");
  const packed = zlib.deflateRawSync(leak);
  const page = (/** @type {string} */ text) =>
    Buffer.from(`<p>a</p><script type="text/plain" data-ai="depth.z">${text}</script><p>b</p>`);
  const inPage = page(packed.toString("base64"));
  const pinned = new Set([createHash("sha256").update(leak).digest("hex")]);
  assert.deepEqual(kinds(scanBytes(packed, "depth.z", LIST)), ["home"]);
  assert.deepEqual(kinds(scanBytes(inPage, "index.html", LIST)), ["home"]);
  assert.deepEqual(scanBytes(packed, "depth.z", LIST, [], pinned), []);
  assert.deepEqual(scanBytes(inPage, "index.html", LIST, [], pinned), []);
  // What is around it, what is no base64 and what hides behind the packed bytes is still found.
  const around = Buffer.concat([inPage, Buffer.from(" /home/dev/x")]);
  assert.deepEqual(kinds(scanBytes(around, "index.html", LIST, [], pinned)), ["home"]);
  assert.deepEqual(kinds(scanBytes(page("see /home/dev/x"), "index.html", LIST)), ["home"]);
  const longer = Buffer.concat([packed, Buffer.from("/home/dev/x")]);
  assert.deepEqual(kinds(scanBytes(longer, "depth.z", LIST, [], pinned)), [
    "unscannable-packed-file",
  ]);
});

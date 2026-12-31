// Samples of saved files that are ZIPs (testing/saved.ts writes them): what is in them is
// read for the content guard, and one that could hold more than is read is refused.
import { inflateRawSync } from "node:zlib";

/** The names `writeSamples` gives them. */
export const SAMPLE = /^tests\/saved\/\d+\.\d+\.\d+_\d+\.[a-z0-9]+$/;
export const MAX_SAMPLE = 64 * 1024;
/** What an entry may unpack to: a small one can hold gigabytes. */
const MAX_UNPACKED = 4 * 1024 * 1024;
const ENTRY = 0x04034b50;
const DIRECTORY = 0x02014b50;
const END = 0x06054b50;

/**
 * All entries of a ZIP that is nothing but its entries, one after the other, and their
 * directory; undefined for any other, as something could lie where nobody looks.
 *
 * @param {Buffer} buf
 * @returns {{ name: string, data: Buffer }[] | undefined}
 */
export function wholeZip(buf) {
  try {
    const entries = [];
    let at = 0;
    while (buf.readUInt32LE(at) === ENTRY) {
      const [flags, method] = [buf.readUInt16LE(at + 6), buf.readUInt16LE(at + 8)];
      const size = buf.readUInt32LE(at + 18);
      const named = at + 30 + buf.readUInt16LE(at + 26);
      const from = named + buf.readUInt16LE(at + 28);
      const raw = buf.subarray(from, from + size);
      // Encrypted, or with its size behind it.
      if (flags & 0b1001 || raw.length !== size) return undefined;
      entries.push({ name: buf.toString("utf8", at + 30, named), data: unpacked(method, raw) });
      at = from + size;
    }
    const start = at;
    let listed = 0;
    for (; buf.readUInt32LE(at) === DIRECTORY; listed++)
      at += 46 + buf.readUInt16LE(at + 28) + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    const whole =
      buf.readUInt32LE(at) === END &&
      buf.readUInt32LE(at + 16) === start &&
      listed === entries.length &&
      at + 22 === buf.length;
    return whole && listed > 0 ? entries : undefined;
  } catch {
    // It ends too early, or cannot be unpacked.
    return undefined;
  }
}

function unpacked(method, raw) {
  if (method === 0) return raw;
  if (method !== 8) throw new Error("packed in another way");
  const { buffer, engine } = inflateRawSync(raw, { info: true, maxOutputLength: MAX_UNPACKED });
  if (engine.bytesWritten !== raw.length) throw new Error("something behind the end");
  return buffer;
}

// ZIP archives, for 3MF files and for several files in one download.
import { joined } from "./bytes.ts";

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC[(c ^ b) & 255] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const packed = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}

export interface ZipEntry {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** 1 January 1980, the first date a ZIP can hold: the same design makes the same file. */
const DATE = 0x21;
const UTF8_NAMES = 0x0800;
const DEFLATED = 8;

export async function zip(entries: readonly ZipEntry[]): Promise<Uint8Array<ArrayBuffer>> {
  const files: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name);
    const packed = await deflate(entry.bytes);
    // The fields both headers share.
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true);
    common.setUint16(2, UTF8_NAMES, true);
    common.setUint16(4, DEFLATED, true);
    common.setUint16(8, DATE, true);
    common.setUint32(10, crc32(entry.bytes), true);
    common.setUint32(14, packed.length, true);
    common.setUint32(18, entry.bytes.length, true);
    common.setUint16(22, name.length, true);
    const shared = new Uint8Array(common.buffer);

    const central = new Uint8Array(46 + name.length);
    const view = new DataView(central.buffer);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true);
    central.set(shared, 6);
    view.setUint32(42, at, true);
    central.set(name, 46);
    directory.push(central);

    const local = new Uint8Array(30 + name.length);
    new DataView(local.buffer).setUint32(0, 0x04034b50, true);
    local.set(shared, 4);
    local.set(name, 30);
    files.push(local, packed);
    at += local.length + packed.length;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return joined([...files, ...directory, new Uint8Array(end.buffer)]);
}

/** More than any file of this program holds; a crafted one must not fill the memory. */
const MOST_UNPACKED = 512 * 1024 * 1024;

/** The files in an archive, by name. */
export async function unzip(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  const damaged = () => new Error("This file is damaged or of another kind.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw damaged();
  const out = new Map<string, Uint8Array<ArrayBuffer>>();
  let left = MOST_UNPACKED;
  try {
    let at = view.getUint32(end + 16, true);
    for (let n = view.getUint16(end + 10, true); n > 0; n--) {
      if (view.getUint32(at, true) !== 0x02014b50) throw damaged();
      const method = view.getUint16(at + 10, true);
      const packed = view.getUint32(at + 20, true);
      const size = view.getUint32(at + 24, true);
      const name = view.getUint16(at + 28, true);
      const local = view.getUint32(at + 42, true);
      const start =
        local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      left -= size;
      if (left < 0 || start + packed > bytes.length) throw damaged();
      const raw = bytes.slice(start, start + packed);
      const file = method === 0 ? raw : await inflate(raw, size);
      if (file.length !== size || crc32(file) !== view.getUint32(at + 16, true)) throw damaged();
      out.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), file);
      at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
  } catch {
    throw damaged();
  }
  return out;
}

/** Unpacks to exactly `size` bytes and stops as soon as there are more. */
async function inflate(
  bytes: Uint8Array<ArrayBuffer>,
  size: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size);
  const from = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = from.getReader();
  let at = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    if (at + part.value.length > size) {
      await reader.cancel();
      throw new Error("too long");
    }
    out.set(part.value, at);
    at += part.value.length;
  }
  return out.subarray(0, at);
}

/** One file as it is, several as a ZIP of this name; the name comes without an ending. */
export const oneOrZip = async (files: readonly ZipEntry[], name: string): Promise<ZipEntry> => {
  const [only] = files;
  return files.length === 1 && only ? only : { name: `${name}.zip`, bytes: await zip(files) };
};

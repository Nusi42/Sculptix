// Reads the screenshots of a browser.
import { inflateSync } from "node:zlib";

export interface Image {
  width: number;
  height: number;
  /** RGBA, row by row from the top. */
  data: Uint8Array;
}

/** Reads a PNG as Chromium writes it: 8 bits, RGB or RGBA, not interlaced. */
export function decodePng(png: Buffer): Image {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const colour = png[25];
  if (png[24] !== 8 || (colour !== 2 && colour !== 6) || png[28] !== 0)
    throw new Error("a PNG of another kind");
  const chunks: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT")
      chunks.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const step = colour === 6 ? 4 : 3;
  const stride = width * step;
  const rows = new Uint8Array(height * stride);
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const a = x >= step ? (rows[at - step] ?? 0) : 0;
      const b = y > 0 ? (rows[at - stride] ?? 0) : 0;
      const c = x >= step && y > 0 ? (rows[at - stride - step] ?? 0) : 0;
      let guess = 0;
      if (filter === 1) guess = a;
      else if (filter === 2) guess = b;
      else if (filter === 3) guess = (a + b) >> 1;
      else if (filter === 4) {
        const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      const value = ((raw[y * (stride + 1) + 1 + x] ?? 0) + guess) & 255;
      rows[at] = value;
      data[(y * width + Math.floor(x / step)) * 4 + (x % step)] = value;
    }
  }
  return { width, height, data };
}

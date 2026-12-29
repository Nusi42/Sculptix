// Screenshots to an animated GIF. Each frame has its own colours, and the pixels that did not
// change since the frame before are left out, so a mostly still page stays small.
import { inflateSync } from "node:zlib";
import gifenc from "gifenc";

const { GIFEncoder, applyPalette, quantize } = gifenc;

export interface Image {
  width: number;
  height: number;
  /** RGBA, row by row from the top. */
  data: Uint8Array;
}
export interface Frame {
  image: Image;
  /** How long it shows, in milliseconds. */
  delay: number;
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

/** The place in the palette that means "as in the frame before". */
const SAME = 255;

export function encodeGif(frames: Frame[]): Uint8Array {
  const gif = GIFEncoder();
  let before: Image | undefined;
  for (const { image, delay } of frames) {
    const { width, height, data } = image;
    const now = new Uint32Array(data.buffer, data.byteOffset, width * height);
    const old = before && new Uint32Array(before.data.buffer, before.data.byteOffset, now.length);
    const changed = old ? now.filter((pixel, i) => pixel !== old[i]) : now;
    const some = changed.length > 0 ? changed : now.slice(0, 1);
    const palette = quantize(new Uint8Array(some.buffer, some.byteOffset, some.byteLength), SAME, {
      format: "rgb565",
    });
    const index = applyPalette(data, palette, "rgb565");
    if (old) for (let i = 0; i < index.length; i++) if (now[i] === old[i]) index[i] = SAME;
    while (palette.length < 256) palette.push([0, 0, 0]);
    gif.writeFrame(index, width, height, {
      palette,
      delay,
      transparent: old !== undefined,
      transparentIndex: SAME,
      dispose: 1, // the next frame is drawn on top of this one
    });
    before = image;
  }
  gif.finish();
  return gif.bytes();
}

/** `from` with `to` drawn over it up to a slanted edge; `progress` runs from 0 to 1. */
export function wipe(from: Image, to: Image, progress: number): Image {
  const data = new Uint8Array(from.data);
  const { width, height } = from;
  const edge = progress * (width + height / 2);
  for (let y = 0; y < height; y++) {
    const end = Math.max(0, Math.min(width, Math.round(edge - y / 2)));
    data.set(to.data.subarray(y * width * 4, (y * width + end) * 4), y * width * 4);
  }
  return { width, height, data };
}

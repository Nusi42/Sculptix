// Screenshots to an animated GIF. Each frame has its own colours, and the pixels that did not
// change since the frame before are left out, so a mostly still page stays small.
import gifenc from "gifenc";
import type { Image } from "./png.ts";

export { decodePng, type Image } from "./png.ts";

const { GIFEncoder, applyPalette, quantize } = gifenc;

export interface Frame {
  image: Image;
  /** How long it shows, in milliseconds. */
  delay: number;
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

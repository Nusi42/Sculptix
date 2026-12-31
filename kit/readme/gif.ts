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

/**
 * By how much each of red, green and blue may differ from what is on the screen before a
 * pixel is drawn anew. A solid that turns has fine lines all over; most of what they
 * change from one frame to the next cannot be seen, but would make up most of the file.
 * More than this leaves ghosts of thin lines, and what rests is looked at longer.
 */
const MOVING = 3;
const RESTING = 1;
/** From this delay on, in ms, a frame rests. */
const REST = 300;

/** The place in the palette that means "as in the frame before". */
const SAME = 255;

export function encodeGif(frames: Frame[]): Uint8Array {
  const gif = GIFEncoder();
  /** The colours on the screen, as they were when each pixel was drawn last: so nothing drifts. */
  let shown: Uint8Array | undefined;
  for (const { image, delay } of frames) {
    const { width, height, data } = image;
    const now = new Uint32Array(data.buffer, data.byteOffset, width * height);
    const old = shown;
    const unseen = delay >= REST ? RESTING : MOVING;
    const same = (i: number) =>
      old !== undefined &&
      Math.abs((data[i * 4] ?? 0) - (old[i * 4] ?? 0)) <= unseen &&
      Math.abs((data[i * 4 + 1] ?? 0) - (old[i * 4 + 1] ?? 0)) <= unseen &&
      Math.abs((data[i * 4 + 2] ?? 0) - (old[i * 4 + 2] ?? 0)) <= unseen;
    const kept = Uint8Array.from(now, (_, i) => Number(same(i)));
    const changed = now.filter((_, i) => kept[i] === 0);
    const some = changed.length > 0 ? changed : now.slice(0, 1);
    const palette = quantize(new Uint8Array(some.buffer, some.byteOffset, some.byteLength), SAME, {
      format: "rgb565",
    });
    const index = applyPalette(data, palette, "rgb565");
    for (let i = 0; i < index.length; i++) if (kept[i] === 1) index[i] = SAME;
    while (palette.length < 256) palette.push([0, 0, 0]);
    gif.writeFrame(index, width, height, {
      palette,
      delay,
      transparent: shown !== undefined,
      transparentIndex: SAME,
      dispose: 1, // the next frame is drawn on top of this one
    });
    const next = new Uint8Array(data);
    if (shown)
      for (let i = 0; i < kept.length; i++)
        if (kept[i] === 1) next.set(shown.subarray(i * 4, i * 4 + 4), i * 4);
    shown = next;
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

// Reading pictures, saving and opening files.
import { MOST_SIDE } from "../engine/project.ts";
import type { Pixels } from "../engine/raster.ts";
import type { ZipEntry } from "../engine/zip.ts";
import { h } from "./dom.ts";

/** Hands a file to the browser's downloads. */
export function saveFile(file: ZipEntry): void {
  const url = URL.createObjectURL(new Blob([file.bytes]));
  h("a", { href: url, download: file.name }).click();
  // The browser reads the file after this turn.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/** Pictures are worked on no larger than this: finer than a nozzle draws on most prints. */
const USUAL_SIDE = 1100;

const canvasOf = (width: number, height: number) => {
  const canvas = h("canvas", { width, height });
  const to = canvas.getContext("2d", { willReadFrequently: true });
  if (!to) throw new Error("no canvas");
  to.imageSmoothingQuality = "high";
  return { canvas, to };
};

async function imageOf(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new Error("This file is no picture the browser can read.");
  } finally {
    // The image is decoded and drawn at once.
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10_000);
  }
}

/** A picture file in the size it is worked on. */
export async function readPicture(file: Blob): Promise<Pixels> {
  const image = await imageOf(file);
  const [wide, high] = [image.naturalWidth || USUAL_SIDE, image.naturalHeight || USUAL_SIDE];
  // Drawings are as sharp as one likes; photos are never made larger, tiny ones aside.
  const longest = Math.max(wide, high);
  const scale =
    file.type === "image/svg+xml" || longest < 300
      ? USUAL_SIDE / longest
      : Math.min(1, USUAL_SIDE / longest);
  const [width, height] = [
    Math.max(8, Math.round(wide * scale)),
    Math.max(8, Math.round(high * scale)),
  ];
  const { to } = canvasOf(width, height);
  to.drawImage(image, 0, 0, width, height);
  const { data } = to.getImageData(0, 0, width, height);
  return { width, height, data };
}

/** A picture from a project, exactly as large as it was kept. */
export async function unpack(
  bytes: Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
): Promise<Pixels> {
  if (width > MOST_SIDE || height > MOST_SIDE) throw new Error("too large");
  const image = await imageOf(new Blob([bytes]));
  const { to } = canvasOf(width, height);
  to.drawImage(image, 0, 0, width, height);
  return { width, height, data: to.getImageData(0, 0, width, height).data };
}

export async function pack(p: Pixels): Promise<Uint8Array<ArrayBuffer>> {
  const { canvas, to } = canvasOf(p.width, p.height);
  to.putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  const blob = await new Promise<Blob | null>((done) => {
    canvas.toBlob(done, "image/webp", 0.95);
  });
  if (!blob) throw new Error("no picture");
  return new Uint8Array(await blob.arrayBuffer());
}

/** A file the user picks; undefined when they cancel. */
export function openFile(accept: string): Promise<File | undefined> {
  return new Promise((done) => {
    const input = h("input", { type: "file", accept });
    input.addEventListener("change", () => {
      done(input.files?.[0]);
    });
    input.addEventListener("cancel", () => {
      done(undefined);
    });
    input.click();
  });
}

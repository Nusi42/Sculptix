// Pictures between a file, an address that can be kept, and pixels.

/** An empty canvas of this size and what draws on it. */
export function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const to = canvas.getContext("2d", { willReadFrequently: true });
  if (!to) throw new Error("no canvas");
  to.imageSmoothingQuality = "high";
  return { canvas, to };
}

/** The picture in a file, ready to be drawn. */
export async function imageOf(file: Blob): Promise<HTMLImageElement> {
  // Without its type no browser takes a drawing for a picture.
  const url = URL.createObjectURL(isDrawing(file) ? file.slice(0, file.size, DRAWING) : file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new Error("This file is no picture the browser can read.");
  } finally {
    // Some browsers read a drawing again when it is drawn, which is soon after this.
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10_000);
  }
}

const DRAWING = "image/svg+xml";
/** By its type, or by its name where the system gives none. */
export const isDrawing = (file: Blob): boolean =>
  file.type === DRAWING || (file.type === "" && /\.svg$/i.test(nameOf(file)));
/** Whether a file is meant as a picture; the browser may still not know its kind. */
export const isPicture = (file: Blob): boolean =>
  file.type.startsWith("image/") ||
  (file.type === "" && /\.(svg|png|jpe?g|webp|avif|gif|bmp|heic|heif|tiff?)$/i.test(nameOf(file)));
const nameOf = (file: Blob) => (file instanceof File ? file.name : "");

/** A PNG larger than this is a photo rather than a drawing, as characters of its address. */
const LARGE = 150_000;

/**
 * A picture file as a small `data:` address that a design can keep, its longer side at most
 * `side` pixels. Drawings are always as large as that, as they are sharp at any size.
 */
export async function keptPicture(file: Blob, side: number): Promise<string> {
  const image = await imageOf(file);
  // A drawing may name no size.
  const [wide, high] = [image.naturalWidth || side, image.naturalHeight || side];
  const scale = side / Math.max(wide, high);
  const by = isDrawing(file) ? scale : Math.min(1, scale);
  const [width, height] = [wide, high].map((n) => Math.max(1, Math.round(n * by))) as [
    number,
    number,
  ];
  const { canvas, to } = canvasOf(width, height);
  to.drawImage(image, 0, 0, width, height);
  const png = canvas.toDataURL("image/png");
  // A photo is many times smaller as WebP, where the browser can write it.
  const webp = canvas.toDataURL("image/webp", 0.9);
  return png.length > LARGE && webp.startsWith("data:image/webp") ? webp : png;
}

/** The pixels of a kept picture. Works in a worker, too. */
export async function pixelsOf(address: string): Promise<ImageData> {
  const image = await createImageBitmap(await (await fetch(address)).blob());
  const { width, height } = image;
  const to = new OffscreenCanvas(width, height).getContext("2d");
  if (!to) throw new Error("no canvas");
  to.drawImage(image, 0, 0);
  image.close();
  return to.getImageData(0, 0, width, height);
}

/**
 * For a worker: gives the pixels of kept pictures by their addresses, and decodes each only once as
 * long as it is asked for. One of a damaged file is left out; say so where it would be printed.
 */
export function pixelStore(decode: (address: string) => Promise<ImageData> = pixelsOf) {
  const known = new Map<string, Promise<ImageData | undefined>>();
  return async (wanted: Iterable<string>): Promise<Map<string, ImageData>> => {
    const all = new Set(wanted);
    for (const address of known.keys()) if (!all.has(address)) known.delete(address);
    const found = new Map<string, ImageData>();
    await Promise.all(
      [...all].map(async (address) => {
        const pixels = known.get(address) ?? decode(address).catch(() => undefined);
        known.set(address, pixels);
        const there = await pixels;
        if (there) found.set(address, there);
      }),
    );
    return found;
  };
}

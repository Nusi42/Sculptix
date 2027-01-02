// Reading and packing pictures.
import { NAME_GIVEN } from "../engine/design.ts";
import { MOST_SIDE, USUAL_SIDE } from "../engine/project.ts";
import type { Pixels } from "../engine/raster.ts";
import { canvasOf, imageOf, isDrawing } from "../kit/ui/pictures.ts";

/** What a file calls its work: its own name without the ending. */
export const calledBy = (file: File): string =>
  file.name.replace(/\.[^.]+$/, "").slice(0, NAME_GIVEN);

/** A canvas with this picture on it. */
export function canvasWith(p: Pixels): HTMLCanvasElement {
  const { canvas, to } = canvasOf(p.width, p.height);
  to.putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  return canvas;
}

/** A picture file in the size it is worked on. */
export async function readPicture(file: Blob): Promise<Pixels> {
  const image = await imageOf(file);
  const [wide, high] = [image.naturalWidth || USUAL_SIDE, image.naturalHeight || USUAL_SIDE];
  // Drawings are as sharp as one likes; photos are never made larger, tiny ones aside.
  const longest = Math.max(wide, high);
  const scale =
    isDrawing(file) || longest < 300 ? USUAL_SIDE / longest : Math.min(1, USUAL_SIDE / longest);
  const [width, height] = [
    Math.max(8, Math.round(wide * scale)),
    Math.max(8, Math.round(high * scale)),
  ];
  return drawn(image, width, height);
}
/** The pixels of a picture drawn this large. */
function drawn(image: CanvasImageSource, width: number, height: number): Pixels {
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
  return drawn(await imageOf(new Blob([bytes])), width, height);
}

export async function pack(p: Pixels): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = canvasWith(p);
  const blob = await new Promise<Blob | null>((done) => {
    canvas.toBlob(done, "image/webp", 0.95);
  });
  if (!blob) throw new Error("no picture");
  return new Uint8Array(await blob.arrayBuffer());
}

// From points to outlines.
import type { Vec2 } from "manifold-3d";
import { contours, simplified } from "../kit/print/contours.ts";
import { signedArea } from "../kit/print/outline.ts";
import { blur, grid } from "./raster.ts";

/**
 * The outlines of a mask with its steps smoothed, in mm, y up. `scale` is mm per point.
 * A region that touches the edge reaches over it.
 */
export function outlinesOf(
  mask: ArrayLike<number>,
  width: number,
  height: number,
  scale: number,
  soft = 0.8,
): Vec2[][] {
  // The kit counts the rows from the bottom.
  const upwards = Float32Array.from({ length: width * height }, (_, i) => {
    const x = i % width;
    return mask[(height - 1 - (i - x) / width) * width + x];
  });
  const even = blur(grid(width, height, upwards), soft);
  return contours(even, 0.5, "edge").flatMap((loop) => {
    if (Math.abs(signedArea(loop)) < 3) return [];
    const simple = simplified(loop, Math.min(0.3, 0.05 / scale));
    if (simple.length < 3) return [];
    return [simple.map(([x, y]): Vec2 => [x * scale, y * scale])];
  });
}

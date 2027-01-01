// From a drawing to flat shapes for the kernel, which a program then extrudes or bends.
import type { CrossSection, ManifoldToplevel as Kernel } from "manifold-3d";
import { signedArea, type Art, type Vec2 } from "./outline.ts";

export interface Flat {
  flat: CrossSection;
  /** The share of the full depth, up to 1. */
  depth: number;
  colour?: string;
}

export interface Flats {
  /** Where a point comes to lie; it may be scaled, moved, turned and mirrored. */
  move: (p: Vec2) => Vec2;
  /** Changes a shape before the others are taken from it, to grow it for example. */
  shape?: (flat: CrossSection, colour: string | undefined) => CrossSection;
  /**
   * How far a line may be off, in the units of what `move` gives: curves are drawn for any size,
   * and small ones have many more points than can be printed.
   */
  within?: number;
  /**
   * Layers of several depths lie in each other. `inside` leaves them so, for solids that are
   * made one; `apart` leaves each place to its deepest, for cuts that would add up.
   */
  steps: "inside" | "apart";
}

/** The layers of a drawing in their place, without empty ones. Of colours the later cover the earlier. */
export function flatsOf({ CrossSection }: Kernel, art: Art, o: Flats): Flat[] {
  // Mirrored, what is filled would go clockwise, and that is a hole.
  const mirrored = signedArea([o.move([0, 0]), o.move([1, 0]), o.move([0, 1])]) < 0;
  const all = art.layers.map(({ polygons, depth, colour }): Flat => {
    const moved = polygons
      .filter((p) => signedArea(p) !== 0)
      .map((p) => {
        const to = p.map(o.move);
        return mirrored ? to.reverse() : to;
      });
    const exact = new CrossSection(moved);
    const flat = o.within === undefined ? exact : exact.simplify(o.within);
    return {
      flat: o.shape ? o.shape(flat, colour) : flat,
      depth,
      ...(colour !== undefined && { colour }),
    };
  });
  return all
    .map((one, i): Flat => {
      const over = all.filter((other, j) =>
        one.colour === undefined
          ? o.steps === "apart" && (other.depth > one.depth || (other.depth === one.depth && j > i))
          : j > i,
      );
      if (over.length === 0) return one;
      return { ...one, flat: one.flat.subtract(CrossSection.union(over.map((f) => f.flat))) };
    })
    .filter((f) => !f.flat.isEmpty());
}

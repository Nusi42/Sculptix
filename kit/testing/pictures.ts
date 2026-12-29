// For a program's tests: whether two pictures of a page show the same.
import { decodePng } from "../readme/png.ts";

/**
 * Whether two PNGs have the same size and nowhere differ by more than `by` of 255. A view
 * that is drawn anew after the graphics card was away can be off by one.
 */
export function alike(a: Buffer, b: Buffer, by = 2): boolean {
  const [one, other] = [decodePng(a), decodePng(b)];
  return (
    one.width === other.width &&
    one.height === other.height &&
    one.data.every((n, i) => Math.abs(n - (other.data[i] ?? 0)) <= by)
  );
}

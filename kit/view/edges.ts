// The lines that make a shape readable on the screen: edges with a real angle.
import { normalOf, type Triangles } from "../print/stl.ts";

/** Two faces that turn less than about 25° look round. */
const ROUND = 0.906;

/** The ends of every sharp or open edge: x, y, z, x, y, z. */
export function sharpEdges(mesh: Triangles): Float32Array {
  const { positions: p, triangles: t } = mesh;
  const normals = new Float32Array(t.length);
  for (let i = 0; i < t.length; i += 3) normals.set(normalOf(mesh, i), i);
  const vertices = p.length / 3;
  const open = new Map<number, number>();
  const out: number[] = [];
  const draw = (a: number, b: number) => {
    for (const v of [a, b]) for (let k = 0; k < 3; k++) out.push(p[v * 3 + k] ?? 0);
  };
  for (let h = 0; h < t.length; h++) {
    const a = t[h] ?? 0;
    const b = t[h % 3 === 2 ? h - 2 : h + 1] ?? 0;
    const key = Math.min(a, b) * vertices + Math.max(a, b);
    const other = open.get(key);
    if (other === undefined) {
      open.set(key, h);
      continue;
    }
    open.delete(key);
    const [m, n] = [h - (h % 3), other - (other % 3)];
    const same = [0, 1, 2].reduce(
      (sum, k) => sum + (normals[m + k] ?? 0) * (normals[n + k] ?? 0),
      0,
    );
    if (same < ROUND) draw(a, b);
  }
  for (const h of open.values()) draw(t[h] ?? 0, t[h % 3 === 2 ? h - 2 : h + 1] ?? 0);
  return new Float32Array(out);
}

// The colours of what is printed from a filament that changes its colour along the spool:
// how much of it each layer takes, and which colour comes out there.
import { colourAlong, hex, type Spool } from "./colour.ts";
import type { Triangles } from "./stl.ts";

/** What a metre of filament 1.75 mm thick holds, in mm³. */
const METRE = 1000 * Math.PI * 0.875 ** 2;

export const isChanging = (f: Pick<Spool, "cycle"> | undefined): boolean =>
  (f?.cycle.length ?? 0) > 1;

/**
 * What a part takes in each layer from the bed on, in mm³, `laid` in all; `layer` is how
 * high one is, in mm. It goes by the area of each layer; in vase mode, where only the
 * outline is printed, by how long that is.
 */
export function byLayer(
  { positions: p, triangles: t }: Triangles,
  laid: number,
  { layer, vase }: { layer: number; vase: boolean },
): Float32Array {
  let top = 0;
  for (let i = 2; i < p.length; i += 3) top = Math.max(top, p[i] ?? 0);
  const out = new Float32Array(Math.max(1, Math.ceil(top / layer - 1e-3)));
  for (let i = 0; i < t.length; i += 3) {
    const at = [0, 1, 2].map((k) => 3 * (t[i + k] ?? 0));
    const z = at.map((a) => p[a + 2] ?? 0);
    const to = Math.min(out.length - 1, Math.max(...z) / layer - 0.5);
    for (let n = Math.max(0, Math.ceil(Math.min(...z) / layer - 0.5)); n <= to; n++) {
      const level = (n + 0.5) * layer;
      // Where the triangle goes up through the middle of the layer, and where down again.
      let [upX, upY, downX, downY, found] = [0, 0, 0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const [a = 0, b = 0] = [at[k], at[(k + 1) % 3]];
        const [za = 0, zb = 0] = [z[k], z[(k + 1) % 3]];
        if (za < level === zb < level) continue;
        const part = (level - za) / (zb - za);
        const x = (p[a] ?? 0) + part * ((p[b] ?? 0) - (p[a] ?? 0));
        const y = (p[a + 1] ?? 0) + part * ((p[b + 1] ?? 0) - (p[a + 1] ?? 0));
        if (za < zb) [upX, upY] = [x, y];
        else [downX, downY] = [x, y];
        found++;
      }
      if (found !== 2) continue;
      out[n] =
        (out[n] ?? 0) +
        (vase ? Math.hypot(upX - downX, upY - downY) : (upX * downY - upY * downX) / 2);
    }
  }
  const sum = out.reduce((all, v) => all + Math.abs(v), 0);
  return out.map((v) => (sum > 0 ? (Math.abs(v) / sum) * laid : 0));
}

/**
 * The colour of each layer of each part, from its own first one on; undefined for those of a
 * plain filament. `beds` are printed one after the other from the same spool, each a list
 * of the parts on it by their number.
 */
export function layerColours(
  parts: readonly { laid: Float32Array; from: number; filament: number }[],
  beds: readonly (readonly number[])[],
  filaments: readonly Spool[],
): (string[] | undefined)[] {
  const out: (string[] | undefined)[] = parts.map(() => undefined);
  filaments.forEach((filament, number) => {
    if (!isChanging(filament)) return;
    let used = 0;
    for (const bed of beds) {
      const own = bed.filter((i) => parts[i]?.filament === number);
      const layers = Math.max(0, ...own.map((i) => parts[i]?.laid.length ?? 0));
      const colours = Array.from({ length: layers }, (_, n) => {
        const now = own.reduce((sum, i) => sum + (parts[i]?.laid[n] ?? 0), 0) / METRE;
        used += now;
        return hex(colourAlong(filament, used - now / 2));
      });
      for (const i of own) {
        const { laid, from } = parts[i] ?? { laid: [], from: 0 };
        // Never empty, however thin it is.
        out[i] = colours.slice(Math.min(from, laid.length - 1), laid.length);
      }
    }
  });
  return out;
}

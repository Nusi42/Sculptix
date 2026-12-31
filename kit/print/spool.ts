// The colours of what is printed from a filament that changes its colour along the spool:
// how much of it each layer takes, and which colours come out there.
import { colourAlong, type Spool } from "./colour.ts";
import { changedTo, INFILL, MOST_FILAMENTS, THREAD } from "./estimate.ts";
import type { Triangles } from "./stl.ts";

/** What a metre of filament 1.75 mm thick holds, in mm³. */
const METRE = 1000 * THREAD;

/** How wide one printed line is, in mm. */
export const LINE = 0.42;
/** So many samples for each colour of the spool, and never more than so many for a layer. */
const SAMPLES = { each: 4, most: 256 };

/** What a part takes in each layer. */
export interface Laid {
  /** In mm³. */
  all: Float32Array;
  /** Which share of it is one line around the outside, all that is seen of a wall. */
  outer: Float32Array;
}

/** The colours along the filament in each layer of a part. */
export interface Runs {
  /** How many layers, from the first of the part on. */
  layers: number;
  /** How many samples of each, evenly spaced from where the layer begins to where it ends. */
  steps: number;
  /**
   * Red, green, blue and the root of the outermost line's share, 0 to 255 each: the first
   * samples of all layers, then the second ones.
   */
  data: Uint8Array;
}

/** Directions a layer is measured in: the way around it is π times how wide it is on average. */
const WAYS = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 8).map(
  (turn) => [Math.cos(turn), Math.sin(turn)] as const,
);

export const isChanging = (f: Pick<Spool, "cycle"> | undefined): boolean =>
  (f?.cycle.length ?? 0) > 1;

/**
 * What a part takes in each layer from the bed on, in mm³, `laid` in all; `layer` is how
 * high one is, in mm. `shell` is how deep below its surface it is solid, as for
 * `printedVolume`: along the outline and near a top or a bottom, with infill elsewhere. In
 * vase mode only the outline is printed.
 */
export function byLayer(
  { positions: p, triangles: t }: Triangles,
  laid: number,
  { layer, shell, vase }: { layer: number; shell: number; vase: boolean },
): Laid {
  let top = 0;
  for (let i = 2; i < p.length; i += 3) top = Math.max(top, p[i] ?? 0);
  const area = new Float32Array(Math.max(1, Math.ceil(top / layer - 1e-3)));
  const outline = new Float32Array(area.length);
  // How far each layer reaches in each direction, forwards and backwards.
  const reach = new Float32Array(area.length * WAYS.length * 2).fill(-Infinity);
  for (let i = 0; i < t.length; i += 3) {
    const at = [0, 1, 2].map((k) => 3 * (t[i + k] ?? 0));
    const z = at.map((a) => p[a + 2] ?? 0);
    const to = Math.min(area.length - 1, Math.max(...z) / layer - 0.5);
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
      WAYS.forEach(([x, y], k) => {
        const at = 2 * (n * WAYS.length + k);
        const far = upX * x + upY * y;
        reach[at] = Math.max(reach[at] ?? 0, far);
        reach[at + 1] = Math.max(reach[at + 1] ?? 0, -far);
      });
      area[n] = (area[n] ?? 0) + (upX * downY - upY * downX) / 2;
      outline[n] = (outline[n] ?? 0) + Math.hypot(upX - downX, upY - downY);
    }
  }
  const near = Math.ceil(shell / layer - 1e-3);
  const out = vase
    ? outline
    : area.map((whole, n) => {
        const all = Math.abs(whole);
        const walls = Math.min(all, (outline[n] ?? 0) * shell);
        // What is not covered a little above or below is a top or a bottom.
        let covered = all;
        for (let k = n - near; k <= n + near; k++)
          covered = Math.min(covered, Math.abs(area[k] ?? 0));
        const skin = Math.min(all - walls, all - covered);
        return walls + skin + (all - walls - skin) * INFILL;
      });
  const sum = out.reduce((a, v) => a + v, 0);
  /** Once around the outside, without the holes: a hollow part has two surfaces or more. */
  const around = (n: number) => {
    const from = 2 * n * WAYS.length;
    const wide = reach.subarray(from, from + 2 * WAYS.length).reduce((sum, v) => sum + v, 0);
    return Math.max(0, Math.min(outline[n] ?? 0, (Math.PI * wide) / WAYS.length));
  };
  return {
    all: out.map((v) => (sum > 0 ? (v / sum) * laid : 0)),
    outer: out.map((v, n) => (vase || v <= 0 ? 1 : Math.min(1, (around(n) * LINE) / v))),
  };
}

/**
 * The colours in the layers of each part, from its own first one on; undefined for those of a
 * plain filament. `beds` are printed one after the other from the same spool, each a list
 * of the parts on it by their number; in each layer they are printed in that order. `purged`
 * is what goes through the nozzle at each change to a filament, in mm³; 0 for a printer that
 * has one for each.
 */
export function layerColours(
  parts: readonly { laid: Laid; from: number; filament: number }[],
  beds: readonly (readonly number[])[],
  filaments: readonly Spool[],
  purged: number,
): (Runs | undefined)[] {
  const out: (Runs | undefined)[] = parts.map(() => undefined);
  const wrong = parts.find((p) => !(p.filament >= 0 && p.filament < MOST_FILAMENTS));
  if (wrong) throw new Error(`cannot follow filament ${wrong.filament}`);
  const changes = beds.map((bed) => {
    const has: number[] = [];
    for (const i of bed)
      parts[i]?.laid.all.forEach((v, n) => {
        has[n] = (has[n] ?? 0) | (v > 0 ? 1 << (parts[i]?.filament ?? 0) : 0);
      });
    return changedTo(has);
  });
  filaments.forEach((filament, number) => {
    if (!isChanging(filament)) return;
    let used = 0;
    for (const [b, bed] of beds.entries()) {
      const own = bed.flatMap((i) => {
        const part = parts[i];
        return part?.filament === number ? [{ i, ...part, starts: [] as number[] }] : [];
      });
      const layers = Math.max(0, ...own.map(({ laid }) => laid.all.length));
      for (let n = 0; n < layers; n++) {
        if (changes[b]?.[n]?.includes(number)) used += purged / METRE;
        for (const { laid, starts } of own) {
          starts.push(used);
          used += (laid.all[n] ?? 0) / METRE;
        }
      }
      for (const { i, laid, from, starts } of own) out[i] = runsOf(filament, laid, from, starts);
    }
  });
  return out;
}

/** The colours of one part, whose layers begin at these metres of the spool. */
function runsOf(filament: Spool, { all, outer }: Laid, from: number, starts: number[]): Runs {
  // Never empty, however thin it is.
  const first = Math.min(from, all.length - 1);
  const layers = all.length - first;
  const longest = all.subarray(first).reduce((most, v) => Math.max(most, v), 0) / METRE;
  const wanted = Math.ceil((longest / filament.metres) * SAMPLES.each) + 1;
  const steps = Math.min(SAMPLES.most, Math.max(2, wanted));
  const data = new Uint8Array(4 * layers * steps);
  for (let layer = 0; layer < layers; layer++) {
    const n = first + layer;
    const share = Math.round(255 * Math.sqrt(outer[n] ?? 1));
    for (let step = 0; step < steps; step++) {
      const at = (starts[n] ?? 0) + (((all[n] ?? 0) / METRE) * step) / (steps - 1);
      data.set([...colourAlong(filament, at).map(Math.round), share], 4 * (step * layers + layer));
    }
  }
  return { layers, steps, data };
}

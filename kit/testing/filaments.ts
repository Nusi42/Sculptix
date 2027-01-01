// The guard of what a change of the filaments does to a design: run it over the samples of
// saved files, which have every setting.
import {
  AS_OBJECT,
  begun,
  inOne,
  objectIn,
  removed,
  usesOf,
  type Filament,
  type Holder,
} from "../work/filaments.ts";

/**
 * What is wrong, a line each, to be compared with an empty list. A setting that the holder does
 * not hand out cannot be seen from here.
 */
export function filamentFaults<D, F extends Filament>(
  h: Holder<D, F>,
  designs: readonly D[],
  usual: readonly F[],
): string[] {
  const faults = new Set<string>();
  const text = (d: D) => JSON.stringify(d);
  const look = (d: D, count: number, after: string) => {
    const uses = usesOf(h, d);
    if (h.list(d).length !== count) faults.add(`${after}: the list has ${h.list(d).length}`);
    if (uses.filter((use) => use.object).length !== 1)
      faults.add(`${after}: not exactly one use is the object`);
    const body = objectIn(h, d);
    for (const [i, { at, flush, named, object }] of uses.entries()) {
      // Without any, everything is in the first there will be.
      if (at >= Math.max(1, count) || at < (named || object ? 0 : AS_OBJECT))
        faults.add(`${after}: use ${i} is in ${at} of ${count}`);
      if (flush && (at === body || at === AS_OBJECT))
        faults.add(`${after}: use ${i} is flush in the filament of the object`);
    }
    return { uses, body };
  };
  // Nothing would be looked at then, and nothing found.
  const several = designs.filter((d) => h.list(d).length > 1);
  if (several.length === 0) faults.add("no design has two filaments");
  else if (
    !several.some((d) => usesOf(h, d).some((u) => !u.object && u.at > 0 && u.at < h.list(d).length))
  )
    faults.add("no design with several filaments has anything in another than the first");
  for (const [n, d] of designs.entries()) {
    const list = h.list(d);
    if (text(h.put(d, list, (use) => use)) !== text(d))
      faults.add(`design ${n} is another after nothing was changed`);
    if (text(h.put(d, list, (use) => ({ ...use }))) !== text(d))
      faults.add(`design ${n} is another after every use came back the same`);
    for (const i of list.keys())
      if (list.length > 1) look(removed(h, d, i), list.length - 1, `design ${n} without ${i}`);
    for (const [after, one, count] of [
      ["in one", inOne(h, d), list.length],
      ["with the usual list", begun(h, d, usual), usual.length],
    ] as const) {
      const { uses, body } = look(one, count, `design ${n} ${after}`);
      if (uses.some(({ at }) => at !== AS_OBJECT && at !== body))
        faults.add(`design ${n} ${after}: something is in another filament`);
    }
  }
  return [...faults];
}

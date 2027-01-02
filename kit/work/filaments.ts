// What a change of the user's filaments means for a design. The program says once, as a
// `Holder`, where its designs name filaments; the rules are the same in every program.
import {
  FINISHES,
  SPOOL_LIMITS,
  standsOutFrom,
  usualColour,
  type Finish,
  type Spool,
} from "../print/colour.ts";
import { isRecord, numberIn, oneOf, textIn, type Loose } from "./read.ts";

export interface Filament extends Spool {
  /** Empty for one that goes by its number. */
  name: string;
  finish: Finish;
}

/** How the files of a program say filaments, where programs differ. */
export interface FilamentForm {
  /** Colours with capital letters are taken, in small ones; others drop them. */
  capitals: boolean;
  /** Names lose the spaces around them before they are cut. */
  trimmed: boolean;
}

/** A colour as `#rrggbb`; undefined for everything else. */
export function colourIn(v: unknown, { capitals }: Pick<FilamentForm, "capitals">) {
  if (typeof v !== "string" || !(capitals ? /^#[0-9a-f]{6}$/i : /^#[0-9a-f]{6}$/).test(v))
    return undefined;
  return v.toLowerCase();
}
/** The colours of a list, without what is none. */
export const coloursIn = (v: unknown, form: Pick<FilamentForm, "capitals">): string[] =>
  (Array.isArray(v) ? (v as unknown[]) : []).flatMap((one) => colourIn(one, form) ?? []);
/** The colours along a spool: none where there are fewer than two. */
export function cycleIn(v: unknown, form: Pick<FilamentForm, "capitals">): string[] {
  const all = coloursIn(v, form);
  return all.length > 1 ? all.slice(0, SPOOL_LIMITS.colours) : [];
}
/** Metres from one colour to the next. */
export const metresIn = (v: unknown, usual: number): number =>
  numberIn(v, SPOOL_LIMITS.metres, usual);
/** The name of a filament; empty where it says nothing. */
export const nameIn = (v: unknown, { trimmed }: Pick<FilamentForm, "trimmed">): string =>
  textIn(trimmed && typeof v === "string" ? v.trim() : v, SPOOL_LIMITS.name, "", { blank: false });
export const finishIn = (v: unknown, usual: Finish = "matt"): Finish => oneOf(FINISHES, v, usual);

/**
 * The filaments of a list from anywhere, such as a file; what has no colour is left out, and the
 * list may come out empty. `plain` is a filament of one colour with all that is usual, `more`
 * reads what only this program keeps of one.
 */
export const filamentsIn = <F extends Filament>(
  v: unknown,
  o: FilamentForm & {
    plain: (colour: string) => F;
    more?: (raw: Loose, usual: F) => Partial<F>;
  },
): F[] =>
  (Array.isArray(v) ? (v as unknown[]) : [])
    .filter(isRecord)
    .slice(0, SPOOL_LIMITS.most)
    .flatMap((raw) => {
      const colour = colourIn(raw.colour, o);
      if (colour === undefined) return [];
      const usual = o.plain(colour);
      return [
        {
          ...usual,
          name: nameIn(raw.name, o),
          cycle: cycleIn(raw.cycle, o),
          metres: metresIn(raw.metres, usual.metres),
          finish: finishIn(raw.finish, usual.finish),
          ...o.more?.(raw, usual),
        },
      ];
    });

/** Of something that has no filament of its own. */
export const AS_OBJECT = -1;

/** One place of a design that names a filament. */
export interface Use {
  /** Its place in the list, from 0, or `AS_OBJECT`; beyond the list while there is none for it. */
  at: number;
  /** It is the object itself; exactly one is. */
  object?: true;
  /** It cannot be "as the object": it gets the number of the object's filament instead. */
  named?: true;
  /**
   * It is seen only by its colour, such as a flush text or stripes. Comes back false where it
   * would not be seen any more: engrave it then, or leave it out.
   */
  flush?: boolean;
}

/** Where the designs of a program name filaments. */
export interface Holder<D, F extends Filament> {
  list: (d: D) => readonly F[];
  /**
   * The design with this list, and with every use as `to` gives it back; what comes back as it
   * was stays as it is. Every use goes through `to`, also of what is not shown now.
   */
  put: (d: D, list: readonly F[], to: (use: Use) => Use) => D;
  /** What else one filament means, such as no split picture. */
  one: (d: D) => D;
}

/** Every use of a design, in the order of its holder. */
export function usesOf<D, F extends Filament>(h: Holder<D, F>, d: D): Use[] {
  const all: Use[] = [];
  h.put(d, h.list(d), (use) => {
    all.push({ ...use });
    return use;
  });
  return all;
}
/** The place of the object's own filament: the first, where it is beyond the list. */
export function objectIn<D, F extends Filament>(h: Holder<D, F>, d: D): number {
  const at = usesOf(h, d).find((use) => use.object)?.at ?? 0;
  return at < h.list(d).length ? at : 0;
}
/** Whether two lists say the same, in whatever order each filament says it. */
const sameList = (a: readonly Filament[], b: readonly Filament[]): boolean => {
  const text = (list: readonly Filament[]) =>
    JSON.stringify(list.map((f) => Object.entries(f).sort(([x], [y]) => (x < y ? -1 : 1))));
  return text(a) === text(b);
};

/** A use that goes with the object, which is in `body`. */
const withObject = (use: Use, body: number): Use => ({
  ...use,
  at: use.object || use.named ? body : AS_OBJECT,
  ...(use.flush && { flush: false }),
});

/**
 * Without one of several filaments. What was in it is as the object, and the object itself in the
 * first; what would not be seen there is no longer flush.
 */
export function removed<D, F extends Filament>(h: Holder<D, F>, d: D, gone: number): D {
  const list = h.list(d);
  const moved = (n: number) => (n > gone ? n - 1 : n);
  const was = objectIn(h, d);
  const body = was === gone ? 0 : moved(was);
  return h.put(d, list.toSpliced(gone, 1), (use) => {
    if (use.object) return { ...use, at: body };
    if (use.at === AS_OBJECT && !use.flush) return use;
    if (use.at === AS_OBJECT || use.at === gone || use.at >= list.length)
      return withObject(use, body);
    const at = moved(use.at);
    return { ...use, at, ...(use.flush && at === body && { flush: false }) };
  });
}

/** Everything in the filament of the object; the list stays. */
export function inOne<D, F extends Filament>(h: Holder<D, F>, d: D): D {
  const body = objectIn(h, d);
  return h.one(h.put(d, h.list(d), (use) => withObject(use, body)));
}

/** In place of the only filament: the usual list, with everything in the first of it. */
export function begun<D, F extends Filament>(h: Holder<D, F>, d: D, usual: readonly F[]): D {
  return h.one(h.put(d, usual, (use) => withObject(use, 0)));
}

/**
 * The filament for something new on the object: the one that differs most from that of the object
 * and from the others it lies `on`, and is none of these. `AS_OBJECT` where the printer does not
 * change filaments by itself, or there is no other.
 */
export function newIn<D, F extends Filament>(
  h: Holder<D, F>,
  d: D,
  o: { several: boolean; on?: readonly number[] },
): number {
  const list = h.list(d);
  const body = objectIn(h, d);
  const below = [body, ...(o.on ?? [])];
  const others = list.flatMap((f, at) => (below.includes(at) ? [] : [{ f, at }]));
  if (!o.several || others.length === 0) return AS_OBJECT;
  const under = below.flatMap((i) => {
    const f = list[i];
    return f ? [usualColour(f)] : [];
  });
  const far = standsOutFrom(
    others.map(({ f }) => f),
    under,
  );
  return others[far]?.at ?? AS_OBJECT;
}

/** Whether somebody has changed the list or moved the object: for `touched` of `OpenWork`. */
export const touched = <D, F extends Filament>(h: Holder<D, F>, before: D, after: D): boolean =>
  !sameList(h.list(before), h.list(after)) || objectIn(h, before) !== objectIn(h, after);

/** A design of a work, and whether its list is still the one the program chose. */
export interface Listed<D> {
  of: D;
  untouched: boolean;
}
/**
 * The work with the usual list of the page's colours wherever nobody has touched it; undefined
 * where that changes nothing. Put it in with `amend`, as it is no step of the user's.
 */
export function followed<W, D, F extends Filament>(
  h: Holder<D, F>,
  work: W,
  o: {
    /** The work with every design of it as `to` gives it back. */
    each: (work: W, to: (one: Listed<D>) => D) => W;
    usual: readonly F[];
  },
): W | undefined {
  let changed = false;
  const next = o.each(work, ({ of, untouched }) => {
    if (!untouched || sameList(h.list(of), o.usual)) return of;
    changed = true;
    // One may have been in a filament that the usual list no longer has.
    return h.put(of, o.usual, (use) => (use.at < o.usual.length ? use : withObject(use, 0)));
  });
  return changed ? next : undefined;
}

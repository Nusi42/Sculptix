// Whether this user wants millimetres or inches, for `lengthChoice`; it is theirs, not the work's.
import { formatLength, roughLength, roughSize, type LengthUnit } from "../print/lengths.ts";
import { keep, kept } from "./store.ts";

/**
 * Kept in the browser under `storedAs`. Until somebody chooses it is `before`, what an earlier
 * visit showed or a version before kept, and for who was never here what their country uses.
 * `changed` runs after another choice.
 */
export function ownUnit(
  storedAs: string,
  o: { before: LengthUnit | undefined; changed: () => void },
): { get: () => LengthUnit; put: (to: LengthUnit) => void } {
  const was = kept(storedAs);
  let now: LengthUnit =
    was === "in" || was === "mm"
      ? was
      : (o.before ?? (/^en-(US|LR)$/i.test(navigator.language) ? "in" : "mm"));
  // The next visit is not the first one any more.
  if (was !== now) keep(storedAs, now);
  return {
    get: () => now,
    put: (to) => {
      now = to;
      keep(storedAs, to);
      o.changed();
    },
  };
}

/** The user's unit together with every length the page says in it. */
export interface OwnLengths {
  unit: ReturnType<typeof ownUnit>;
  /** Runs after every change of the unit; several may. */
  onUnit: (show: () => void) => void;
  /** To read beside a drawing. None of these breaks before its unit at the end of a line. */
  rough: (mm: number) => string;
  /** As exact as a printer is. */
  exact: (mm: number) => string;
  /** Those that belong together, with the unit once. */
  sizes: (all: readonly number[]) => string;
}
/** For a page: `storedAs` and `before` as for `ownUnit`. */
export function ownLengths(
  storedAs: string,
  { before }: { before: LengthUnit | undefined },
): OwnLengths {
  const shown: (() => void)[] = [];
  const unit = ownUnit(storedAs, {
    before,
    changed: () => {
      for (const show of shown) show();
    },
  });
  const kept = (text: string) => text.replace(/ (?=\w+$)/, "\u00a0");
  return {
    unit,
    onUnit: (show) => {
      shown.push(show);
    },
    rough: (mm) => kept(roughLength(mm, unit.get())),
    exact: (mm) => kept(`${formatLength(mm, unit.get())} ${unit.get()}`),
    sizes: (all) => kept(roughSize(all, unit.get())),
  };
}

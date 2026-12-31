// The printer and its bed. They belong to the user, not to a design: once chosen they hold
// for all that is opened, and they are no step to undo.
import { bedOf, printerOf, type Bed } from "../print/printers.ts";
import { keep, keptJson } from "./store.ts";

/** What a bed is until somebody chooses one: what fits on it fits on most. */
export const USUAL_BED: Bed = { bedWidth: 250, bedDepth: 250 };
/** The sides a bed can have, in mm. */
export const BED_LIMITS = [60, 1000] as const;

export type OwnBed = Bed & {
  /** The name of its printer in the list; empty when it is not that of one. */
  printer: string;
  /** The printer does not change the filament by itself: every filament gets a bed of its own. */
  oneFilament: boolean;
};

/** What a design from elsewhere was laid out for; one that does not say so has no `oneFilament`. */
export type BedOfDesign = Bed & Partial<Pick<OwnBed, "oneFilament">>;

export class UserBed {
  private own: OwnBed | undefined;
  private readonly storedAs: string;
  private readonly changed: () => void;

  /** Kept under `storedAs`; where a version before kept it, `earlier` is what that was. */
  constructor(o: { storedAs: string; earlier: unknown; changed: () => void }) {
    this.storedAs = o.storedAs;
    this.changed = o.changed;
    this.own = read(keptJson(o.storedAs)) ?? read(o.earlier);
  }

  /** What was chosen; undefined before that. */
  get chosen(): OwnBed | undefined {
    return this.own;
  }
  /** The bed that counts now: the chosen one, or that of a design from elsewhere, or the usual one. */
  now(ofDesign?: BedOfDesign): OwnBed {
    if (this.own) return { ...this.own, printer: printerOf(this.own) };
    const { bedWidth, bedDepth, oneFilament = false }: BedOfDesign = ofDesign ?? USUAL_BED;
    return { bedWidth, bedDepth, printer: "", oneFilament };
  }
  /** Takes the printer of that name with its bed; "" keeps the bed and is no printer of the list. */
  choose(printer: string, ofDesign?: BedOfDesign): void {
    this.set({ ...this.now(ofDesign), ...bedOf(printer), printer });
  }
  /** The printer comes back with its size. */
  change(part: Partial<Omit<OwnBed, "printer">>, ofDesign?: BedOfDesign): void {
    this.set({ ...(this.own ?? this.now(ofDesign)), ...part });
  }

  private set(to: OwnBed): void {
    this.own = to;
    keep(this.storedAs, JSON.stringify(to));
    this.changed();
  }
}

/** It may be of another version, or something else. */
function read(from: unknown): OwnBed | undefined {
  const raw = (typeof from === "object" && from !== null ? from : {}) as Record<string, unknown>;
  const { bedWidth, bedDepth, printer, oneFilament } = raw;
  const within = (v: unknown): v is number =>
    typeof v === "number" && v >= BED_LIMITS[0] && v <= BED_LIMITS[1];
  return within(bedWidth) && within(bedDepth)
    ? {
        ...{ bedWidth, bedDepth, printer: typeof printer === "string" ? printer : "" },
        oneFilament: oneFilament === true,
      }
    : undefined;
}

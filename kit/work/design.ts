// The design that is open, with undo, kept for the next visit.
import { History } from "./history.ts";
import { keep, kept, keptJson } from "./store.ts";

export class OpenDesign<D extends object> {
  now: D;
  private readonly storedAs: string;
  private readonly read: (raw: unknown) => D;
  private readonly changed: () => void;
  private readonly history = new History<D>({ steps: 100, together: 1000 });

  /**
   * `first` is shown on the first visit. `read` makes a design of what was kept, which may
   * be from another version or damaged, undefined then; every change goes through it, too, so
   * no design is ever beyond its limits. `changed` runs after every change.
   */
  constructor(o: { storedAs: string; first: D; read: (raw: unknown) => D; changed: () => void }) {
    this.storedAs = o.storedAs;
    this.read = o.read;
    this.changed = o.changed;
    this.now = kept(o.storedAs) === null ? o.first : o.read(keptJson(o.storedAs));
  }

  /** Changes some settings; the same ones changed again at once are one step. */
  set(part: Partial<D>): void {
    this.open({ ...this.now, ...part }, Object.keys(part).join());
  }
  /** Shows another design; steps with the same tag in quick succession are one. */
  open(design: D, tag = ""): void {
    this.history.push(this.now, tag);
    this.show(design);
  }
  get canUndo(): boolean {
    return this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }
  undo(): void {
    this.show(this.history.undo(this.now));
  }
  redo(): void {
    this.show(this.history.redo(this.now));
  }
  private show(design: D | undefined): void {
    if (!design) return;
    this.now = this.read(design);
    keep(this.storedAs, JSON.stringify(this.now));
    this.changed();
  }
}

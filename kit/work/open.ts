// The work that is open, small or large, with undo, kept for the next visit.
import type { Store } from "./database.ts";
import { History } from "./history.ts";
import { keptJson } from "./store.ts";

/** `open` is another work, `change` a part of this one, `amend` a part without a step. */
export type Way = "open" | "change" | "amend" | "undo" | "redo";

export interface Opening<W> {
  store: Store;
  /** Under which it is kept there. Another format gets another key: an older page then never overwrites newer work. */
  key: string;
  /** The name in `store.ts` where a version before this one kept it, as JSON. */
  earlier: string | undefined;
  /** What to show on the first visit, or when what was kept cannot be read. */
  first: () => W | Promise<W>;
  /** What is kept of it: anything the browser can copy, so no functions. */
  pack: (work: W) => unknown;
  /** The work again. What comes in may be of another version or damaged; then it may throw. */
  unpack: (packed: unknown) => W | Promise<W>;
  /** Every work goes through this, so that none is ever beyond its limits. */
  fit: (work: W) => W;
  /** Runs after every change; `before` is how it was, `by` what changed it. */
  changed: (before: W, by: Way) => void;
  /** How many steps undo takes back, and within how many ms the same change again is one step. */
  steps: number;
  together: number;
  /** How many ms it stays unchanged before it is kept: 0, unless packing takes long. */
  quiet: number;
  /** Runs once, when the browser does not keep the work. */
  lost: () => void;
}

export class OpenWork<W extends object> {
  /** Settles once `now` is there; rejects when `first` does. */
  readonly ready: Promise<void>;
  private current: W | undefined;
  private readonly o: Opening<W>;
  private readonly history: History<W>;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The keeping that runs now; it goes on until nothing is left to keep. */
  private keeping: Promise<void> | undefined;
  private unkept = false;
  private told = false;

  private constructor(o: Opening<W>) {
    this.o = o;
    this.history = new History<W>({ steps: o.steps, together: o.together });
    this.ready = this.begin();
    // Who does not wait for it is not told; `open` and `start` hear of it.
    this.ready.catch(() => undefined);
    // A phone may close a page that nobody looks at without another word.
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) this.settled().catch(() => undefined);
      });
  }

  /** Goes on with the work of the last visit, and is there once that is. */
  static async start<W extends object>(o: Opening<W>): Promise<OpenWork<W>> {
    const open = new OpenWork(o);
    await open.ready;
    return open;
  }

  /**
   * The same for a page that shows before its work is there, as that takes long: until
   * `ready` there is nothing to undo, `open` waits, and `now` and every change throw.
   */
  static begin<W extends object>(o: Opening<W>): OpenWork<W> {
    return new OpenWork(o);
  }

  private async begin(): Promise<void> {
    const { store, key, earlier, unpack, first, fit } = this.o;
    const packed =
      (await store.kept(key)) ?? (earlier === undefined ? undefined : keptJson(earlier));
    let work: W | undefined;
    if (packed !== undefined)
      try {
        work = await unpack(packed);
      } catch {
        // It cannot be read any more: begin anew.
      }
    this.current = fit(work ?? (await first()));
  }

  get isReady(): boolean {
    return this.current !== undefined;
  }
  get now(): W {
    if (!this.current) throw new Error("the work is not there yet");
    return this.current;
  }
  /** Shows another work, at once or when the first is there; steps with the same tag in quick succession are one. */
  async open(work: W, tag = ""): Promise<void> {
    if (!this.current) await this.ready;
    this.step(work, tag, "open");
  }
  /** Changes a part; the same parts changed again at once are one step. */
  change(part: Partial<W>, tag = Object.keys(part).join()): void {
    this.step({ ...this.now, ...part }, tag, "change");
  }
  /** Changes a part that is no step to undo, such as a result that came later. */
  amend(part: Partial<W>): void {
    this.show({ ...this.now, ...part }, "amend");
  }
  get canUndo(): boolean {
    return this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }
  undo(): void {
    if (!this.canUndo) return;
    this.show(this.history.undo(this.now), "undo");
  }
  redo(): void {
    if (!this.canRedo) return;
    this.show(this.history.redo(this.now), "redo");
  }
  /** Keeps what is not kept yet, and rejects when the browser does not. */
  async settled(): Promise<void> {
    clearTimeout(this.timer);
    if (this.unkept) await this.keep();
    else await this.keeping;
  }

  private step(work: W, tag: string, by: Way): void {
    this.history.push(this.now, tag);
    this.show(work, by);
  }

  private show(work: W | undefined, by: Way): void {
    if (!work) return;
    const before = this.now;
    this.current = this.o.fit(work);
    this.unkept = true;
    clearTimeout(this.timer);
    const keep = () => {
      this.keep().catch(() => {
        if (!this.told) this.o.lost();
        this.told = true;
      });
    };
    if (this.o.quiet === 0) keep();
    else this.timer = setTimeout(keep, this.o.quiet);
    this.o.changed(before, by);
  }

  /** One after the other, and only the newest: packing a large work may take a while. */
  private keep(): Promise<void> {
    this.keeping ??= (async () => {
      // Not before `keeping` is set, and once for all changes of the same moment.
      await Promise.resolve();
      try {
        while (this.unkept) {
          this.unkept = false;
          await this.o.store.keep(this.o.key, await this.o.pack(this.now));
        }
      } catch (e) {
        // Asked again, it tries again.
        this.unkept = true;
        throw e;
      } finally {
        this.keeping = undefined;
      }
    })();
    return this.keeping;
  }
}

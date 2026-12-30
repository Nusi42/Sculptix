// The work that is open, small or large, with undo, kept for the next visit.
import type { Store } from "./database.ts";
import { History } from "./history.ts";
import { keptJson } from "./store.ts";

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
  /** Runs after every change; `before` is how it was. */
  changed: (before: W) => void;
  /** How many steps undo takes back, and within how many ms the same change again is one step. */
  steps: number;
  together: number;
  /** How many ms it stays unchanged before it is kept: 0, unless packing takes long. */
  quiet: number;
  /** Runs once, when the browser does not keep the work. */
  lost: () => void;
}

export class OpenWork<W extends object> {
  private current: W;
  private readonly o: Opening<W>;
  private readonly history: History<W>;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The keeping that runs now; it goes on until nothing is left to keep. */
  private keeping: Promise<void> | undefined;
  private unkept = false;
  private told = false;

  private constructor(o: Opening<W>, first: W) {
    this.o = o;
    this.current = first;
    this.history = new History<W>({ steps: o.steps, together: o.together });
  }

  /** Goes on with the work of the last visit. */
  static async start<W extends object>(o: Opening<W>): Promise<OpenWork<W>> {
    const packed =
      (await o.store.kept(o.key)) ?? (o.earlier === undefined ? undefined : keptJson(o.earlier));
    let work: W | undefined;
    if (packed !== undefined)
      try {
        work = await o.unpack(packed);
      } catch {
        // It cannot be read any more: begin anew.
      }
    const open = new OpenWork(o, o.fit(work ?? (await o.first())));
    // A phone may close a page that nobody looks at without another word.
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) open.settled().catch(() => undefined);
      });
    return open;
  }

  get now(): W {
    return this.current;
  }
  /** Shows another work; steps with the same tag in quick succession are one. */
  open(work: W, tag = ""): void {
    this.history.push(this.current, tag);
    this.show(work);
  }
  /** Changes a part; the same parts changed again at once are one step. */
  change(part: Partial<W>, tag = Object.keys(part).join()): void {
    this.open({ ...this.current, ...part }, tag);
  }
  /** Changes a part that is no step to undo, such as a result that came later. */
  amend(part: Partial<W>): void {
    this.show({ ...this.current, ...part });
  }
  get canUndo(): boolean {
    return this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }
  undo(): void {
    this.show(this.history.undo(this.current));
  }
  redo(): void {
    this.show(this.history.redo(this.current));
  }
  /** Keeps what is not kept yet, and rejects when the browser does not. */
  async settled(): Promise<void> {
    clearTimeout(this.timer);
    if (this.unkept) await this.keep();
    else await this.keeping;
  }

  private show(work: W | undefined): void {
    if (!work) return;
    const before = this.current;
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
    this.o.changed(before);
  }

  /** One after the other, and only the newest: packing a large work may take a while. */
  private keep(): Promise<void> {
    this.keeping ??= (async () => {
      // Not before `keeping` is set, and once for all changes of the same moment.
      await Promise.resolve();
      try {
        while (this.unkept) {
          this.unkept = false;
          await this.o.store.keep(this.o.key, await this.o.pack(this.current));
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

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
  /** Whether a change is one of what the program had chosen: see `untouched`. Without this every one is. */
  touched?: (before: W, after: W) => boolean;
  /**
   * Whether work that a version without `untouched` kept is still what the program had chosen:
   * asked until it is kept anew, as then it is known. Without this it is not.
   */
  wasUntouched?: (work: W) => boolean;
  /** How many steps undo takes back; the same change again within a second is one. */
  steps: number;
  /** How many ms it stays unchanged before it is kept: 0, unless packing takes long. */
  quiet: number;
  /** Runs once, when the browser does not keep the work. */
  lost: () => void;
}

/** Where `untouched` is kept, which is no part of the work itself. */
const besides = (key: string) => `${key}: untouched`;

export class OpenWork<W extends object> {
  /** Settles once `now` is there; rejects when `first` does. */
  readonly ready: Promise<void>;
  private current: W | undefined;
  private readonly o: Opening<W>;
  private readonly history: History<{ work: W; untouched: boolean }>;
  private usual = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The keeping that runs now; it goes on until nothing is left to keep. */
  private keeping: Promise<void> | undefined;
  /** How many of it run: a second one begins when the page is left. */
  private writing = 0;
  private unkept = false;
  /** Whether what is kept could not be read: it may be there, and is not written over. */
  private unread = false;
  /** Counts what is kept, as the newest may overtake one that is still being packed. */
  private made = 0;
  private stored = 0;
  private told = false;

  private constructor(o: Opening<W>) {
    this.o = o;
    this.history = new History({ steps: o.steps });
    this.ready = this.begin();
    // Who does not wait for it is not told; `open` and `start` hear of it.
    this.ready.catch(() => undefined);
    // A phone may close a page that nobody looks at without another word.
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) this.leave();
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
    const { key, earlier, unpack, first, fit } = this.o;
    // Both at once, before the work is unpacked: another page may keep other work meanwhile.
    const both = () => Promise.all([this.read(key), this.read(besides(key))]);
    const [before, known] = await both()
      // Once more, as the browser may only have been busy.
      .catch(both)
      .catch(() => {
        this.unread = true;
        return [undefined, undefined];
      });
    const packed = before ?? (earlier === undefined ? undefined : keptJson(earlier));
    let work: W | undefined;
    if (packed !== undefined)
      try {
        work = await unpack(packed);
      } catch {
        // It cannot be read any more: begin anew.
      }
    // A first visit begins with what the program chose.
    const now = fit(work ?? (await first()));
    this.usual = work === undefined || (typeof known === "boolean" ? known : this.looksUsual(now));
    this.current = now;
  }

  private read(key: string): Promise<unknown> {
    const { store } = this.o;
    return store.read ? store.read(key) : store.kept(key);
  }

  /** Of work from before there was a mark. */
  private looksUsual(work: W): boolean {
    try {
      return this.o.wasUntouched?.(work) === true;
    } catch {
      // Better a list that stays than a page that does not start.
      return false;
    }
  }

  get isReady(): boolean {
    return this.current !== undefined;
  }
  get now(): W {
    if (!this.current) throw new Error("the work is not there yet");
    return this.current;
  }
  /**
   * Whether what the program chose for this user, such as the usual filaments, is still that: see
   * `touched`. It may then be exchanged with `amend`. Undo brings it back with the work.
   */
  get untouched(): boolean {
    return this.usual;
  }
  /** Shows another work, at once or when the first is there; steps with the same tag in quick succession are one. */
  async open(work: W, tag = "", untouched = false): Promise<void> {
    if (!this.current) await this.ready;
    this.step(work, tag, "open", untouched);
  }
  /** Changes a part; the same parts changed again at once are one step. */
  change(part: Partial<W>, tag = Object.keys(part).join(), untouched?: boolean): void {
    const next = { ...this.now, ...part };
    const still = this.usual && this.o.touched?.(this.now, next) === false;
    this.step(next, tag, "change", untouched ?? still);
  }
  /** Changes a part that is no step to undo, such as a result that came later. */
  amend(part: Partial<W>): void {
    this.show({ work: { ...this.now, ...part }, untouched: this.usual }, "amend");
  }
  get canUndo(): boolean {
    return this.history.canUndo;
  }
  get canRedo(): boolean {
    return this.history.canRedo;
  }
  undo(): void {
    if (!this.canUndo) return;
    this.show(this.history.undo(this.whole), "undo");
  }
  redo(): void {
    if (!this.canRedo) return;
    this.show(this.history.redo(this.whole), "redo");
  }
  /** Keeps what is not kept yet, and rejects when the browser does not. */
  async settled(): Promise<void> {
    clearTimeout(this.timer);
    // Once more when something newer took the place of what was waited for.
    while (this.unkept || this.keeping)
      try {
        await (this.unkept ? this.keep() : this.keeping);
      } catch (e) {
        if (this.unkept && !this.keeping) throw e;
      }
  }

  private get whole(): { work: W; untouched: boolean } {
    return { work: this.now, untouched: this.usual };
  }
  private step(work: W, tag: string, by: Way, untouched: boolean): void {
    this.history.push(this.whole, tag);
    this.show({ work, untouched }, by);
  }

  private show(next: { work: W; untouched: boolean } | undefined, by: Way): void {
    if (!next) return;
    const before = this.now;
    this.current = this.o.fit(next.work);
    this.usual = next.untouched;
    this.unkept = true;
    clearTimeout(this.timer);
    const keep = () => {
      this.tell(this.keep());
    };
    if (this.o.quiet === 0) keep();
    else this.timer = setTimeout(keep, this.o.quiet);
    this.o.changed(before, by);
  }

  /** Tells once when the browser does not keep it. */
  private tell(keeping: Promise<void>): void {
    keeping.catch(() => {
      if (!this.told) this.o.lost();
      this.told = true;
    });
  }

  /** The page may be gone the next moment: the newest does not wait for the one before it. */
  private leave(): void {
    clearTimeout(this.timer);
    if (this.unkept) this.tell(this.keep(true));
  }

  /** One after the other, and only the newest: packing a large work may take a while. */
  private keep(atOnce = false): Promise<void> {
    const before = this.keeping;
    if (before && !(atOnce && this.unkept)) return before;
    // What failed does not matter once the newest is kept, by whichever of them.
    const both = Promise.allSettled([before, this.writeAll(atOnce)]).then((all) => {
      const failed = all.find((one) => one.status === "rejected");
      if (failed && this.unkept) throw failed.reason;
    });
    this.keeping = both;
    return both;
  }

  private async writeAll(atOnce: boolean): Promise<void> {
    this.writing++;
    try {
      // Not before `keeping` is set, and once for all changes of the same moment.
      if (!atOnce) await Promise.resolve();
      while (this.unkept) await this.write();
    } finally {
      if (--this.writing === 0) this.keeping = undefined;
    }
  }

  private async write(): Promise<void> {
    this.unkept = false;
    const { usual } = this;
    const nth = ++this.made;
    const { store, key } = this.o;
    try {
      const made = this.o.pack(this.now);
      // Where it need not wait it does not: see `leave`.
      const packed = made instanceof Promise ? ((await made) as unknown) : made;
      if (this.unread) {
        if ((await this.read(key)) !== undefined) throw new Error("other work is kept there");
        this.unread = false;
      }
      if (nth < this.stored) return;
      this.stored = nth;
      // Always together: another page may have kept another work with another mark.
      await store.keep(key, packed, { [besides(key)]: usual });
    } catch (e) {
      // A newer one is on its way or comes next, and tells how that went.
      if (nth < this.made || this.unkept) return;
      // Asked again, it tries again.
      this.unkept = true;
      throw e;
    }
  }
}

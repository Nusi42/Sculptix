// The steps that undo takes back. It holds whatever the app hands in, such as its
// whole work, and never changes it; where that is kept is the app's business.

export class History<T> {
  private back: T[] = [];
  private forth: T[] = [];
  private last = { tag: "", at: 0 };
  private readonly steps: number;
  private readonly together: number;

  /**
   * `steps` is how many are kept. Changes with the same tag are one step when no
   * more than `together` milliseconds lie between them, `Infinity` for however long.
   */
  constructor(o: { steps: number; together: number }) {
    this.steps = o.steps;
    this.together = o.together;
  }

  /** Before a change: `before` is how it was. An empty tag always makes a step. */
  push(before: T, tag: string): void {
    const at = performance.now();
    if (tag === "" || tag !== this.last.tag || at - this.last.at > this.together) {
      this.back.push(before);
      if (this.back.length > this.steps) this.back.shift();
    }
    this.last = { tag, at };
    this.forth = [];
  }

  get canUndo(): boolean {
    return this.back.length > 0;
  }

  get canRedo(): boolean {
    return this.forth.length > 0;
  }

  /** What to show instead of `now`; undefined when there is no step. */
  undo(now: T): T | undefined {
    return this.step(this.back, this.forth, now);
  }

  redo(now: T): T | undefined {
    return this.step(this.forth, this.back, now);
  }

  private step(from: T[], to: T[], now: T): T | undefined {
    if (from.length === 0) return undefined;
    to.push(now);
    this.last = { tag: "", at: 0 };
    return from.pop();
  }
}

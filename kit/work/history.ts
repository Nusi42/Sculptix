// The steps that undo takes back. It holds whatever the app hands in, such as its
// whole work, and never changes it; where that is kept is the app's business.

/** In ms: a pull at a slider is one step, coming back to it later another. */
const TOGETHER = 1000;

export class History<T> {
  private back: T[] = [];
  private forth: T[] = [];
  private last = { tag: "", at: 0 };
  private readonly steps: number;

  /**
   * `steps` is how many are kept. Changes with the same tag are one step when they follow
   * each other within a second.
   */
  constructor(o: { steps: number }) {
    this.steps = o.steps;
  }

  /** Before a change: `before` is how it was. An empty tag always makes a step. */
  push(before: T, tag: string): void {
    const at = performance.now();
    if (tag === "" || tag !== this.last.tag || at - this.last.at > TOGETHER) {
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

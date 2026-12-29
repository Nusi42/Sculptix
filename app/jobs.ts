// Workers that do one thing at a time; only the newest question of a kind counts.
import EngineWorker from "./worker.ts?worker&inline";
import type { AnswerTo, Request } from "./worker.ts";

export class Superseded extends Error {}

export class Desk {
  private worker: Worker | undefined;
  private busy: { failed: (e: Error) => void } | undefined;
  private waiting: { run: () => void; failed: (e: Error) => void } | undefined;
  /** A build that nobody waits for any more is stopped; a preview is quick enough to finish. */
  private readonly impatient: boolean;

  constructor(impatient: boolean) {
    this.impatient = impatient;
  }

  ask<R extends Request>(request: R): Promise<AnswerTo<R["do"]>> {
    this.waiting?.failed(new Superseded());
    this.waiting = undefined;
    if (this.busy && this.impatient) this.stop();
    return new Promise((done, failed) => {
      const run = () => {
        this.worker ??= new EngineWorker();
        const worker = this.worker;
        this.busy = { failed };
        const free = () => {
          this.busy = undefined;
          const next = this.waiting;
          this.waiting = undefined;
          next?.run();
        };
        worker.onmessage = (e: MessageEvent<{ ok: AnswerTo<R["do"]> } | { error: string }>) => {
          free();
          if ("error" in e.data) failed(new Error(e.data.error));
          else done(e.data.ok);
        };
        worker.onerror = () => {
          this.worker?.terminate();
          this.worker = undefined;
          free();
          failed(
            new Error("This was too much for the browser. A smaller or coarser print may work."),
          );
        };
        worker.postMessage(request);
      };
      if (this.busy) this.waiting = { run, failed };
      else run();
    });
  }

  stop(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.busy?.failed(new Superseded());
    this.busy = undefined;
  }
}

// The page's side of a worker that does one thing at a time. The worker answers
// every message with one of its own, `{ ok }` or `{ error }`.

/** A question that a newer one took the place of. The user need not hear of it. */
export class Superseded extends Error {}

export type Reply = { ok: unknown } | { error: string };

export interface DeskOptions {
  /**
   * What happens to a question while the worker is busy: `every` one gets its turn;
   * only the `newest` does; the newest gets it `at once`, and what is being done is
   * stopped.
   */
  answers: "every" | "newest" | "at once";
}

interface Job {
  request: unknown;
  done: (v: unknown) => void;
  failed: (e: Error) => void;
}

/** `Answers` has the kind of each question (`do`) and what is answered to it. */
export class Desk<Request extends { do: string }, Answers extends Record<Request["do"], unknown>> {
  private worker: Worker | undefined;
  private busy: Job | undefined;
  private waiting: Job[] = [];
  private readonly make: () => Worker;
  private readonly answers: DeskOptions["answers"];

  constructor(make: () => Worker, { answers }: DeskOptions) {
    this.make = make;
    this.answers = answers;
  }

  ask<R extends Request>(request: R): Promise<Answers[R["do"]]> {
    if (this.answers !== "every") {
      for (const job of this.waiting.splice(0)) job.failed(new Superseded());
      if (this.answers === "at once") this.stop();
    }
    return new Promise((done, failed) => {
      this.waiting.push({ request, done: done as (v: unknown) => void, failed });
      this.next();
    });
  }

  /** Gives up what is being done; what waits comes next. */
  stop(): void {
    const { busy } = this;
    if (!busy) return;
    this.end();
    busy.failed(new Superseded());
    this.next();
  }

  private end(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.busy = undefined;
  }

  private next(): void {
    if (this.busy) return;
    const job = this.waiting.shift();
    if (!job) return;
    this.busy = job;
    this.worker ??= this.start();
    this.worker.postMessage(job.request);
  }

  private start(): Worker {
    const worker = this.make();
    worker.onmessage = (e: MessageEvent<Reply>) => {
      const job = this.busy;
      this.busy = undefined;
      if (e.data && "error" in e.data) job?.failed(new Error(e.data.error));
      else job?.done(e.data.ok);
      this.next();
    };
    // It answers its own errors; one that arrives here ended it, as a lack of memory does.
    worker.onerror = () => {
      const job = this.busy;
      this.end();
      job?.failed(
        new Error("This was too much for the browser. A smaller or coarser print may work."),
      );
      this.next();
    };
    return worker;
  }
}

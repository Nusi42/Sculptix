// The worker's side of a `Desk`.
import { messageOf } from "./message.ts";

/** Answers every question of the page with what `answer` gives, or with what went wrong. */
export function serve<
  Request extends { do: string },
  Answers extends Record<Request["do"], unknown>,
>(answer: (request: Request) => Answers[Request["do"]] | Promise<Answers[Request["do"]]>): void {
  addEventListener("message", (e: MessageEvent<Request>) => {
    // Also what `answer` throws before its first wait becomes an answer, or the page waits for ever.
    void (async () => {
      try {
        postMessage({ ok: await answer(e.data) });
      } catch (error) {
        postMessage({ error: messageOf(error) });
      }
    })();
  });
}

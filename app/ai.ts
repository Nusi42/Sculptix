// Asks the AI, and gives it its files the first time.
import type { Grid, Pixels } from "../engine/raster.ts";
import type { AiAnswer, AiRequest } from "./ai.worker.ts";
import AiWorker from "./ai.worker.ts?worker&inline";

type Name = keyof typeof AI_FILES;
type Question = AiRequest extends infer R ? (R extends unknown ? Omit<R, "id"> : never) : never;

let worker: Worker | undefined;
let next = 1;
const waiting = new Map<number, { done: (v: Grid | true) => void; failed: (e: Error) => void }>();

function ask(question: Question, transfer: Transferable[] = []): Promise<Grid | true> {
  if (!worker) {
    worker = new AiWorker();
    worker.addEventListener("message", (e: MessageEvent<AiAnswer>) => {
      const one = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if ("error" in e.data) one?.failed(new Error(e.data.error));
      else one?.done(e.data.ok);
    });
    // It answers its own errors; one that arrives here ended it, as a lack of memory does.
    worker.addEventListener("error", () => {
      worker?.terminate();
      worker = undefined;
      // The next one gets its files anew.
      given.clear();
      looked = undefined;
      for (const { failed } of waiting.values())
        failed(new Error("The AI stopped: this may be too much for the browser."));
      waiting.clear();
    });
  }
  const id = next++;
  const to = worker;
  return new Promise((done, failed) => {
    waiting.set(id, { done, failed });
    to.postMessage({ ...question, id }, transfer);
  });
}

/** From inside the page, or, on the website, from beside it. */
async function packed(name: string): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
  const inside = document.querySelector(`script[data-ai="${name}"]`);
  if (inside) {
    const text = inside.textContent;
    inside.remove();
    // In pieces: a string this long is not decoded in one go everywhere.
    const PIECE = 4 << 20;
    let at = 0;
    return new ReadableStream({
      pull(to) {
        if (at >= text.length) {
          to.close();
          return;
        }
        const raw = atob(text.slice(at, at + PIECE));
        at += PIECE;
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        to.enqueue(bytes);
      },
    });
  }
  // A browser says only "Failed to fetch", in English.
  const answer = await fetch(`./ai/${name}`).catch(() => undefined);
  if (!answer?.ok || !answer.body) throw new Error("The AI's files could not be loaded.");
  return answer.body;
}

const given = new Map<Name, Promise<unknown>>();
function give(...names: Name[]): Promise<unknown> {
  return Promise.all(
    names.map((name) => {
      let one = given.get(name);
      if (!one) {
        one = (async () => {
          const stream = (await packed(AI_FILES[name])).pipeThrough(
            new DecompressionStream("deflate-raw"),
          );
          const bytes = await new Response(stream).arrayBuffer();
          await ask({ do: "file", name, bytes }, [bytes]);
        })();
        given.set(name, one);
        // A failed download may be tried again.
        one.catch(() => given.delete(name));
      }
      return one;
    }),
  );
}

export async function estimateDepth(picture: Pixels): Promise<Grid> {
  await give("runtime", "depth");
  return (await ask({ do: "depth", picture })) as Grid;
}

let looked: { picture: Pixels; ready: Promise<unknown> } | undefined;

/** Has the AI look at a picture; what goes wrong is told when it is asked something. */
export function lookAt(picture: Pixels): void {
  if (looked?.picture === picture) return;
  const ready = give("runtime", "encoder", "decoder").then(() => ask({ do: "look", picture }));
  looked = { picture, ready };
  ready.catch(() => (looked = undefined));
}

/** The mask of what the points are on. The first question about a picture takes longest. */
export async function selectAt(
  picture: Pixels,
  points: { x: number; y: number; on: boolean }[],
  /** How many sizes larger than what is likeliest meant. */
  larger = 0,
): Promise<Grid> {
  lookAt(picture);
  await looked?.ready;
  return (await ask({ do: "select", points, larger })) as Grid;
}

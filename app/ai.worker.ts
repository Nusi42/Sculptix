// The AI, off the page's thread: how near things are (Depth Anything V2), and
// what belongs to the thing clicked on (SlimSAM). Everything stays on this device.
import * as ort from "onnxruntime-web/wasm";
import { grid, normalized, type Grid, type Pixels } from "../engine/raster.ts";
import { messageOf } from "../kit/work/message.ts";

type Name = keyof typeof AI_FILES;
export type AiRequest =
  | { id: number; do: "file"; name: Name; bytes: ArrayBuffer }
  | { id: number; do: "depth"; picture: Pixels }
  | { id: number; do: "look"; picture: Pixels }
  | { id: number; do: "select"; points: { x: number; y: number; on: boolean }[]; larger: number };
export type AiAnswer = { id: number } & ({ ok: Grid | true } | { error: string });

const files = new Map<Name, ArrayBuffer>();
const sessions = new Map<Name, Promise<ort.InferenceSession>>();

function session(name: Exclude<Name, "runtime">): Promise<ort.InferenceSession> {
  let made = sessions.get(name);
  if (!made) {
    const bytes = files.get(name);
    const runtime = files.get("runtime");
    if (!bytes || !runtime) throw new Error("The AI's files are missing.");
    ort.env.wasm.wasmBinary = runtime;
    // More than one thread needs a server that isolates the page; a file has none.
    ort.env.wasm.numThreads = globalThis.crossOriginIsolated ? 4 : 1;
    ort.env.logLevel = "error";
    made = ort.InferenceSession.create(new Uint8Array(bytes));
    sessions.set(name, made);
    // One that failed may be tried again.
    made.then(
      () => files.delete(name),
      () => sessions.delete(name),
    );
  }
  return made;
}

const MEAN = [0.485, 0.456, 0.406];
const SPREAD = [0.229, 0.224, 0.225];

/** The picture `w` by `h` points large in the corner of a field, as the models want it. */
function tensorOf(p: Pixels, w: number, h: number, width = w, height = h): ort.Tensor {
  const whole = new OffscreenCanvas(p.width, p.height);
  whole.getContext("2d")?.putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  const small = new OffscreenCanvas(width, height).getContext("2d");
  if (!small) throw new Error("no canvas");
  small.fillStyle = "#fff";
  small.fillRect(0, 0, w, h);
  small.imageSmoothingQuality = "high";
  small.drawImage(whole, 0, 0, w, h);
  const { data } = small.getImageData(0, 0, width, height);
  const n = width * height;
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++)
    if (data[i * 4 + 3] > 0)
      for (let k = 0; k < 3; k++) out[k * n + i] = (data[i * 4 + k] / 255 - MEAN[k]) / SPREAD[k];
  return new ort.Tensor("float32", out, [1, 3, height, width]);
}

async function depth(p: Pixels): Promise<Grid> {
  const model = await session("depth");
  // Sides in steps of 14 points, about 518 for the shorter one, as it was trained.
  const long = Math.max(p.width, p.height) / Math.min(p.width, p.height);
  const scale = (518 / Math.min(p.width, p.height)) * (long > 1.8 ? 1.8 / long : 1);
  const side = (v: number) => Math.max(14, Math.round((v * scale) / 14) * 14);
  const { predicted_depth: found } = await model.run({
    pixel_values: tensorOf(p, side(p.width), side(p.height)),
  });
  const [, height, width] = found.dims;
  return normalized(grid(width, height, Float32Array.from(found.data as Float32Array)), 0.001);
}

/** The side of the field the selecting model looks at, and of the masks it gives. */
const FIELD = 1024;
const MASK = 256;
let seen: { features: ort.InferenceSession.ReturnType; scale: number } | undefined;

async function look(p: Pixels): Promise<true> {
  const model = await session("encoder");
  await session("decoder");
  const scale = FIELD / Math.max(p.width, p.height);
  const [w, h] = [Math.round(p.width * scale), Math.round(p.height * scale)];
  seen = undefined;
  const features = await model.run({ pixel_values: tensorOf(p, w, h, FIELD, FIELD) });
  seen = { features, scale };
  size = { width: w, height: h };
  return true;
}
let size = { width: FIELD, height: FIELD };

/** A soft mask of what the points are on: above 0 is inside. */
async function select(
  points: { x: number; y: number; on: boolean }[],
  larger: number,
): Promise<Grid> {
  const model = await session("decoder");
  if (!seen) throw new Error("The picture was not looked at yet.");
  const { features, scale } = seen;
  const n = points.length;
  const at = Float32Array.from(points.flatMap(({ x, y }) => [x * scale, y * scale]));
  const kinds = BigInt64Array.from(points, (p) => (p.on ? 1n : 0n));
  const { iou_scores: scores, pred_masks: masks } = await model.run({
    image_embeddings: features.image_embeddings,
    image_positional_embeddings: features.image_positional_embeddings,
    input_points: new ort.Tensor("float32", at, [1, 1, n, 2]),
    input_labels: new ort.Tensor("int64", kinds, [1, 1, n]),
  });
  const sure = [...(scores.data as Float32Array)];
  const all = masks.data as Float32Array;
  const area = sure.map((_, k) => {
    let n = 0;
    for (let i = k * MASK * MASK; i < (k + 1) * MASK * MASK; i++) if (all[i] > 0) n++;
    return n;
  });
  // The likeliest at first; asked again, the next larger one, and after the largest the smallest.
  const order = sure.map((_, k) => k).sort((a, b) => area[a] - area[b]);
  const likely = sure.indexOf(Math.max(...sure));
  const best = order[(order.indexOf(likely) + larger) % order.length];
  // Only the part of the field that the picture covers.
  const width = Math.max(1, Math.round((size.width / FIELD) * MASK));
  const height = Math.max(1, Math.round((size.height / FIELD) * MASK));
  const out = grid(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) out.at[y * width + x] = all[best * MASK * MASK + y * MASK + x];
  return out;
}

async function answer(r: AiRequest): Promise<AiAnswer> {
  try {
    if (r.do === "file") {
      files.set(r.name, r.bytes);
      return { id: r.id, ok: true };
    }
    const ok =
      r.do === "depth"
        ? await depth(r.picture)
        : r.do === "look"
          ? await look(r.picture)
          : await select(r.points, r.larger);
    return { id: r.id, ok };
  } catch (e) {
    return { id: r.id, error: messageOf(e) };
  }
}

// One after the other: a session takes only one question at a time.
let last: Promise<void> = Promise.resolve();
addEventListener("message", (e: MessageEvent<AiRequest>) => {
  last = last.then(async () => {
    postMessage(await answer(e.data));
  });
});

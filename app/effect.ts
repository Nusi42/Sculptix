// What the setting in use does, in a small picture over the view: before and after on the
// picture itself, a cut through the relief, or a drawing of what is too small to see.
import type { Design } from "../engine/design.ts";
import { clamp, sampleAt, type Grid } from "../engine/raster.ts";
import { h } from "../kit/ui/dom.ts";
import type { Preview } from "./worker.ts";
import { formatLength } from "../kit/print/lengths.ts";
import { unit } from "./units.ts";

/** Points of the small picture for each pixel of the page. */
const SHARP = 2;
const [WIDE, HIGH] = [260, 130];

type Seen = Pick<Preview, "heights" | "seen" | "step">;
interface State extends Seen {
  design: Design;
  /** The number in the row, with its unit. */
  said: string;
}

/** Those whose effect shows on the print from the front, */
const COMPARED = new Set([
  ...["light", "contrast", "saturation"],
  ...["smallest", "colours", "stack", "detail", "layer-detail"],
]);
/** and among them those whose step shows the picture and not the print. */
const ALWAYS = new Set(["light", "contrast", "saturation"]);
/** Those that move heights, */
const CUT = new Set([
  "depth",
  "lean",
  "squash",
  "curve",
  "smooth",
  "steps",
  "lift",
  "strength",
  "round",
]);
/** and those that cannot be seen on the print at all. */
const DRAWN: Record<string, (s: Design) => SVGSVGElement> = {
  play: ({ play }) => playDrawing(play),
  layer: ({ layer }) => stepsDrawing(layer, layer),
  first: ({ layer, first }) => stepsDrawing(layer, first, true),
  skin: ({ skin }) => skinDrawing(skin),
};

export class Effect {
  private before: State | undefined;
  /** Where it changes most; it stays there while the setting is used. */
  private place: { x: number; y: number } | undefined;
  private around = 0;

  /** What to show for a setting; `first` is true before it changes anything. */
  of(row: HTMLElement, first: boolean, design: Design, now?: Preview): Element | undefined {
    const key = row.dataset.key ?? "";
    const drawing = DRAWN[key];
    if (drawing) return drawing(design);
    if (now && key === "fineness") {
      if (first || this.around !== now.heights.width) {
        this.around = now.heights.width;
        this.place = richest(now.heights, design);
      }
      return surface(now, design, this.place);
    }
    if (!now || !(COMPARED.has(key) || CUT.has(key))) return undefined;
    const state: State = {
      design,
      said: said(row),
      heights: now.heights,
      seen: now.seen,
      step: now.step,
    };
    if (first) {
      this.before = state;
      this.place = undefined;
    }
    const { before } = this;
    const { width, height } = now.heights;
    const same =
      !before ||
      before.heights === now.heights ||
      before.heights.width !== width ||
      before.heights.height !== height;
    if (same) return ALWAYS.has(key) ? whole(state) : undefined;
    if (CUT.has(key)) return cutThrough(before, state);
    this.place ??= mostChanged(before, state);
    return this.place ? sideBySide(before, state, this.place) : whole(state);
  }
}

/** The number a row shows, as it is written there. */
function said(row: HTMLElement): string {
  const field = row.querySelector<HTMLInputElement>("input:not([type=range])");
  return field ? `${field.value} ${row.querySelector(".unit")?.textContent ?? ""}`.trim() : "";
}

/** A point of the print as it looks with light from the upper left, 0 to 255. */
function painter({ heights, seen, design }: State): (x: number, y: number) => number[] {
  const { width, height, at } = heights;
  const mm = design.width / width;
  return (x, y) => {
    const [px, py] = [clamp(x, 0, width - 1), clamp(y, 0, height - 1)];
    const i = py * width + px;
    const right = (at[px < width - 1 ? i + 1 : i] - at[i]) / mm;
    const down = (at[py < height - 1 ? i + width : i] - at[i]) / mm;
    const lit = (right * 0.5 + down * 0.6 + 0.75) / Math.hypot(right, down, 1);
    const shade = design.style === "lithophane" ? 1 : 0.35 + 0.8 * Math.max(0, lit);
    return [0, 1, 2].map((k) => seen.data[i * 4 + k] * shade);
  };
}

/** Draws a part of the print; `scale` is points of the picture for each point drawn. */
function drawn(state: State, wide: number, high: number, x0: number, y0: number, scale: number) {
  const canvas = h("canvas", { width: wide, height: high });
  const data = new ImageData(wide, high);
  const colour = painter(state);
  // Several points in one are their mean, as noise would look calmer otherwise than it is.
  const n = Math.max(1, Math.min(4, Math.round(scale)));
  for (let y = 0; y < high; y++)
    for (let x = 0; x < wide; x++) {
      const sum = [0, 0, 0];
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const c = colour(
            Math.floor(x0 + (x + i / n) * scale),
            Math.floor(y0 + (y + j / n) * scale),
          );
          for (let k = 0; k < 3; k++) sum[k] += c[k];
        }
      data.data.set([...sum.map((v) => v / (n * n)), 255], (y * wide + x) * 4);
    }
  canvas.getContext("2d")?.putImageData(data, 0, 0);
  return canvas;
}

const figure = (inside: Element[], words: string[]) =>
  h(
    "figure",
    { "aria-hidden": "true" },
    h("div", {}, ...inside),
    ...(words.length > 0 ? [h("figcaption", {}, ...words.map((w) => h("span", {}, w)))] : []),
  );

function whole(state: State): Element {
  const { width, height } = state.heights;
  const scale = Math.max(width / (WIDE * SHARP), height / (HIGH * 1.5 * SHARP));
  return figure(
    [drawn(state, Math.round(width / scale), Math.round(height / scale), 0, 0, scale)],
    [],
  );
}

/** How much of the print the comparison shows: a part this wide, in points of the picture. */
const partOf = ({ width }: Grid) => Math.max(40, Math.round(width / 4));

function mostChanged(a: State, b: State): { x: number; y: number } | undefined {
  const { width, height } = b.heights;
  const [one, other] = [painter(a), painter(b)];
  const part = partOf(b.heights);
  const step = Math.max(1, Math.round(width / 240));
  const tile = part / 4;
  const [cols, rows] = [Math.ceil(width / tile), Math.ceil(height / tile)];
  const sums = new Float32Array(cols * rows);
  let all = 0;
  for (let y = 0; y < height; y += step)
    for (let x = 0; x < width; x += step) {
      const [c, d] = [one(x, y), other(x, y)];
      const off = Math.abs(c[0] - d[0]) + Math.abs(c[1] - d[1]) + Math.abs(c[2] - d[2]);
      if (off < 6) continue;
      all += off;
      sums[Math.floor(y / tile) * cols + Math.floor(x / tile)] += off;
    }
  if (all === 0) return undefined;
  let best = { x: 0, y: 0, sum: -1 };
  for (let r = 0; r <= Math.max(0, rows - 4); r++)
    for (let c = 0; c <= Math.max(0, cols - 4); c++) {
      let sum = 0;
      for (let j = r; j < Math.min(rows, r + 4); j++)
        for (let i = c; i < Math.min(cols, c + 4); i++) sum += sums[j * cols + i];
      if (sum > best.sum) best = { x: c * tile, y: r * tile, sum };
    }
  return {
    x: clamp(best.x, 0, Math.max(0, width - part)),
    y: clamp(best.y, 0, Math.max(0, height - part)),
  };
}

function sideBySide(a: State, b: State, { x, y }: { x: number; y: number }): Element {
  const wide = (WIDE / 2) * SHARP;
  const scale = partOf(b.heights) / wide;
  return figure(
    [a, b].map((state) => drawn(state, wide, wide, x, y, scale)),
    [a.said, b.said],
  );
}

/** So many mm of the surface are shown to tell how fine it is. */
const CLOSE_UP = 16;

/** The place with the most fine structure. */
function richest({ width, height, at }: Grid, s: Design): { x: number; y: number } {
  const part = Math.min(width, height, Math.ceil((CLOSE_UP * width) / s.width));
  let best = { x: 0, y: 0, sum: -1 };
  for (let y = 0; y + part <= height; y += Math.ceil(part / 3))
    for (let x = 0; x + part <= width; x += Math.ceil(part / 3)) {
      let sum = 0;
      for (let j = y + 1; j < y + part - 1; j += 2)
        for (let i = x + 1; i < x + part - 1; i += 2) {
          const k = j * width + i;
          const bent = 4 * at[k] - at[k - 1] - at[k + 1] - at[k - width] - at[k + width];
          // One steep edge says little about how fine something is.
          sum += Math.min(0.1, Math.abs(bent));
        }
      if (sum > best.sum) best = { x, y, sum };
    }
  return best;
}

/** The surface as the picture has it, and as it is built from flat pieces of the size set. */
function surface(
  { heights, step }: Seen,
  design: Design,
  { x: x0, y: y0 } = { x: 0, y: 0 },
): Element {
  const size = (WIDE / 2) * SHARP;
  const mm = design.width / heights.width;
  const wide = Math.min(CLOSE_UP, design.width);
  const height = (x: number, y: number) => sampleAt(heights, x0 + x / mm, y0 + y / mm);
  const one = (step: number) => {
    const canvas = h("canvas", { width: size, height: size });
    const data = new ImageData(size, size);
    for (let v = 0; v < size; v++)
      for (let u = 0; u < size; u++) {
        const [x, y] = [(u / size) * wide, (v / size) * wide];
        const [a, b] = [Math.floor(x / step) * step, Math.floor(y / step) * step];
        // Two triangles in each square, as in the file.
        const lower = x - a + (y - b) > step;
        const [c, d] = lower ? [a + step, b + step] : [a, b];
        const at = height(c, d);
        const [e, f] = [height(lower ? a : a + step, d), height(c, lower ? b : b + step)];
        const right = (lower ? at - e : e - at) / step;
        const down = (lower ? at - f : f - at) / step;
        const lit = (right * 0.5 + down * 0.6 + 0.75) / Math.hypot(right, down, 1);
        const shade = 60 + 190 * Math.max(0, lit);
        data.data.set([shade, shade * 0.97, shade * 0.92, 255], (v * size + u) * 4);
      }
    canvas.getContext("2d")?.putImageData(data, 0, 0);
    return canvas;
  };
  return figure([one(Math.min(mm, step)), one(step)], ["", mmText(step)]);
}

/** The heights along the line whose shape changes most: before thin, now filled. */
function cutThrough(a: State, b: State): Element {
  const { width, height } = b.heights;
  let [line, most] = [Math.floor(height / 2), -1];
  for (let y = 0; y < height; y += 2) {
    // Rising as a whole tells less than rising here and not there.
    const by = Array.from({ length: Math.ceil(width / 2) }, (_, x) => {
      const i = y * width + x * 2;
      return b.heights.at[i] - a.heights.at[i];
    });
    const mean = by.reduce((all, v) => all + v, 0) / by.length;
    const sum = by.reduce((all, v) => all + Math.abs(v - mean), 0);
    if (sum > most * 1.02) [line, most] = [y, sum];
  }
  const row = ({ heights }: State) => heights.at.subarray(line * width, (line + 1) * width);
  const [old, now] = [row(a), row(b)];
  let top = 0.1;
  for (const v of old) top = Math.max(top, v);
  for (const v of now) top = Math.max(top, v);
  const path = (at: Float32Array) =>
    Array.from({ length: WIDE }, (_, x) => {
      const v = at[Math.min(width - 1, Math.floor((x / WIDE) * width))];
      return `${x} ${(HIGH - (v / top) * (HIGH - 12)).toFixed(1)}`;
    }).join("L");
  return figure(
    [
      svg(
        shape("path", { class: "body", d: `M0 ${HIGH}L${path(now)}L${WIDE} ${HIGH}Z` }),
        shape("path", { class: "old", d: `M${path(old)}` }),
        shape("path", { class: "lit-line", d: `M${path(now)}` }),
      ),
    ],
    [a.said, b.said],
  );
}

// ---- Drawings with a measure ---------------------------------------------------------------

type Attributes = Record<string, string | number>;
function shape(name: string, attributes: Attributes, text = ""): SVGElement {
  const e = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) e.setAttribute(key, String(value));
  e.textContent = text;
  return e;
}
function svg(...inside: SVGElement[]): SVGSVGElement {
  const e = shape("svg", { viewBox: `0 0 ${WIDE} ${HIGH}`, "aria-hidden": "true" });
  e.append(...inside);
  return e as SVGSVGElement;
}
/** Finer than `length` says it: these are parts of a millimetre. */
const mmText = (v: number) => `${formatLength(v, unit())} ${unit()}`;
const text = (x: number, y: number, words: string) =>
  shape("text", { x, y, "text-anchor": "middle" }, words);
/** A measure between two heights, with a stroke at each end. */
const upright = (x: number, y0: number, y1: number) =>
  shape("path", { class: "dim", d: `M${x - 5} ${y0}h10M${x - 5} ${y1}h10M${x} ${y0}V${y1}` });

/** The key of a tile in the gap of the next, seen from behind; the play is drawn larger. */
function playDrawing(play: number): SVGSVGElement {
  const gap = 1 + play * 30;
  const key = (by: number) => `M100 ${45 - by}L${160 + by} ${28 - by}V${102 + by}L100 ${85 + by}`;
  return svg(
    shape("path", { class: "other", d: "M100 0H260V130H100Z" }),
    shape("path", { class: "gap", d: `${key(gap)}Z` }),
    shape("path", { class: "body", d: `M0 0H99V45L160 28V102L99 85V130H0Z` }),
    shape("path", { class: "dim", d: `M${160 + gap} 65h22M138 65h22` }),
    text(215, 70, mmText(play)),
  );
}

/** A slope as it is printed: in steps, one for each layer. */
function stepsDrawing(layer: number, measured: number, first = false): SVGSVGElement {
  // 2.4 mm of the print over the height of the drawing.
  const scale = HIGH / 2.4;
  const bottom = first ? measured : layer;
  const steps: string[] = [];
  let y = HIGH - bottom * scale;
  let x = 60;
  steps.push(`M${x} ${HIGH}V${y}`);
  while (y > 0) {
    x += layer * scale * 1.3;
    y -= layer * scale;
    steps.push(`H${x}V${y}`);
  }
  const low = first ? HIGH : HIGH - bottom * scale;
  const high = low - measured * scale;
  return svg(
    shape("path", { class: "body", d: `${steps.join("")}H${WIDE}V${HIGH}Z` }),
    ...(first ? [shape("path", { class: "lit", d: `M60 ${HIGH}V${high}H${WIDE}V${HIGH}Z` })] : []),
    upright(44, low, high),
    text(60, 24, mmText(measured)),
  );
}

/** The colour lies on the body like a skin. */
function skinDrawing(skin: number): SVGSVGElement {
  // 6 mm of the print over the height of the drawing.
  const deep = (skin * HIGH) / 6;
  const hill = (y: number) => `C70 ${y} 80 ${y - 30} 130 ${y - 30}S190 ${y} 260 ${y}`;
  return svg(
    shape("path", { class: "body", d: `M0 50${hill(50)}V130H0Z` }),
    shape("path", {
      class: "lit",
      d: `M0 50${hill(50)}V${50 + deep}C190 ${50 + deep} 180 ${20 + deep} 130 ${20 + deep}S70 ${50 + deep} 0 ${50 + deep}Z`,
    }),
    upright(130, 20, 20 + deep),
    text(200, 24, mmText(skin)),
  );
}

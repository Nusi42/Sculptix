// The frame that says what is kept of the picture, with handles, over the flat picture.
import { dragged, LEAST, shaped, type Frame, type Handle } from "../engine/crop.ts";
import { clamp } from "../engine/raster.ts";
import { h, svg } from "../kit/ui/dom.ts";
import { does } from "./icons.ts";
import { t } from "./lang.ts";
import { work } from "./state.ts";
import type { View } from "./view.ts";

const HANDLES: Handle[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
];
const RATIOS: readonly (readonly [string, number])[] = [
  ["1 : 1", 1],
  ["5 : 4", 5 / 4],
  ["4 : 3", 4 / 3],
  ["3 : 2", 3 / 2],
  ["16 : 9", 16 / 9],
  ["A4", Math.SQRT2],
];

export class Crop {
  readonly layer = svg("svg", { id: "crop" });
  /** What the bar above the picture shows meanwhile. */
  readonly options: HTMLElement[];
  private readonly view: View;
  private frame: Frame = { x0: 0, y0: 0, x1: 1, y1: 1 };
  /** What the ratios are cut from, so that one after the other does not make it smaller. */
  private from: Frame = this.frame;
  private ratio: number | undefined;
  private upright = false;
  private readonly list = h("select", { "aria-label": t("Proportions") });
  private readonly text = h("span", { class: "unit" });
  private readonly dark = svg("path", { class: "dark", "fill-rule": "evenodd" });
  private readonly inside = svg("path", { class: "inside" });
  private readonly thirds = svg("path", { class: "thirds" });
  private readonly grips = HANDLES.map(([x, y]) =>
    svg("rect", { class: "grip", width: 12, height: 12, "data-x": x, "data-y": y }),
  );

  constructor(view: View, apply: () => void, leave: () => void) {
    this.view = view;
    this.layer.append(this.dark, this.inside, this.thirds, ...this.grips);
    this.layer.toggleAttribute("hidden", true);
    this.list.append(
      h("option", { value: "" }, t("Free")),
      h("option", { value: "own" }, t("As the picture")),
      ...RATIOS.map(([name, value]) => h("option", { value }, name)),
    );
    this.list.addEventListener("change", () => {
      this.reshape();
    });
    this.options = [
      this.list,
      does("swap", t("Upright or wide"), () => {
        this.upright = !this.upright;
        this.reshape();
      }),
      this.text,
      h("span", { class: "gap" }),
      does("cross", t("Cancel"), leave, {}, "Esc"),
      does("check", t("Crop"), apply, { class: "square main", id: "apply-crop" }, "Enter"),
    ];
    for (const e of [this.inside, ...this.grips]) this.listen(e);
    this.layer.addEventListener("wheel", (e) => {
      e.preventDefault();
      view.zoom(Math.exp(clamp(e.deltaY, -200, 200) * 0.0012), e.clientX, e.clientY);
    });
    this.inside.addEventListener("dblclick", apply);
    // Also while the list of proportions has the focus; a button has its own Enter.
    addEventListener("keydown", (e) => {
      if (!this.active || (e.key !== "Enter" && e.key !== "Escape")) return;
      if (e.target instanceof HTMLButtonElement && e.key === "Enter") return;
      if (e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Enter") apply();
      else leave();
    });
  }

  get active(): boolean {
    return !this.layer.hasAttribute("hidden");
  }

  /** Begins with what is selected, or with everything. */
  start(selected: Uint8Array | undefined): void {
    const { width, height } = work().picture;
    let f: Frame = { x0: 0, y0: 0, x1: width, y1: height };
    if (selected) {
      f = { x0: width, y0: height, x1: 0, y1: 0 };
      selected.forEach((v, i) => {
        if (!v) return;
        const [x, y] = [i % width, Math.floor(i / width)];
        f.x0 = Math.min(f.x0, x);
        f.y0 = Math.min(f.y0, y);
        f.x1 = Math.max(f.x1, x + 1);
        f.y1 = Math.max(f.y1, y + 1);
      });
    }
    this.frame = this.from = f;
    this.list.value = "";
    this.ratio = undefined;
    this.upright = height > width;
    this.layer.toggleAttribute("hidden", false);
    this.draw();
  }

  stop(): void {
    this.layer.toggleAttribute("hidden", true);
  }

  /** What is kept, in whole points. */
  get result(): { x: number; y: number; width: number; height: number } {
    const p = work().picture;
    const x = Math.round(clamp(this.frame.x0, 0, p.width - LEAST));
    const y = Math.round(clamp(this.frame.y0, 0, p.height - LEAST));
    return {
      x,
      y,
      width: Math.min(p.width - x, Math.round(this.frame.x1 - this.frame.x0)),
      height: Math.min(p.height - y, Math.round(this.frame.y1 - this.frame.y0)),
    };
  }

  draw(): void {
    if (!this.active) return;
    const f = this.frame;
    const p = work().picture;
    const at = (x: number, y: number) =>
      this.view
        .placeOf(x - 0.5, y - 0.5)
        .map((v) => v.toFixed(1))
        .join(" ");
    const box = (b: Frame) =>
      `M${at(b.x0, b.y0)}L${at(b.x1, b.y0)}L${at(b.x1, b.y1)}L${at(b.x0, b.y1)}Z`;
    this.dark.setAttribute("d", box({ x0: 0, y0: 0, x1: p.width, y1: p.height }) + box(f));
    this.inside.setAttribute("d", box(f));
    const third = (k: number, a: number, b: number) => a + ((b - a) * k) / 3;
    this.thirds.setAttribute(
      "d",
      [1, 2]
        .map((k) => {
          const [x, y] = [third(k, f.x0, f.x1), third(k, f.y0, f.y1)];
          return `M${at(x, f.y0)}L${at(x, f.y1)}M${at(f.x0, y)}L${at(f.x1, y)}`;
        })
        .join(""),
    );
    HANDLES.forEach(([hx, hy], i) => {
      const x = hx < 0 ? f.x0 : hx > 0 ? f.x1 : (f.x0 + f.x1) / 2;
      const y = hy < 0 ? f.y0 : hy > 0 ? f.y1 : (f.y0 + f.y1) / 2;
      const [px, py] = this.view.placeOf(x - 0.5, y - 0.5);
      this.grips[i].setAttribute("x", String(px - 6));
      this.grips[i].setAttribute("y", String(py - 6));
    });
    const { width, height } = this.result;
    this.text.textContent = `${width} × ${height}`;
  }

  private reshape(): void {
    const { width, height } = work().picture;
    const { value } = this.list;
    const own = Math.max(width, height) / Math.min(width, height);
    const wide = value === "own" ? own : Number(value);
    this.ratio = value === "" ? undefined : this.upright ? 1 / wide : wide;
    this.frame = this.ratio === undefined ? this.from : shaped(this.from, this.ratio);
    this.draw();
  }

  private listen(e: SVGElement): void {
    let last: { x: number; y: number } | undefined;
    e.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      e.setPointerCapture(event.pointerId);
      last = this.view.place(event.clientX, event.clientY);
    });
    e.addEventListener("pointermove", (event) => {
      const to = last && this.view.place(event.clientX, event.clientY);
      if (!last || !to) return;
      const p = work().picture;
      const f = this.frame;
      if (e === this.inside) {
        const dx = clamp(to.x - last.x, -f.x0, p.width - f.x1);
        const dy = clamp(to.y - last.y, -f.y0, p.height - f.y1);
        this.frame = { x0: f.x0 + dx, y0: f.y0 + dy, x1: f.x1 + dx, y1: f.y1 + dy };
        last = to;
      } else {
        const handle = HANDLES[this.grips.indexOf(e as SVGRectElement)];
        this.frame = dragged(f, handle, { x: to.x + 0.5, y: to.y + 0.5 }, p, this.ratio);
      }
      if (this.ratio === undefined) this.from = this.frame;
      this.draw();
    });
    const up = () => (last = undefined);
    e.addEventListener("pointerup", up);
    e.addEventListener("pointercancel", up);
  }
}

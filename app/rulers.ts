// Rulers along the object, so that 60 cm do not look like 15.
import { h } from "../kit/ui/dom.ts";
import { MM_PER_INCH } from "../kit/print/lengths.ts";
import { length, unit } from "./units.ts";
import type { View } from "./view.ts";

const NS = "http://www.w3.org/2000/svg";
/** How far they are from the object, and how close their marks may get, in pixels. */
const [OFF, CLOSE] = [12, 4];

export class Rulers {
  readonly element = h("div", { id: "rulers", "aria-hidden": "true" });
  private readonly view: View;
  private readonly line = document.createElementNS(NS, "path");
  private readonly words = [0, 1].map(() => h("p", { class: "size" }));

  /** Whether something to read lies below the object: then its width is told above it. */
  private readonly below: () => boolean;

  constructor(view: View, below: () => boolean) {
    this.view = view;
    this.below = below;
    const svg = document.createElementNS(NS, "svg");
    svg.append(this.line);
    this.element.append(svg, ...this.words);
  }

  draw(): void {
    const size = this.view.extent;
    this.element.hidden = !size;
    if (!size) return;
    const { x0, y0, x1, y1 } = size;
    const at = this.view.onPage();
    const [left, right] = [at(x0, y0), at(x1, y0)];
    const mm = (x1 - x0) / Math.max(1, Math.hypot(right[0] - left[0], right[1] - left[1]));
    const off = OFF * mm;
    // Marks every centimetre or inch, and longer ones every ten; only these when they get too close.
    const one = unit() === "in" ? MM_PER_INCH : 10;
    const each = [one, one * 10, one * 100].find((v) => v / mm >= CLOSE) ?? one * 100;
    const parts: string[] = [];
    const stroke = (...all: [number, number][]) =>
      parts.push(
        `M${all
          .map(([x, y]) =>
            at(x, y)
              .map((v) => v.toFixed(1))
              .join(" "),
          )
          .join("L")}`,
      );
    const [edge, out] = this.below() ? [y1, off] : [y0, -off];
    stroke([x0, edge + out], [x1, edge + out]);
    if (!this.view.showsBall) stroke([x0 - off, y0], [x0 - off, y1]);
    const marks = (long: number) =>
      Array.from({ length: Math.floor(long / each + 1e-6) + 1 }, (_, i) => i);
    const tall = (i: number) => off * (i % 10 === 0 ? 0.7 : i % 5 === 0 ? 0.5 : 0.3);
    for (const i of marks(x1 - x0))
      stroke([x0 + i * each, edge + out], [x0 + i * each, edge + out - Math.sign(out) * tall(i)]);
    for (const i of this.view.showsBall ? [] : marks(y1 - y0))
      stroke([x0 - off, y0 + i * each], [x0 - off + tall(i), y0 + i * each]);
    stroke([x1, edge + out], [x1, edge + out * 0.3]);
    if (!this.view.showsBall) stroke([x0 - off, y1], [x0 - off * 0.3, y1]);
    else stroke([x0, edge + out], [x0, edge + out * 0.3]);
    this.line.setAttribute("d", parts.join(""));
    const say = (e: HTMLElement, long: number, x: number, y: number) => {
      const [a, b] = at(x, y);
      const text = length(long);
      // All of the number stays in sight, and clear of the buttons in the corner.
      const half = 4 + text.length * 4;
      const [wide, high] = [this.element.clientWidth, this.element.clientHeight];
      let u = Math.min(wide - half, Math.max(half, a));
      const v = Math.min(high - 8, Math.max(16, b));
      const corner = document.getElementById("corner");
      if (corner && v > corner.offsetTop - 4) {
        const [left, right] = [corner.offsetLeft, corner.offsetLeft + corner.offsetWidth];
        if (u + half > left && u - half < right) u = left > wide / 3 ? left - half : right + half;
      }
      e.style.left = `${u.toFixed(1)}px`;
      e.style.top = `${v.toFixed(1)}px`;
      e.textContent = text;
    };
    say(this.words[0], x1 - x0, (x0 + x1) / 2, edge + out * 1.2);
    // A ball is as deep as it is wide.
    const ball = this.view.showsBall;
    this.words[1].hidden = ball;
    say(this.words[1], y1 - y0, x0 - off * 1.2, (y0 + y1) / 2);
  }
}

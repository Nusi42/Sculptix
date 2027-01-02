// Small drawings for the inset: what a setting measures, and how something was before and
// is now. The styles for the kinds of shapes are in inset.css.
import { clamp } from "../print/numbers.ts";
import { svg } from "./dom.ts";

/** The size of every drawing in its own units; a phone shows it smaller. */
export const [WIDE, HIGH] = [260, 150];

/**
 * What a shape is: `body` is the thing itself, `room` what is empty in it, `opening` a hole
 * through it, `other` what is around it, `lit` the place that the setting is about. Of
 * lines, `line` is an edge, `guide` a help, `dim` a measure and `lit-line` the place.
 */
export type Kind =
  "body" | "room" | "opening" | "other" | "lit" | "line" | "guide" | "dim" | "lit-line";

export const path = (kind: Kind, d: string): SVGElement => svg("path", { class: kind, d });
export const rect = (kind: Kind, x: number, y: number, wide: number, high: number): SVGElement =>
  svg("rect", { class: kind, x, y, width: Math.max(0, wide), height: Math.max(0, high) });
export const word = (
  x: number,
  y: number,
  text: string,
  anchor: "start" | "middle" | "end" = "middle",
): SVGElement => svg("text", { x, y, "text-anchor": anchor }, text);
export const between = (least: number, value: number, most: number): number =>
  clamp(value, least, most);

/** A line between two places with a stroke at each end, and what it measures. */
export function across(
  x1: number,
  x2: number,
  y: number,
  text: string,
  below = false,
): SVGElement[] {
  return [
    path("dim", `M${x1} ${y}H${x2}M${x1} ${y - 5}v10M${x2} ${y - 5}v10`),
    word(between(28, (x1 + x2) / 2, WIDE - 28), below ? y + 19 : y - 8, text),
  ];
}
export function upright(
  y1: number,
  y2: number,
  x: number,
  text: string,
  left = false,
): SVGElement[] {
  return [
    path("dim", `M${x} ${y1}V${y2}M${x - 5} ${y1}h10M${x - 5} ${y2}h10`),
    word(left ? x - 9 : x + 9, (y1 + y2) / 2 + 5, text, left ? "end" : "start"),
  ];
}

/** The shapes as one drawing. Its words are said by the setting itself. */
export const drawing = (...shapes: readonly SVGElement[]): SVGSVGElement =>
  svg("svg", { viewBox: `0 0 ${WIDE} ${HIGH}`, "aria-hidden": "true" }, ...shapes);

/** Something to look at in any unit, around 0, 0. */
export interface Look {
  width: number;
  height: number;
  shapes: () => readonly SVGElement[];
}

/**
 * How it was, an arrow, and how it is, both to the same scale: for what a number does not
 * tell, as the shape of something. Only one while nothing changed; `now` is undefined when
 * there is nothing left of it.
 */
export function beforeAndNow(was: Look, now: Look | undefined, changed: boolean): SVGSVGElement {
  const most = (side: "width" | "height") => Math.max(was[side], changed ? (now?.[side] ?? 0) : 0);
  const fit = (wide: number, high: number) =>
    Math.min(wide / Math.max(most("width"), 1e-6), high / Math.max(most("height"), 1e-6));
  // Beside each other or, where that is larger, below each other.
  const beside = fit(110, 136) >= fit(244, 60);
  const scale = !changed ? fit(244, 136) : beside ? fit(110, 136) : fit(244, 60);
  const at = (look: Look | undefined, x: number, y: number) =>
    svg("g", { transform: `translate(${x} ${y}) scale(${scale})` }, ...(look?.shapes() ?? []));
  if (!changed) return drawing(at(was, WIDE / 2, HIGH / 2));
  return drawing(
    beside ? at(was, 62, 75) : at(was, 130, 35),
    path("dim", beside ? "M123 75h14m-5 -5 5 5 -5 5" : "M130 68v14m-5 -5 5 5 5 -5"),
    beside ? at(now, 198, 75) : at(now, 130, 115),
  );
}

/** Remembers how something was when its setting came into use. */
export class Before<T> {
  private kept: { of: string; was: T } | undefined;

  /**
   * How `of` was. `first` is what the inset's `content` is told: then, and when it is about
   * something else than before, `now` is what will have been. While there was nothing yet, it waits.
   */
  was(of: string, first: boolean, now: T): T {
    if (first || this.kept?.of !== of || this.kept.was === undefined) this.kept = { of, was: now };
    return this.kept.was;
  }
}

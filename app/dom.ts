// Small helpers to make and find elements.

import { SPOKEN, t } from "./lang.ts";

type Attributes = Record<string, string | number | boolean | undefined>;

function dress<E extends Element>(e: E, attributes: Attributes, children: (Node | string)[]): E {
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    const text = value === true ? "" : String(value);
    e.setAttribute(key, SPOKEN.has(key) ? t(text) : text);
  }
  e.append(...children.map((c) => (typeof c === "string" ? t(c) : c)));
  return e;
}

export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] => dress(document.createElement(tag), attributes, children);

export const svg = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: (Node | string)[]
): SVGElementTagNameMap[K] =>
  dress(document.createElementNS("http://www.w3.org/2000/svg", tag), attributes, children);

/** The element of the page with this id. */
export function byId<E extends HTMLElement>(id: string, type: abstract new () => E): E {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`the page has no ${id}`);
  return found;
}

/** Where a pointer is in the drawing's own coordinates, y down; undefined while it is not shown. */
export const placeIn = (root: SVGSVGElement, e: PointerEvent): DOMPoint | undefined => {
  const m = root.getScreenCTM();
  return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : undefined;
};

/** Follows the pointer that went down on a shape; `end` hears whether it was let go or taken away. */
export function follow(
  shape: SVGElement,
  e: PointerEvent,
  move: (now: PointerEvent) => void,
  end: (letGo: boolean) => void,
): void {
  shape.setPointerCapture(e.pointerId);
  const held = new AbortController();
  const { signal } = held;
  const stop = (now: PointerEvent) => {
    held.abort();
    end(now.type === "pointerup");
  };
  shape.addEventListener("pointermove", move, { signal });
  shape.addEventListener("pointerup", stop, { signal });
  shape.addEventListener("pointercancel", stop, { signal });
}

/** Which way an arrow key moves something in a drawing, up to the back; undefined for other keys. */
export function arrowWay(key: string, step: number): [number, number] | undefined {
  const ways: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, step],
    ArrowDown: [0, -step],
  };
  return ways[key];
}

/** Puts a new drawing into its box; the keyboard stays on the piece with the same `name`. */
export function redraw(box: HTMLElement, drawing: SVGElement, name = "aria-label"): void {
  const held = box.contains(document.activeElement)
    ? document.activeElement?.getAttribute(name)
    : null;
  box.replaceChildren(drawing);
  if (held) box.querySelector<SVGElement>(`[${name}="${CSS.escape(held)}"]`)?.focus();
}

/** Makes a drawn shape work like a checkbox, with the mouse and the keyboard. */
export function toggles(
  shape: SVGElement,
  label: string,
  on: boolean,
  flip: () => void,
  /** Its name in the design. */
  piece: string,
): SVGElement {
  dress(
    shape,
    {
      role: "checkbox",
      tabindex: 0,
      "aria-label": label,
      "aria-checked": String(on),
      "data-piece": piece,
    },
    [],
  );
  shape.addEventListener("click", flip);
  shape.addEventListener("keydown", (e) => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    flip();
  });
  return shape;
}

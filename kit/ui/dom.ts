// Small helpers to make and find elements. Nothing here translates: what an app
// hands in is shown as it is, as it may be something the user wrote.

export type Attributes = Record<string, string | number | boolean | undefined>;

function dress<E extends Element>(e: E, attributes: Attributes, children: (Node | string)[]): E {
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    e.setAttribute(key, value === true ? "" : String(value));
  }
  e.append(...children);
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

/** A button that does something. */
export function button(
  label: string | Node,
  act: () => void,
  attributes: Attributes = {},
): HTMLButtonElement {
  const b = h("button", { type: "button", ...attributes }, label);
  b.addEventListener("click", act);
  return b;
}

/** The element of the page with this id. */
export function byId<E extends HTMLElement>(id: string, type: abstract new () => E): E {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`the page has no ${id}`);
  return found;
}

/** The first element of this kind, where the page has one of it, such as its header. */
export function byTag<K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] {
  const found = document.querySelector(tag);
  if (!found) throw new Error(`the page has no ${tag}`);
  return found;
}

/** Where a pointer is in the drawing's own coordinates, y down; undefined while it is not shown. */
export const placeIn = (root: SVGSVGElement, e: PointerEvent): DOMPoint | undefined => {
  const m = root.getScreenCTM();
  return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : undefined;
};

/** Follows the pointer that went down on a shape; `end` hears whether it was let go or taken away. */
export function follow(
  shape: Element & GlobalEventHandlers,
  e: PointerEvent,
  move: (now: PointerEvent) => void,
  end: (letGo: boolean) => void,
): void {
  shape.setPointerCapture(e.pointerId);
  const held = new AbortController();
  const { signal } = held;
  // A second finger is none of its business.
  const same = (act: (now: PointerEvent) => void) => (now: PointerEvent) => {
    if (now.pointerId === e.pointerId) act(now);
  };
  const stop = same((now) => {
    held.abort();
    end(now.type === "pointerup");
  });
  // Escape takes back what is being pulled, and nothing else.
  const leave = (key: KeyboardEvent) => {
    if (key.key !== "Escape") return;
    key.preventDefault();
    key.stopPropagation();
    held.abort();
    end(false);
  };
  document.addEventListener("keydown", leave, { signal, capture: true });
  shape.addEventListener("pointermove", same(move), { signal });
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

/**
 * Tells whether a field holds text that was not taken yet. Then Ctrl+Z belongs to
 * the field; in any other the app's own undo is meant, though it has the focus.
 */
export function typing(
  root: Document | HTMLElement = document,
): (field: EventTarget | null) => boolean {
  const unfinished = new WeakSet<EventTarget>();
  root.addEventListener("input", (e) => {
    const field = e.target;
    const text =
      field instanceof HTMLInputElement && ["text", "number", "search"].includes(field.type);
    if (text || field instanceof HTMLTextAreaElement) unfinished.add(field);
  });
  for (const done of ["change", "focusout"])
    root.addEventListener(done, (e) => {
      if (e.target) unfinished.delete(e.target);
    });
  return (field) => field !== null && unfinished.has(field);
}

/** What is pressed, as long as a click on it may follow. */
let pressed: { on: Element; pulled: boolean; x: number; y: number } | undefined;
const waiting = new Map<object, () => void>();
function release(): void {
  pressed = undefined;
  const all = [...waiting.values()];
  waiting.clear();
  for (const each of all) each();
}
/**
 * Runs what moves the page once no click is on its way any more: a field that is left because
 * something below it is pressed would otherwise push that away before the click arrives. Of
 * what waits for the same `of` only the last runs.
 */
export function afterClick(of: object, run: () => void): void {
  if (pressed) waiting.set(of, run);
  else run();
}
// From the beginning, as the first press may be the one that counts; without a page there is none.
if (typeof document !== "undefined") {
  let timer = 0;
  const on = (names: readonly string[], heard: (e: Event) => void) => {
    for (const name of names) addEventListener(name, heard, { capture: true, passive: true });
  };
  on(["pointerdown", "mousedown"], (e) => {
    clearTimeout(timer);
    const { target, clientX: x, clientY: y } = e as MouseEvent;
    if (!(target instanceof Element)) return;
    const control = target.closest("button, label, a, summary");
    const pulled = !control && target.closest("canvas, svg, .handle, input[type=range]") !== null;
    pressed = { on: control ?? target, pulled, x, y };
  });
  // The click has found its place by now, and what it does is to be seen at once.
  on(["click"], () => {
    clearTimeout(timer);
    release();
  });
  // Where none follows.
  on(["pointerup", "mouseup", "pointercancel", "contextmenu", "dragend"], () => {
    clearTimeout(timer);
    timer = window.setTimeout(release);
  });
  on(["pointermove"], (e) => {
    if (!pressed) return;
    const { buttons, clientX, clientY } = e as PointerEvent;
    const { on, pulled, x, y } = pressed;
    // What is pulled gets no click, and its changes are to be seen meanwhile.
    const gone = pulled
      ? Math.hypot(clientX - x, clientY - y) > 4
      : !on.contains(document.elementFromPoint(clientX, clientY));
    // Without a button it was let go outside of the window.
    if (gone || buttons === 0) release();
  });
}

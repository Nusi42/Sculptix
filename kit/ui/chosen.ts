// Handles to pull the sides of the thing that is chosen in a drawing. They are laid over it, in
// pixels of the page, so they are as large as a finger or a mouse needs whatever its scale is.
import { h } from "./dom.ts";

/** Where something is seen, in pixels from the upper left corner of what the parts lie in. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Where a part of a drawing is seen in what the handles lie in. */
export function boxOf(part: Element, within: Element): Box {
  const [all, one] = [within.getBoundingClientRect(), part.getBoundingClientRect()];
  return { x: one.x - all.x, y: one.y - all.y, width: one.width, height: one.height };
}
/** Which sides a handle pulls: -1 is the left or upper one, 1 the right or lower one, 0 none. */
export type Pulled = readonly [across: -1 | 0 | 1, down: -1 | 0 | 1];

const ALL: readonly Pulled[] = [
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
/** In pixels: how large the place is that takes the pointer, as in `view.css`. */
const MOUSE = 20;
const FINGER = 44;
/** A side has a handle of its own where that leaves room to take the thing itself. */
const ROOMY = 56;
/** Smaller than this it has one handle, outside of it. */
const SMALL = 28;
/** With all four corners at least so much is left between them, to take the thing itself. */
const INSIDE = 20;

const byFinger = () => matchMedia("(pointer: coarse)").matches;
const between = ([low, high]: readonly [number, number], side: -1 | 0 | 1) =>
  low + ((high - low) * (side + 1)) / 2;
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

/**
 * Handles on the sides and corners; for a finger, and on small things, a single one just outside
 * the corner that faces the middle of the view, where there is room to pull it to. With `every`
 * there are always all four corners, as a frame around a part of a picture needs them. They are
 * for the pointer only: the program has to offer the same with controls, too. `pull` begins what
 * `follow` in `dom.ts` goes on with.
 */
export function handles(
  pull: (sides: Pulled, e: PointerEvent, handle: HTMLElement) => void,
  { every = false }: { every?: boolean } = {},
) {
  /** The one that is pulled stays, whichever corner faces the middle by then. */
  let held: { sides: Pulled; by: number } | undefined;
  for (const end of ["pointerup", "pointercancel"] as const)
    addEventListener(
      end,
      (e) => {
        if (e.pointerId === held?.by) held = undefined;
      },
      { capture: true },
    );
  const all = ALL.map((sides) => {
    const [across, down] = sides;
    const way =
      across === 0 ? "ns" : down === 0 ? "ew" : across === down ? "nwse" : ("nesw" as const);
    const handle = h("span", {
      class: "handle",
      "aria-hidden": "true",
      "data-sides": sides.join(),
    });
    handle.style.cursor = `${way}-resize`;
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || held) return;
      e.preventDefault();
      // What lies below would take it for its own.
      e.stopPropagation();
      // What was typed counts first; later it would overwrite what is pulled.
      const { activeElement } = document;
      if (activeElement instanceof HTMLInputElement) activeElement.blur();
      held = { sides, by: e.pointerId };
      pull(sides, e, handle);
    });
    return { sides, handle };
  });
  const element = h("div", { class: "handles", hidden: true }, ...all.map((a) => a.handle));
  return {
    element,
    /** Puts them around a box, or away; `within` is how large the view is. */
    place: (box: Box | undefined, within: { width: number; height: number }) => {
      element.hidden = !box;
      if (!box) return;
      const finger = byFinger();
      const size = finger ? FINGER : MOUSE;
      const single = !every && (finger || Math.min(box.width, box.height) < SMALL);
      element.classList.toggle("by-finger", finger);
      const x = ends(box.x, box.width, within.width);
      const y = ends(box.y, box.height, within.height);
      /** Where the two corners of one direction lie. */
      function ends(from: number, long: number, all: number): readonly [number, number] {
        const [low, high] = [size / 2, all - size / 2];
        // Around what fills the view they would lie outside.
        const seen = (n: number) => clamp(n, low, high);
        if (single) return [seen(from - size * 0.35), seen(from + long + size * 0.35)];
        if (!every) return [from, from + long];
        const apart = size + INSIDE;
        const out = Math.max(0, (apart - long) / 2);
        const first = Math.min(seen(from - out), high - apart);
        return [first, Math.max(seen(from + long + out), first + apart)];
      }
      const facing = (from: number, long: number, all: number) =>
        from + long / 2 > all / 2 ? -1 : 1;
      const across = facing(box.x, box.width, within.width);
      const down = facing(box.y, box.height, within.height);
      const only = held?.sides ?? ALL.find((sides) => sides[0] === across && sides[1] === down);
      const roomy = every && finger ? 3 * FINGER : ROOMY;
      for (const { sides, handle } of all) {
        const [across, down] = sides;
        handle.hidden = single
          ? sides !== only
          : (across === 0 && box.width < roomy) || (down === 0 && box.height < roomy);
        handle.style.left = `${between(x, across)}px`;
        handle.style.top = `${between(y, down)}px`;
      }
    },
  };
}

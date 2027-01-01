// On a small screen the settings can make room for the view: a tap folds them away, a drag
// sizes them. layout.css has the rules for `--settings` on the page's `main` and for the class
// `folded` on its body; a program with a layout of its own needs these too.
import { button } from "./dom.ts";
import type { Say } from "./filament.ts";
import { COMMON, draw } from "./icons.ts";

/** Dragged to less than this share of the page they fold; more than the other they never take. */
const LEAST = 0.12;
const MOST = 0.7;
/** For `matchMedia`: the settings lie below the view, as in layout.css. */
export const BELOW = "(max-width: 760px)";
/** For `matchMedia`: a phone, held either way, as in layout.css and frame.css. */
export const PHONE = `${BELOW}, (max-height: 500px)`;

export interface Folding {
  t: Say;
  /** The part of the program that is open at first. */
  part: string;
  /** Which share of the page the settings of a part take until they are dragged. */
  share: (part: string) => number;
}

/** The button belongs into the area below the view: `first` of `exportArea`. */
export function foldable(main: HTMLElement, { t, part, share }: Folding) {
  const shares = new Map<string, number>();
  let now = part;
  /** `below` is how much lies between the finger and the settings. */
  let from: { id: number; y: number; below: number; moved: boolean } | undefined;
  const size = () => {
    const of = shares.get(now) ?? share(now);
    main.style.setProperty("--settings", `${(of * 100).toFixed(1)}%`);
  };
  const fold = (away: boolean) => {
    document.body.classList.toggle("folded", away);
    b.ariaExpanded = String(!away);
  };
  const b = button(
    draw(COMMON.fold),
    () => {
      fold(b.ariaExpanded === "true");
    },
    {
      ...{ id: "fold", class: "square", "aria-label": t("Settings"), title: t("Settings") },
      ...{ "aria-expanded": "true", "aria-controls": "settings" },
    },
  );
  b.addEventListener("pointerdown", (e) => {
    if (from || e.button !== 0) return;
    const { bottom } = (b.closest("footer") ?? b).getBoundingClientRect();
    from = { id: e.pointerId, y: e.clientY, below: bottom - e.clientY, moved: false };
    b.setPointerCapture(e.pointerId);
  });
  b.addEventListener("pointermove", (e) => {
    if (from?.id !== e.pointerId || (!from.moved && Math.abs(e.clientY - from.y) < 8)) return;
    // Beside the view there is nothing to size.
    if (!matchMedia(BELOW).matches) return;
    from.moved = true;
    const box = main.getBoundingClientRect();
    // The button stays under the finger.
    const to = (box.bottom - e.clientY - from.below) / box.height;
    fold(to < LEAST);
    if (to < LEAST) return;
    shares.set(now, Math.min(MOST, to));
    size();
  });
  b.addEventListener("pointerup", (e) => {
    if (from?.id !== e.pointerId) return;
    dragged = from.moved;
    from = undefined;
  });
  b.addEventListener("pointercancel", () => (from = undefined));
  // The click that ends a drag means nothing.
  let dragged = false;
  b.addEventListener(
    "click",
    (e) => {
      if (dragged && e.detail > 0) e.stopImmediatePropagation();
      dragged = false;
    },
    { capture: true },
  );
  size();
  return {
    button: b,
    /** Brings the settings back. */
    open: (): void => {
      fold(false);
    },
    /** Another part of the program is open, whose settings have a size of their own. */
    at: (part: string): void => {
      now = part;
      size();
    },
  };
}

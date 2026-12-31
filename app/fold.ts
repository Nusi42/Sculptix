// On a small screen the settings can make room for the view: a tap folds them away, a drag sizes them.
import { t } from "./lang.ts";
import { icon } from "./icons.ts";
import { button } from "../kit/ui/dom.ts";

/** How much of the page the settings take at first: more where they are the work. */
const SHARES: Record<string, number> = {
  picture: 0.32,
  relief: 0.32,
  colours: 0.36,
  object: 0.32,
  print: 0.36,
};
const LEAST = 0.12;
const MOST = 0.7;

/** The button for it, and what brings the settings back. */
export function foldable(main: HTMLElement): {
  button: HTMLButtonElement;
  open: () => void;
  /** Another step, which has a size of its own. */
  at: (step: string) => void;
} {
  /** `below` is how much lies between the finger and the settings. */
  let from: { y: number; below: number; moved: boolean } | undefined;
  const shares = { ...SHARES };
  let step = "picture";
  const size = () => {
    main.style.setProperty("--settings", `${(shares[step] * 100).toFixed(1)}%`);
  };
  const fold = (away: boolean) => {
    document.body.classList.toggle("folded", away);
    b.ariaExpanded = String(!away);
  };
  const b = button(
    icon("fold"),
    () => {
      fold(b.ariaExpanded === "true");
    },
    { id: "fold", class: "square", "aria-label": t("Settings"), title: t("Settings") },
  );
  b.ariaExpanded = "true";
  b.setAttribute("aria-controls", "settings");
  b.addEventListener("pointerdown", (e) => {
    const { bottom } = (b.closest("footer") ?? b).getBoundingClientRect();
    from = { y: e.clientY, below: bottom - e.clientY, moved: false };
    b.setPointerCapture(e.pointerId);
  });
  b.addEventListener("pointermove", (e) => {
    if (!from || (!from.moved && Math.abs(e.clientY - from.y) < 8)) return;
    // Beside the view there is nothing to size.
    const box = main.getBoundingClientRect();
    if (getComputedStyle(main).gridTemplateColumns.includes(" ")) return;
    from.moved = true;
    // The button stays under the finger.
    const share = (box.bottom - e.clientY - from.below) / box.height;
    fold(share < LEAST);
    if (share < LEAST) return;
    shares[step] = Math.min(MOST, share);
    size();
  });
  const end = () => {
    // The click that ends a drag means nothing.
    if (from?.moved)
      b.addEventListener(
        "click",
        (e) => {
          e.stopImmediatePropagation();
        },
        { capture: true, once: true },
      );
    from = undefined;
  };
  b.addEventListener("pointerup", end);
  b.addEventListener("pointercancel", () => (from = undefined));
  return {
    button: b,
    open: () => {
      fold(false);
    },
    at: (to) => {
      step = to;
      size();
    },
  };
}

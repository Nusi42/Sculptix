// On a small screen the settings can make room for the view: a tap folds them away, a drag sizes them.
import { t } from "./lang.ts";
import { icon } from "./icons.ts";
import { button } from "../kit/ui/dom.ts";

const LEAST = 0.12;
const MOST = 0.7;

/** The button for it, and what brings the settings back. */
export function foldable(main: HTMLElement): { button: HTMLButtonElement; open: () => void } {
  let from: { y: number; moved: boolean } | undefined;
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
    from = { y: e.clientY, moved: false };
    b.setPointerCapture(e.pointerId);
  });
  b.addEventListener("pointermove", (e) => {
    if (!from || (!from.moved && Math.abs(e.clientY - from.y) < 8)) return;
    // Beside the view there is nothing to size.
    const box = main.getBoundingClientRect();
    if (getComputedStyle(main).gridTemplateColumns.includes(" ")) return;
    from.moved = true;
    // The button stays under the finger.
    const share = (box.bottom - e.clientY - b.offsetHeight / 2) / box.height;
    fold(share < LEAST);
    if (share >= LEAST)
      main.style.setProperty("--settings", `${(Math.min(MOST, share) * 100).toFixed(1)}%`);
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
  };
}

// Leads from something in the view to its settings.
import type { foldable } from "./fold.ts";

/**
 * Brings a part of the settings in sight: unfolds them on a phone, opens the groups around it,
 * scrolls no further than needed and lights it up for a moment. `focus` is the control that takes
 * the keys then, of a choice side by side the chosen one; leave it out after a touch, as it would
 * bring up the keyboard of a phone.
 */
export function reveal(
  part: HTMLElement | SVGElement,
  { folding, focus }: { folding?: Pick<ReturnType<typeof foldable>, "open">; focus?: Element } = {},
): void {
  folding?.open();
  for (let at = part.closest("details"); at; at = at.parentElement?.closest("details") ?? null)
    at.open = true;
  part.scrollIntoView({ block: "nearest" });
  // Once more, also when it was the last one.
  part.classList.remove("shown");
  part.getBoundingClientRect();
  part.classList.add("shown");
  const control = focus?.matches("[role=radiogroup]") ? focus.querySelector(":checked") : focus;
  if (control instanceof HTMLElement || control instanceof SVGElement)
    control.focus({ preventScroll: true });
}

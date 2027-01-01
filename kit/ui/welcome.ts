// What a first visit begins with: a hint that leads to the printer, which lies in the menu.
import { keep, kept } from "../work/store.ts";
import { button, h } from "./dom.ts";
import type { Dress } from "./tools.ts";

export interface Welcome {
  /** Where the browser keeps that it was seen. */
  storedAs: string;
  /** False for somebody who has said something about the printer: `!bed.answered` of `UserBed`. */
  needed: boolean;
}

/**
 * The hint, to lie below the button of the menu, and what takes it away for good. It stands in
 * nobody's way: the page can be used beside it. Undefined where it has nothing to say.
 */
export function welcomeHint(
  t: Dress["t"],
  { storedAs, needed }: Welcome,
  { toPrinter, menu }: { toPrinter: () => void; menu: HTMLElement },
): { element: HTMLElement; done: () => void } | undefined {
  if (!needed || kept(storedAs) !== null) return undefined;
  const done = () => {
    if (!element.isConnected) return;
    const within = element.contains(document.activeElement);
    element.remove();
    // The keyboard goes on where the hint was.
    if (within) menu.focus();
    keep(storedAs, "seen");
  };
  const text = h(
    "p",
    { id: "welcome-text" },
    t(
      "New here? Set up your printer first: its print bed, and whether it changes the filament by itself.",
    ),
  );
  const element = h(
    "div",
    { id: "welcome", role: "group", "aria-labelledby": text.id },
    text,
    h(
      "div",
      { class: "buttons" },
      button(
        t("Set up printer"),
        () => {
          done();
          toPrinter();
        },
        { class: "main" },
      ),
      button(t("Not now"), done),
    ),
  );
  element.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    done();
  });
  return { element, done };
}

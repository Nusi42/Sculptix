// The row below a clearance: it saves a small print that shows which value suits the printer.
// The pieces are the program's own; what they share is in print/fittest.ts.
import { explained } from "./controls.ts";
import { button, h } from "./dom.ts";
import type { Say } from "./filament.ts";

export interface FitTest {
  t: Say;
  /** Of the button, one of its own for each setting that has a test. */
  id: string;
  /** Runs what a button asks for, and says what went wrong, as for `exportArea`. */
  act: (work: () => Promise<void>) => void;
  /** Makes the print for the design as it is now, and saves it. */
  save: () => Promise<void>;
}

export function fitTestRow({ t, id, act, save }: FitTest): HTMLElement {
  const name = t("Fit test");
  const { mark, more } = explained(
    t(
      "A small print with five values around this one, each written on its piece. Enter the one that fits best.",
    ),
    `${id}-help`,
    t("Help: {0}", name),
  );
  const make = button(
    t("Save fit test"),
    () => {
      act(async () => {
        make.disabled = true;
        try {
          await save();
        } finally {
          make.disabled = false;
        }
      });
    },
    { id },
  );
  return h(
    "div",
    { class: "row" },
    h("div", { class: "name" }, h("span", {}, name), mark),
    make,
    more,
  );
}

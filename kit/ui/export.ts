// The area below the view, the same in every program: what the print is and takes, what is
// wrong with it, and the name, the format and the button of the files.
import { afterClick, button, h } from "./dom.ts";
import type { Say } from "./filament.ts";
import { keep, kept } from "../work/store.ts";

/** Something the user should know about what is shown. */
export interface Note {
  /** In the page's language. */
  text: string;
  /** Whether it cannot be printed like that; otherwise it is a hint. */
  wrong: boolean;
  /** A button behind it that leads to where it is set right. */
  lead?: HTMLButtonElement;
}

/** A line about what is shown, with a button behind it where there is something to do about it. */
export type Fact = string | { text: string; lead: HTMLButtonElement };

export interface Exporting<F extends string> {
  t: Say;
  /**
   * The first one is the usual one; `label` and `tip` in the page's language. 3MF, STL and OBJ
   * have a tip of their own where none is given.
   */
  formats: readonly { value: F; label: string; tip?: string }[];
  /** The chosen format is kept under this name. */
  storedAs: string;
  /** For all files the program writes. `usual` is what they are called when the user gives no name. */
  name: { get: () => string; put: (name: string) => void; usual: () => string };
  /** Runs what a button asks for, and says what went wrong. */
  act: (work: () => Promise<void>) => void;
  /** Saves it. `filaments`: how many the file has, and of several files the one with the most. */
  run: (format: F) => Promise<{ filaments: number }>;
  /** The short message of the page, see `announcer`. */
  say: (text: string, lasting: "lasting") => void;
  /** A button at the beginning: that of `foldable`, which folds the settings away. */
  first: HTMLElement | undefined;
}

export function exportArea<F extends string>(footer: HTMLElement, o: Exporting<F>) {
  const { t, formats, name } = o;
  const facts = h("div", { id: "facts", role: "status", tabindex: -1 });
  const notes = h("ul", { id: "notes" });
  const field = h("input", {
    id: "name",
    type: "text",
    dir: "auto",
    maxlength: 60,
    autocomplete: "off",
    spellcheck: "false",
    "aria-label": t("File name"),
    title: t("The name of the files that Save and Export write."),
  });
  field.addEventListener("input", () => {
    name.put(field.value);
  });
  const tips: Partial<Record<string, string>> = {
    "3mf": t("For slicers: all parts, named, in millimetres"),
    stl: t("For any slicer; several parts come as a ZIP"),
    obj: t("For Blender and other 3D programs"),
  };
  const list = h(
    "select",
    { id: "format", "aria-label": t("File format"), title: t("File format") },
    ...formats.map((f) =>
      h("option", { value: f.value, title: f.tip ?? tips[f.value.toLowerCase()] }, f.label),
    ),
  );
  const chosen = (value: string | null) => formats.find((f) => f.value === value)?.value;
  const [usual] = formats;
  if (!usual) throw new Error("no format to export");
  list.value = chosen(kept(o.storedAs)) ?? usual.value;
  list.addEventListener("change", () => {
    keep(o.storedAs, list.value);
  });
  const save = button(
    t("Export"),
    () => {
      o.act(async () => {
        save.disabled = true;
        try {
          const format = chosen(list.value) ?? usual.value;
          const { filaments } = await o.run(format);
          // Bambu Studio and OrcaSlicer add its filaments only on import. It is a question, as
          // PrusaSlicer has changes of filament by height only when it is opened as a project.
          if (filaments > 1 && format.toLowerCase() === "3mf")
            o.say(
              t("Filaments missing in the slicer? Open the file with Import, not as a project."),
              "lasting",
            );
        } finally {
          save.disabled = false;
        }
      });
    },
    { id: "export", class: "main" },
  );
  footer.replaceChildren(
    ...(o.first ? [o.first] : []),
    facts,
    h("div", { class: "export" }, field, list, save),
    // Around the list, which stays one for those who hear it.
    h("div", { class: "noted", role: "status" }, notes),
  );
  /** What was said last: nothing is read out again that did not change. */
  let said = "";
  let noted = "[]";
  return {
    /** What is known by now, each on its line: the size, then what `takenText` says. Empty ones are left out. */
    facts: (lines: readonly Fact[]): void => {
      const all = lines.filter((line) => line !== "");
      const now = JSON.stringify(
        all.map((one) => (typeof one === "string" ? one : [one.text, one.lead.textContent])),
      );
      if (said === now) return;
      said = now;
      const spans = all.map((one) =>
        typeof one === "string" ? h("span", {}, one) : h("span", {}, one.text, " ", one.lead),
      );
      // One of them may be on its way to be clicked.
      afterClick(facts, () => {
        const used = facts.contains(document.activeElement);
        facts.replaceChildren(...spans);
        // The button may be gone: the keyboard goes on from its successor, or from here. Not from
        // the one to export, which a second press of the key would set off.
        if (used) (facts.querySelector("button") ?? facts).focus({ preventScroll: true });
      });
    },
    /** What is wrong comes first. One that says the same as before stays, with its `lead`. */
    notes: (all: readonly Note[]): void => {
      const sorted = [...all.filter((n) => n.wrong), ...all.filter((n) => !n.wrong)];
      const now = JSON.stringify(sorted.map((n) => [n.text, n.wrong, n.lead?.textContent]));
      if (noted === now) return;
      noted = now;
      const lines = sorted.map((n) =>
        h(
          "li",
          { class: n.wrong ? "failed" : undefined },
          n.text,
          ...(n.lead ? [" ", n.lead] : []),
        ),
      );
      // They move the button to export.
      afterClick(notes, () => {
        notes.replaceChildren(...lines);
      });
    },
    /** Shows the name anew. */
    sync: (): void => {
      const now = name.get();
      if (field.value !== now) field.value = now;
      field.placeholder = name.usual();
    },
    /** The format that is chosen now. */
    format: (): F => chosen(list.value) ?? usual.value,
    field,
    button: save,
  };
}

/** What does not fit the print bed, with a way to the printer: `toPrinter` is that of `headTools`. */
export const tooLarge = (t: Say, toPrinter: () => void): Note => ({
  text: t(
    "A part is larger than your print bed. Make it smaller, or choose another printer in the menu.",
  ),
  wrong: true,
  lead: button(t("Printer"), toPrinter, { class: "lead", "aria-haspopup": "true" }),
});

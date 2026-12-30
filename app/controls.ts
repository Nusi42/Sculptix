// The rows of the settings, and what is this program's own among them.
import { LIMITS } from "../engine/design.ts";
import { parseColour } from "../kit/print/colour.ts";
import { radios } from "../kit/ui/controls.ts";
import { h } from "../kit/ui/dom.ts";
import * as kit from "../kit/ui/rows.ts";
import { icon, type IconName } from "./icons.ts";
import { t } from "./lang.ts";
import { design, set } from "./state.ts";

export const rows = new kit.Rows((name) => t("Help: {0}", name));

type Numbers = keyof typeof LIMITS;

/** Gives a row the name by which app/effect.ts knows what it does. */
export const keyed = (key: string, row: HTMLElement): HTMLElement => {
  row.dataset.key = key;
  return row;
};

/** A number of the design. */
export const setting = (
  key: Numbers,
  label: string,
  step: number,
  o: Partial<kit.NumberRow> = {},
): HTMLElement => {
  const [min, max] = LIMITS[key];
  const row = rows.number(
    label,
    () => design()[key],
    (v) => {
      set({ [key]: v });
    },
    { min, max, step, ...o },
  );
  return keyed(key, row);
};

let count = 0;
/** A choice of few in words. */
export function choiceRow<T extends string>(
  label: string,
  options: readonly (readonly [T, string])[],
  get: () => T,
  put: (v: T) => void,
  o: kit.RowOptions = {},
): HTMLElement {
  const all = radios(
    `choice${count++}`,
    options.map(([value, text]) => ({ value, label: text, inside: h("span", {}, text) })),
    put,
  );
  const box = h(
    "div",
    { class: "segments choices", role: "radiogroup", "aria-label": label },
    ...all.map((a) => a.element),
  );
  const sync = () => {
    for (const { value, input } of all) input.checked = value === get();
  };
  const e = rows.row(label, rows.follows(box, sync), o);
  e.classList.add("wide");
  return e;
}

/** A choice of few, each as an icon, with the name of the chosen one below. */
export function iconRow<T extends string>(
  label: string,
  options: readonly (readonly [T, IconName, string])[],
  get: () => T,
  put: (v: T) => void,
  o: kit.RowOptions = {},
): HTMLElement {
  const all = options.map(([value, glyph, name]) => ({ value, label: name, inside: icon(glyph) }));
  const e = rows.choice(label, all, get, put, o);
  if (options.length > 5) e.classList.add("wide");
  return e;
}

/** A colour to pick, or to write as hex, RGB or CMYK. */
export function colourField(label: string, value: string, put: (v: string) => void): HTMLElement {
  const picker = h("input", { type: "color", value, "aria-label": label });
  const text = h("input", {
    type: "text",
    value,
    size: 8,
    spellcheck: "false",
    dir: "ltr",
    "aria-label": t("{0} as hex, RGB or CMYK", label),
  });
  picker.addEventListener("change", () => {
    put(picker.value);
  });
  text.addEventListener("change", () => {
    const c = parseColour(text.value);
    if (c) put(c);
    else text.setAttribute("aria-invalid", "true");
  });
  return h("span", { class: "colour" }, picker, text);
}

/** A part of the settings that opens and closes; `key` remembers which, in every language. */
export const group = (key: string, title: string, open: boolean, ...inside: HTMLElement[]) =>
  kit.group({ title, storedAs: `Sculptix.open.${key}`, open }, ...inside);

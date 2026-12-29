// The rows of the settings. Each knows how to show the state again (`sync`).
import { LIMITS } from "../engine/design.ts";
import { parseColour } from "../engine/colour.ts";
import * as kit from "../kit/ui/controls.ts";
import { h } from "../kit/ui/dom.ts";
import { icon, type IconName } from "./icons.ts";
import { t } from "./lang.ts";
import { design, set } from "./state.ts";

const syncs = new Map<HTMLElement, () => void>();

/** Remembers how an element follows the state. */
export function follows<E extends HTMLElement>(e: E, sync: () => void): E {
  syncs.set(e, sync);
  return e;
}

/** Brings everything below an element up to date. */
export function syncAll(root: HTMLElement): void {
  for (const [e, sync] of syncs) if (root.contains(e)) sync();
}

/** Forgets the rows of a part of the page that is made anew. */
export function forget(root: HTMLElement): void {
  for (const e of [...syncs.keys()]) if (e !== root && root.contains(e)) syncs.delete(e);
}

let count = 0;
export interface RowOptions {
  help?: string;
  when?: () => boolean;
}

/** A mark that opens an explanation below its row. */
export const explained = (name: string, text: string) =>
  kit.explained(text, `help${count++}`, t("Help: {0}", name));

/** A label and what it is for. */
export function row(label: string, control: HTMLElement, o: RowOptions = {}): HTMLElement {
  const id = `c${count++}`;
  const field = control.matches("input,select,button,.choices")
    ? control
    : (control.querySelector<HTMLElement>("input:not([type=range]),select") ?? control);
  field.id = id;
  const help = o.help === undefined ? undefined : explained(label, o.help);
  const e = h(
    "div",
    { class: "row" },
    h(
      "div",
      { class: "name" },
      // Several buttons say themselves what they are for.
      control.matches(".choices") ? h("span", {}, label) : h("label", { for: id }, label),
      ...(help ? [help.mark] : []),
    ),
    control,
    ...(help ? [help.more] : []),
  );
  const { when } = o;
  if (when) follows(e, () => (e.hidden = !when()));
  return e;
}

export interface NumberOptions extends RowOptions {
  min: number;
  max: number;
  /** The end of the slider, where more can be typed. */
  far?: number;
  step: number;
  unit?: string;
  /** What is shown is this many times what is kept: 100 for per cent. */
  times?: number;
}

/** A slider with a field for the exact number. */
export function numberRow(
  label: string,
  get: () => number,
  put: (v: number) => void,
  o: NumberOptions,
): HTMLElement {
  const times = o.times ?? 1;
  const digits = (String(o.step).split(".")[1] ?? "").length;
  const { element, show } = kit.number({
    id: "",
    label,
    get,
    put,
    min: o.min,
    max: o.max,
    far: o.far ?? o.max,
    step: o.step / times,
    times,
    text: (v) => String(Number((v * times).toFixed(digits))),
    unit: () => o.unit ?? "",
  });
  return row(label, follows(element, show), o);
}

type Numbers = keyof typeof LIMITS;

/** A number of the design. */
export const setting = (
  key: Numbers,
  label: string,
  step: number,
  o: Partial<NumberOptions> = {},
): HTMLElement => {
  const [min, max] = LIMITS[key];
  return numberRow(
    label,
    () => design()[key],
    (v) => {
      set({ [key]: v });
    },
    { min, max, step, ...o },
  );
};

/** A list to choose from. A third text is the heading that an entry is listed under. */
export function selectRow<T extends string>(
  label: string,
  options: () => readonly (readonly [value: T, text: string, group?: string])[],
  get: () => T,
  put: (v: T) => void,
  o: RowOptions = {},
): HTMLElement {
  const select = h("select");
  let made = "";
  select.addEventListener("change", () => {
    put(select.value as T);
  });
  const sync = () => {
    const all = options();
    const key = JSON.stringify(all);
    if (key !== made) {
      select.replaceChildren();
      let into: HTMLElement = select;
      for (const [value, text, group] of all) {
        if (group === undefined) into = select;
        else if (into.getAttribute("label") !== group)
          select.append((into = h("optgroup", { label: group })));
        into.append(h("option", { value }, text));
      }
    }
    made = key;
    select.value = get();
  };
  return row(label, follows(select, sync), o);
}

/** A choice of few in words. */
export function choiceRow<T extends string>(
  label: string,
  options: readonly (readonly [T, string])[],
  get: () => T,
  put: (v: T) => void,
  o: RowOptions = {},
): HTMLElement {
  const all = kit.radios(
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
  const e = row(label, follows(box, sync), o);
  e.classList.add("wide");
  return e;
}

/** A choice of few, each as an icon, with the name of the chosen one below. */
export function iconRow<T extends string>(
  label: string,
  options: readonly (readonly [T, IconName, string])[],
  get: () => T,
  put: (v: T) => void,
  o: RowOptions = {},
): HTMLElement {
  const { element, show } = kit.segments(
    { id: `choice${count++}`, label },
    options.map(([value, glyph, name]) => ({ value, label: name, inside: icon(glyph) })),
    put,
  );
  element.classList.add("choices");
  const e = row(
    label,
    follows(element, () => {
      show(get());
    }),
    o,
  );
  if (options.length > 5) e.classList.add("wide");
  return e;
}

export function switchRow(
  label: string,
  get: () => boolean,
  put: (v: boolean) => void,
  o: RowOptions = {},
): HTMLElement {
  const input = h("input", { type: "checkbox" });
  input.addEventListener("change", () => {
    put(input.checked);
  });
  return row(
    label,
    follows(input, () => (input.checked = get())),
    o,
  );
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
export function group(
  key: string,
  title: string,
  open: boolean,
  ...rows: HTMLElement[]
): HTMLElement {
  const e = h(
    "details",
    { class: "group" },
    h("summary", {}, title),
    h("div", { class: "rows" }, ...rows),
  );
  const KEY = `Sculptix.open.${key}`;
  const was = (() => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  })();
  e.open = was === null ? open : was === "true";
  e.addEventListener("toggle", () => {
    try {
      localStorage.setItem(KEY, String(e.open));
    } catch {
      // It holds until the page is closed.
    }
  });
  return e;
}

export const shownWhen = (e: HTMLElement, when: () => boolean): HTMLElement =>
  follows(e, () => (e.hidden = !when()));

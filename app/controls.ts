// The rows of the settings. Each knows how to show the state again (`sync`).
import { LIMITS } from "../engine/design.ts";
import { parseColour } from "../engine/colour.ts";
import { button, h } from "./dom.ts";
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
export function explained(name: string, text: string): { mark: HTMLElement; more: HTMLElement } {
  const id = `help${count++}`;
  const more = h("p", { class: "help", id, hidden: true }, text);
  const mark = button(
    icon("help"),
    () => {
      more.hidden = !more.hidden;
      mark.setAttribute("aria-expanded", String(!more.hidden));
    },
    {
      class: "info",
      "aria-label": t("Help: {0}", name),
      title: text,
      "aria-expanded": "false",
      "aria-controls": id,
    },
  );
  return { mark, more };
}

/** A label and what it is for. */
export function row(label: string, control: HTMLElement, o: RowOptions = {}): HTMLElement {
  const id = `c${count++}`;
  const field = control.matches("input,select,button")
    ? control
    : (control.querySelector<HTMLElement>("input[type=number]") ??
      control.querySelector<HTMLElement>("input,select") ??
      control);
  field.id = id;
  const help = o.help === undefined ? undefined : explained(label, o.help);
  const e = h(
    "div",
    { class: "row" },
    h("div", { class: "name" }, h("label", { for: id }, label), ...(help ? [help.mark] : [])),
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
  const shown = (v: number) => String(Number((v * times).toFixed(digits)));
  const far = o.far ?? o.max;
  const slider = h("input", {
    type: "range",
    min: o.min * times,
    max: far * times,
    step: o.step,
    "aria-label": label,
    tabindex: -1,
  });
  const field = h("input", {
    type: "number",
    min: o.min * times,
    max: o.max * times,
    step: o.step,
  });
  slider.addEventListener("input", () => {
    field.value = slider.value;
    put(Number(slider.value) / times);
  });
  field.addEventListener("change", () => {
    const v = Number(field.value);
    if (field.value.trim() !== "" && Number.isFinite(v))
      put(Math.min(o.max, Math.max(o.min, v / times)));
    sync();
  });
  const sync = () => {
    const v = shown(get());
    if (document.activeElement !== field || Number(field.value) !== Number(v)) field.value = v;
    slider.value = v;
    const share = (Number(v) - o.min * times) / ((far - o.min) * times || 1);
    slider.style.setProperty("--share", `${Math.min(100, Math.max(0, share * 100))}%`);
  };
  const control = h(
    "span",
    { class: "number" },
    slider,
    field,
    h("span", { class: "unit" }, o.unit ?? ""),
  );
  return row(label, follows(control, sync), o);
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

/** Buttons side by side, one of which is on. */
export function choiceRow<T extends string>(
  label: string,
  options: readonly (readonly [T, string])[],
  get: () => T,
  put: (v: T) => void,
  o: RowOptions = {},
): HTMLElement {
  const box = h("span", { class: "choice", role: "group", "aria-label": label });
  const all = options.map(([value, text]) => {
    const b = button(text, () => {
      put(value);
    });
    box.append(b);
    return { value, b };
  });
  const sync = () => {
    for (const { value, b } of all) b.setAttribute("aria-pressed", String(value === get()));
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
  const all = options.map(([value, glyph, name]) => {
    const b = button(
      icon(glyph),
      () => {
        put(value);
      },
      { "aria-label": name, title: name },
    );
    return { value, name, b };
  });
  const word = h("span", { class: "word", "aria-hidden": "true" });
  const box = h(
    "div",
    { role: "group", "aria-label": label },
    h("div", { class: "choice icons" }, ...all.map((a) => a.b)),
    word,
  );
  const sync = () => {
    for (const { value, name, b } of all) {
      const on = value === get();
      b.setAttribute("aria-pressed", String(on));
      if (on) word.textContent = name;
    }
  };
  const e = row(label, follows(box, sync), o);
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

/** A part of the settings with a title that opens and closes. */
export function group(title: string, open: boolean, ...rows: HTMLElement[]): HTMLElement {
  const e = h(
    "details",
    { class: "group" },
    h("summary", {}, title),
    h("div", { class: "rows" }, ...rows),
  );
  const KEY = `Sculptix.open.${title}`;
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

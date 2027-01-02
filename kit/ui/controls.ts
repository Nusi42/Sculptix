// The controls of a settings panel. They hold no settings: the app hands in what
// is shown and hears what the user wants. All texts come translated.
import { afterClick, button, h } from "./dom.ts";
import type { Say } from "./filament.ts";
import { COMMON, draw } from "./icons.ts";
import { parseColour } from "../print/colour.ts";

/** A mark that opens an explanation below its row; `says` is its name for those who hear it. */
export function explained(text: string, id: string, says: string) {
  const more = h("p", { class: "help", id, hidden: true }, text);
  const mark = button(
    draw(COMMON.help),
    () => {
      more.hidden = !more.hidden;
      mark.setAttribute("aria-expanded", String(!more.hidden));
    },
    {
      class: "info",
      "aria-label": says,
      title: text,
      "aria-expanded": "false",
      "aria-controls": id,
    },
  );
  return { mark, more };
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  /** What is seen of it; its label otherwise only is a tooltip. */
  inside?: Node;
  /** Why it cannot be chosen now: it is disabled then, and says so. Only `segments` asks. */
  why?: () => string | undefined;
  /** Whether it is there at all now; always unless it says so. Only `segments` asks. */
  when?: () => boolean;
}

/** A radio button for each choice, in a label of its own. */
export function radios<T extends string>(
  id: string,
  choices: readonly Choice<T>[],
  put: (value: T) => void,
) {
  return choices.map(({ value, label, inside, why, when }) => {
    const input = h("input", { type: "radio", name: id, value, "aria-label": label });
    input.addEventListener("change", () => {
      put(value);
    });
    const element = h("label", { title: label }, input, ...(inside ? [inside] : []));
    return { value, label, why, when, input, element };
  });
}

export interface Named {
  id: string;
  label: string;
  /** The id of the explanation. */
  described?: string | undefined;
}

/**
 * A choice of few: each in its words, or as an icon with the name of the chosen one below. Words
 * stand where no choice has an icon.
 */
export function segments<T extends string>(
  { id, label, described }: Named,
  choices: readonly Choice<T>[],
  put: (value: T) => void,
) {
  const word = h("span", { class: "word", "aria-hidden": "true" });
  const inWords = choices.every((c) => c.inside === undefined);
  const all = radios(
    id,
    inWords ? choices.map((c) => ({ ...c, inside: h("span", {}, c.label) })) : choices,
    put,
  );
  return {
    element: h(
      "div",
      { id, role: "radiogroup", "aria-label": label, "aria-describedby": described },
      h("div", { class: `segments${inWords ? " inwords" : ""}` }, ...all.map((a) => a.element)),
      ...(inWords ? [] : [word]),
    ),
    show: (value: T) => {
      for (const a of all) {
        a.input.checked = a.value === value;
        if (a.input.checked) word.textContent = a.label;
        if (a.when) a.element.hidden = !a.when();
        if (!a.why) continue;
        const reason = a.why();
        a.input.disabled = reason !== undefined;
        // For the row, which may be without effect as a whole for a while.
        a.input.toggleAttribute("data-not-now", reason !== undefined);
        a.element.title = reason === undefined ? a.label : `${a.label}: ${reason}`;
        a.input.ariaDescription = reason ?? null;
      }
    },
  };
}

let lines = 0;
/** Counts how often the fields began to show something else. */
let era = 0;
/**
 * What was typed and not understood goes when the fields are shown the next time, even where the
 * value is the same: call it when they show another object than before.
 */
export function otherObject(): void {
  era++;
}

/**
 * A text box that takes a value on Enter or when left. What it cannot read it marks, and
 * says below the row that the value before still counts. What is being typed stays, whenever
 * the rest of the page is shown anew.
 */
export function typed<V>(o: {
  t: Say;
  id: string;
  described?: string | undefined;
  /** What is set, as text. */
  text: () => string;
  /** The value of a text; undefined for one that is none. */
  read: (text: string) => V | undefined;
  put: (value: V) => void;
  /** Why a text cannot be read, where there is more to say than that. */
  why?: ((text: string) => string | undefined) | undefined;
  /** What to say once a value is put that is not quite the one given, such as a limit. */
  moved?: ((given: V) => string | undefined) | undefined;
  /** The unit that `text` leaves out. */
  unit?: (() => string) | undefined;
  /** What the arrow keys do, up is 1. */
  step?: (way: 1 | -1, e: KeyboardEvent) => void;
}) {
  const { step, t } = o;
  const line = h("p", { class: "told", id: `told${lines++}`, role: "alert" });
  /** What was set when it was said: another value makes it untrue. */
  let told: { of: string; wrong: boolean; era: number } | undefined;
  const tell = (text: string | undefined, wrong = false) => {
    if (!text && !told) return;
    told = text ? { of: o.text(), wrong, era } : undefined;
    // What else describes it is the program's.
    const others = (element.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .filter((id) => id !== "" && id !== line.id);
    const all = [...others, ...(text ? [line.id] : [])];
    if (all.length > 0) element.setAttribute("aria-describedby", all.join(" "));
    else element.removeAttribute("aria-describedby");
    afterClick(line, () => {
      line.remove();
      if (!text) return;
      line.textContent = text;
      line.classList.toggle("wrong", wrong);
      (element.closest(".row, li") ?? element.parentElement)?.append(line);
    });
  };
  const element = h("input", {
    type: "text",
    id: o.id,
    inputmode: "decimal",
    autocomplete: "off",
    "aria-describedby": o.described,
  });
  let written = "";
  const write = () => {
    element.removeAttribute("aria-invalid");
    element.value = written = o.text();
    // Nor is there anything wrong any more.
    if (told && (told.of !== written || told.wrong)) tell(undefined);
  };
  element.addEventListener("change", () => {
    if (element.value !== o.text()) {
      const value = o.read(element.value);
      if (value === undefined) {
        element.setAttribute("aria-invalid", "true");
        const kept = o.text();
        const now = kept && [kept, o.unit?.()].filter(Boolean).join(" ");
        const stays = now ? t("Not understood: {0} still counts.", now) : t("Not understood.");
        tell(o.why?.(element.value) ?? stays, true);
        return;
      }
      o.put(value);
      tell(o.moved?.(value));
    } else tell(undefined);
    // The value may have been moved to a limit.
    write();
  });
  element.addEventListener("focus", () => {
    element.select();
  });
  element.addEventListener("input", () => {
    tell(undefined);
  });
  if (step)
    element.addEventListener("keydown", (e) => {
      const way = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : undefined;
      if (way === undefined) return;
      e.preventDefault();
      step(way, e);
      write();
    });
  return {
    element,
    /** Shows the value whatever was typed. */
    write,
    show: () => {
      if (document.activeElement === element && element.value !== written) return;
      // What was not understood stays with its reason until it is mended or the value is another.
      if (told?.wrong && told.of === o.text() && told.era === era) return;
      write();
    },
  };
}

export interface NumberOptions extends Named {
  t: Say;
  get: () => number;
  put: (value: number) => void;
  min: number;
  max: number;
  step: number;
  /** Where the slider ends, if there is to be one; more can be typed, up to `max`. */
  far?: number | undefined;
  /**
   * Buttons for one less and one more in place of the slider, for counts and other coarse
   * steps, with their names. `whole` goes to the next whole number from one in between.
   */
  steps?: { less: string; more: string; whole: boolean } | undefined;
  /** What is shown is this many times what is kept: 100 for per cent. */
  times?: number;
  unit?: () => string;
  /** For numbers that are written in another way, such as inches. */
  text?: (value: number) => string;
  read?: (text: string) => number | undefined;
  /** How far an arrow key goes; `step`, ten times as far with Shift, unless given. */
  by?: (e: KeyboardEvent) => number;
}

/** How often a number is kept more exactly than it is shown is not to be seen: 0.1 + 0.2 is 0.3. */
const tidy = (value: number) => Number(value.toFixed(6));

/** A comma does as well as a point; an empty text is no number. */
export function readNumber(text: string): number | undefined {
  const n = Number(text.replace(",", "."));
  return text.trim() === "" || !Number.isFinite(n) ? undefined : n;
}

/** A number with its unit, and with a slider if it says how `far` that goes. */
export function number(o: NumberOptions) {
  const { min, max, far, steps, times = 1 } = o;
  const put = (value: number) => {
    o.put(Math.min(max, Math.max(min, tidy(value))));
  };
  const text = o.text ?? ((value: number) => String(tidy(value * times)));
  /** For a message; what is shown as a word, or as nothing, is a number there. */
  const withUnit = (value: number) => {
    const shown = text(value);
    const said = /\d/.test(shown) ? shown : String(tidy(value * times));
    return [said, o.unit?.()].filter(Boolean).join(" ");
  };
  const read =
    o.read ??
    ((written: string) => {
      const n = readNumber(written);
      return n === undefined ? undefined : n / times;
    });
  const go = (by: number) => {
    const now = o.get();
    const whole = by > 0 ? Math.floor(now) + Math.max(1, by) : Math.ceil(now) - Math.max(1, -by);
    put(steps?.whole ? whole : now + by);
  };
  const box = typed({
    t: o.t,
    id: o.id,
    described: o.described,
    text: () => text(o.get()),
    read,
    put,
    unit: o.unit,
    moved: (given) => {
      const limit = tidy(given) > max ? max : tidy(given) < min ? min : undefined;
      // The limit as it is shown may lie a little beyond itself.
      if (limit === undefined || text(given) === text(limit)) return undefined;
      return o.t(limit === max ? "At most {0}." : "At least {0}.", withUnit(limit));
    },
    step: (way, e) => {
      go(way * (o.by?.(e) ?? o.step * (e.shiftKey ? 10 : 1)));
    },
  });
  const range =
    far === undefined || steps
      ? undefined
      : slider({ label: o.label, min, max: Math.min(far, max), step: o.step }, put);
  const unit = h("span", { class: "unit" });
  // Tab passes them: the arrow keys do the same in the field.
  const one = (sign: string, name: string, by: number) =>
    button(
      sign,
      () => {
        go(by);
        box.write();
      },
      { tabindex: -1, "aria-label": name },
    );
  return {
    element: steps
      ? h(
          "span",
          { class: "number steps" },
          one("−", steps.less, -o.step),
          box.element,
          one("+", steps.more, o.step),
        )
      : h("span", { class: "number" }, ...(range ? [range.element] : []), box.element, unit),
    input: box.element,
    show: () => {
      box.show();
      range?.show(o.get());
      unit.textContent = o.unit?.() ?? "";
      // The number pad of a phone has neither a minus nor what fractions of an inch need.
      box.element.inputMode = min < 0 || o.unit?.() === "in" ? "text" : "decimal";
    },
  };
}

/**
 * A slider to go beside a number, which does the same with the arrow keys: so Tab
 * passes the slider. It goes as far as is usual; the number may take more.
 */
export function slider(
  o: { label: string; min: number; max: number; step: number },
  put: (value: number) => void,
) {
  const element = h("input", {
    type: "range",
    min: o.min,
    max: o.max,
    step: o.step,
    tabindex: -1,
    "aria-label": o.label,
  });
  element.addEventListener("input", () => {
    put(Number(element.value));
  });
  return {
    element,
    show: (value: number) => {
      element.value = String(value);
    },
  };
}

/**
 * A colour to pick, or to write as hex, RGB or CMYK. Where there may be none, `none` is
 * what the picker shows then, and `put` gets "".
 */
export function colourField(o: {
  t: Say;
  id: string;
  described?: string | undefined;
  /** For those who hear them, in the page's language. */
  names: () => { pick: string; text: string };
  now: () => string;
  none: string | undefined;
  put: (colour: string) => void;
}) {
  const picker = h("input", { type: "color" });
  picker.addEventListener("change", () => {
    o.put(picker.value);
  });
  const { element: text, show } = typed({
    t: o.t,
    id: o.id,
    described: o.described,
    text: o.now,
    read: (given) => (o.none !== undefined && given.trim() === "" ? "" : parseColour(given)),
    put: o.put,
  });
  text.inputMode = "text";
  text.dir = "ltr";
  text.spellcheck = false;
  return {
    /** Both beside each other. A list may put them elsewhere. */
    element: () => h("span", { class: "swatch" }, picker, text),
    picker,
    text,
    show: () => {
      show();
      picker.value = o.now() || (o.none ?? "#000000");
      const names = o.names();
      picker.setAttribute("aria-label", names.pick);
      text.setAttribute("aria-label", names.text);
    },
  };
}

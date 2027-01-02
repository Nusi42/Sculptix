// The rows of settings: a name, a control and an explanation behind a mark. They know
// nothing of the app's state: each gets how to read and to set its value, and shows it
// again with `sync`.
import * as fields from "./controls.ts";
import { afterClick, h } from "./dom.ts";
import type { Say } from "./filament.ts";
import { filamentChoice, type FilamentChoice } from "./filaments.ts";
import { same } from "../work/saved.ts";
import { MATERIAL_NAMES, SOFT, type Material } from "../print/estimate.ts";
import { formatLength, lengthStep, parseLength, type LengthUnit } from "../print/lengths.ts";

/** A text, or how to get the one of now: `sync` asks again. */
export type Words = string | (() => string);
const said = (words: Words): string => (typeof words === "string" ? words : words());

export interface RowOptions {
  /** An explanation, opened by a mark beside the name. */
  help?: Words;
  /** Whether the row is there. */
  when?: () => boolean;
  /**
   * Why the setting has no effect now, if it has none: the row stays in its place, its
   * controls are disabled, and the reason takes the place of the explanation.
   */
  blocked?: () => string | undefined;
  /**
   * What is really used, with its unit, where that is not what was entered: no more fits,
   * say.
   */
  used?: () => string | undefined;
}
export interface NumberRow extends RowOptions {
  min: number;
  max: number;
  /** The end of the slider, where more can be typed. */
  far?: number;
  /** Of what is shown. */
  step: number;
  /** How many digits after the point are shown at most; as many as `step` has, unless given. */
  digits?: number;
  unit?: string;
  /** For a length in mm, in place of `unit`: how it is shown and typed now, as exactly as it is kept. */
  length?: () => LengthUnit;
  /** For a small count: − and + beside the field in place of the slider. */
  count?: true;
  /** What is shown is this many times what is kept: 100 for per cent. */
  times?: number;
}
type Get<T> = () => T;
type Put<T> = (v: T) => void;
type Disabled = HTMLInputElement | HTMLSelectElement | HTMLButtonElement;

/** For the ids, which are of the page: it may have several of these. */
let count = 0;

export class Rows {
  private readonly syncs = new Map<HTMLElement, (() => void)[]>();
  private readonly changed = new Map<HTMLElement, () => boolean>();
  private readonly t: Say;

  constructor({ t }: { t: Say }) {
    this.t = t;
  }

  /** Remembers how an element shows the state; one with several ways follows them in turn. */
  follows<E extends HTMLElement>(e: E, sync: () => void): E {
    const all = this.syncs.get(e);
    if (all) all.push(sync);
    else this.syncs.set(e, [sync]);
    return e;
  }

  /** Brings everything below an element up to date. */
  sync(root: HTMLElement): void {
    for (const [e, all] of this.syncs) if (root.contains(e)) for (const sync of all) sync();
  }

  /** Forgets what is below an element that is made anew. */
  forget(root: HTMLElement): void {
    for (const e of [...this.syncs.keys()])
      if (e !== root && root.contains(e)) this.syncs.delete(e);
    for (const e of [...this.changed.keys()])
      if (e !== root && root.contains(e)) this.changed.delete(e);
  }

  /**
   * Counts a row in the title of its group while what it sets is not `usual`. Lists and objects are
   * compared by what they hold.
   */
  counted<E extends HTMLElement>(row: E, now: () => unknown, usual: () => unknown): E {
    this.changed.set(row, () => !same(now(), usual()));
    return row;
  }

  /** How many of the counted rows below an element are not as usual, are there and have an effect. */
  changes(root: HTMLElement): number {
    return [...this.changed].filter(
      ([e, isChanged]) =>
        root.contains(e) &&
        !e.classList.contains("blocked") &&
        !hiddenBelow(e, root) &&
        isChanged(),
    ).length;
  }

  shownWhen<E extends HTMLElement>(e: E, when: () => boolean): E {
    return this.follows(e, () => (e.hidden = !when()));
  }

  /** A mark that opens an explanation, and the explanation. */
  explained(name: string, text: string) {
    return fields.explained(text, `help${count++}`, this.t("Help: {0}", name));
  }

  /** `label` is also what those who hear the page are told of the control and its buttons. */
  row(label: Words, control: HTMLElement, o: RowOptions = {}): HTMLElement {
    let called = said(label);
    const many = control.matches("[role=radiogroup]");
    const field = control.matches("input,select,button")
      ? control
      : (control.querySelector<HTMLElement>("input:not([type=range]),select") ?? control);
    // One that has an id of its own is found by it elsewhere.
    const id = field.id || `row${count++}`;
    if (!many) field.id = id;
    const { blocked, used, when } = o;
    const explains = o.help;
    const more = () => (explains === undefined ? "" : said(explains));
    const help = explains === undefined && !blocked ? undefined : this.explained(called, more());
    // Several buttons say themselves what they are for.
    const name = many ? h("span", {}, called) : h("label", { for: id }, called);
    const really = used && h("output", { class: "used" });
    const e = h(
      "div",
      { class: "row" },
      h("div", { class: "name" }, name, ...(help ? [help.mark] : [])),
      control,
      ...(really ? [really] : []),
      ...(help ? [help.more] : []),
    );
    const off = new Set<Disabled>();
    const rename = (to: string) => {
      if (to === called) return;
      const was = this.names(called);
      const now = this.names(to);
      name.textContent = to;
      for (const one of [e, ...e.querySelectorAll("[aria-label]")]) {
        const at = was.indexOf(one.getAttribute("aria-label") ?? "");
        if (at >= 0) one.setAttribute("aria-label", now[at] ?? to);
      }
      called = to;
    };
    const sync = () => {
      if (when) e.hidden = !when();
      if (e.hidden) return;
      rename(said(label));
      if (really)
        afterClick(really, () => {
          really.textContent = used?.() ?? "";
        });
      if (!help) return;
      const why = blocked?.();
      const text = why ?? more();
      help.more.textContent = help.mark.title = text;
      help.mark.hidden = text === "";
      if (text === "" && !help.more.hidden) help.mark.click();
      e.classList.toggle("blocked", why !== undefined);
      if (why === undefined) {
        // Only what it disabled itself.
        for (const c of off) c.disabled = c.hasAttribute("data-not-now");
        off.clear();
      } else
        for (const c of [control, ...control.querySelectorAll("*")])
          if ("disabled" in c && !(c as Disabled).disabled) {
            (c as Disabled).disabled = true;
            off.add(c as Disabled);
          }
    };
    // The control has its own way to follow, so the row keeps another.
    const follows = when ?? blocked ?? used;
    return follows || [label, explains].some((words) => typeof words === "function")
      ? this.follows(e, sync)
      : e;
  }

  /** What the parts of a row are called after its label, which changes with it. */
  private names(label: string): string[] {
    const { t } = this;
    return [label, t("Help: {0}", label), t("{0}: less", label), t("{0}: more", label)];
  }

  /** A slider with a field for the exact number. */
  number(label: Words, get: Get<number>, put: Put<number>, o: NumberRow): HTMLElement {
    const times = o.times ?? 1;
    const digits = o.digits ?? (String(o.step).split(".")[1] ?? "").length;
    const { length } = o;
    const text = (v: number) => String(Number((v * times).toFixed(digits)));
    const called = said(label);
    const { element, show } = fields.number({
      t: this.t,
      id: "",
      label: called,
      get,
      put,
      min: o.min,
      max: o.max,
      far: o.far ?? o.max,
      step: o.step / times,
      times,
      text: (v) =>
        length && (length() === "in" || o.digits === undefined)
          ? formatLength(v, length())
          : text(v),
      unit: () => length?.() ?? o.unit ?? "",
      ...(length && {
        read: (given: string) => parseLength(given, length()),
        by: (e: KeyboardEvent) => lengthStep(o.step, length()) * (e.shiftKey ? 10 : 1),
      }),
      steps: o.count && {
        less: this.t("{0}: less", called),
        more: this.t("{0}: more", called),
        whole: true,
      },
    });
    return this.row(label, this.follows(element, show), o);
  }

  /** A list to choose from. A third text is the heading that an entry is listed under. */
  list<T extends string>(
    label: Words,
    options: () => readonly (readonly [value: T, text: string, group?: string])[],
    get: Get<T>,
    put: Put<T>,
    o: RowOptions = {},
  ): HTMLElement {
    const select = h("select");
    select.addEventListener("change", () => {
      put(select.value as T);
    });
    let made = "";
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
        made = key;
      }
      select.value = get();
    };
    return this.row(label, this.follows(select, sync), o);
  }

  /** A choice of few; without `inside` each is seen in its words, in a row of its own. */
  choice<T extends string>(
    label: Words,
    options: readonly fields.Choice<T>[],
    get: Get<T>,
    put: Put<T>,
    o: RowOptions = {},
  ): HTMLElement {
    const { element, show } = fields.segments(
      { id: `choice${count++}`, label: said(label) },
      [...options],
      put,
    );
    const row = this.row(
      label,
      this.follows(element, () => {
        show(get());
      }),
      o,
    );
    if (options.every((c) => c.inside === undefined)) row.classList.add("wide");
    return row;
  }

  /**
   * What the filaments are made of, by its name in small letters, as designs keep it. `more` is
   * said after what every program says about it.
   */
  material(
    get: Get<Lowercase<Material>>,
    put: Put<Lowercase<Material>>,
    { more, ...o }: Omit<RowOptions, "help"> & { more?: Words } = {},
  ): HTMLElement {
    return this.choice(this.t("Material"), materials(), get, put, {
      ...o,
      help: () => `${materialHelp(this.t)} ${more === undefined ? "" : said(more)}`.trim(),
    });
  }

  /** One of the filaments, chosen by its colour; the other options are those of `filamentChoice`. */
  filament(
    label: Words,
    o: RowOptions & Omit<FilamentChoice, "label" | "t" | "narrow">,
  ): HTMLElement {
    const { id, all, none, get, put, ...options } = o;
    const choice = filamentChoice({
      ...{ id, label: said(label), t: this.t, all, none, get, put },
      narrow: false,
    });
    return this.row(label, this.follows(choice.element, choice.sync), options);
  }

  /** Something that is on or off. */
  onOff(label: Words, get: Get<boolean>, put: Put<boolean>, o: RowOptions = {}): HTMLElement {
    const input = h("input", { type: "checkbox", role: "switch" });
    input.addEventListener("change", () => {
      put(input.checked);
    });
    return this.row(
      label,
      this.follows(input, () => (input.checked = get())),
      o,
    );
  }
}

/** The materials to choose from, for a control of `segments`. */
export const materials = (): fields.Choice<Lowercase<Material>>[] =>
  MATERIAL_NAMES.map((value) => ({ value, label: value.toUpperCase() }));
/** What the choice of a material decides. */
export const materialHelp = (t: Say): string =>
  t(
    "It decides how much the print weighs. In the sun or near something hot it gets soft: PLA from about {0} °C, PETG from {1} °C, ASA from {2} °C.",
    SOFT.PLA,
    SOFT.PETG,
    SOFT.ASA,
  );

const hiddenBelow = (e: HTMLElement, root: HTMLElement): boolean => {
  const hidden = e.closest<HTMLElement>("[hidden]");
  return hidden !== null && hidden !== root && root.contains(hidden);
};

/**
 * A part of the settings that opens and closes. The browser remembers which under
 * `storedAs`: a fixed name, never the translated title, and one of this app's own, as
 * others share its storage.
 */
export function group(
  o: {
    title: string;
    storedAs: string;
    open: boolean;
    /**
     * Says while it is closed how much in it is not the standard: of the rows that are `counted`,
     * or what `count` says where a program knows it without them; only what is there and has an
     * effect. Undefined for a group with nothing to count.
     */
    changed: { rows: Rows; t: Say; count?: () => number } | undefined;
  },
  ...rows: HTMLElement[]
): HTMLDetailsElement {
  const { changed } = o;
  const inside = h("div", { class: "rows" }, ...rows);
  const count = changed?.count ?? (() => changed?.rows.changes(inside) ?? 0);
  const e = h(
    "details",
    { class: "group" },
    h("summary", {}, o.title, ...(changed ? [changedMark({ ...changed, count })] : [])),
    inside,
  );
  let was: string | null = null;
  try {
    was = localStorage.getItem(o.storedAs);
  } catch {
    // Without storage it is as at first.
  }
  e.open = was === null ? o.open : was === "true";
  e.addEventListener("toggle", () => {
    try {
      localStorage.setItem(o.storedAs, String(e.open));
    } catch {
      // It holds until the page is closed.
    }
  });
  return e;
}

/** "3 changed", for the title of a group; it is seen while that is closed. */
function changedMark({ rows, t, count }: { rows: Rows; t: Say; count: () => number }): HTMLElement {
  const mark = h("span", { class: "count" });
  return rows.follows(mark, () => {
    const n = count();
    mark.textContent = n === 0 ? "" : t("{0} changed", n);
  });
}

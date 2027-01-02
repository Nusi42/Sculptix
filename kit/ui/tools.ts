// The tools in the header of a page and the menu beside them, the same in every program.
import { otherObject, radios } from "./controls.ts";
import type { iconSet } from "./icons.ts";
import { button, h } from "./dom.ts";
import { keysBox, type Key } from "./keys.ts";
import { LANGUAGES } from "./lang.ts";
import {
  covered,
  languageEntries,
  nextTheme,
  shortcuts,
  showFromTop,
  theming,
  type Theme,
} from "./page.ts";
import type { LengthUnit } from "../print/lengths.ts";
import { welcomeHint, type Welcome } from "./welcome.ts";
import type { Direction } from "../view/solids.ts";
import type { OpenWork } from "../work/open.ts";
import { keep, kept } from "../work/store.ts";

/** The page's own icons, and `t` of its language. */
export interface Dress {
  icons: Pick<ReturnType<typeof iconSet<Record<never, never>>>, "icon" | "does">;
  t: (text: string) => string;
}

export interface Tools {
  work: Pick<OpenWork<object>, "undo" | "redo" | "canUndo" | "canRedo" | "settled">;
  /**
   * Sets everything back that is among the settings, as one step to undo; false when there was
   * nothing to set back; show the settings anew then, too, as something typed and not understood
   * may stand in them. The list of filaments is one of them and becomes the usual one for the
   * page's colours of now. What is in the menu stays, and so does how one looks at the object.
   */
  reset: { run: () => boolean };
  /** `tip` says what is opened or saved, in the page's language and without the key. */
  open: { tip: string; run: () => void };
  save: { tip: string; run: () => void };
  /** `change` gets the language that was chosen, once the work is kept for the page to load anew. */
  language: { now: string; change: (to: string) => void };
  /** The choice of colours is kept under `storedAs`; `shown` runs whenever they changed. */
  theme: { storedAs: string; shown: () => void };
  /** The program's own settings; the menu stays open while they are changed. */
  settings: readonly Node[];
  /** The hint of a first visit that leads to the printer; undefined for a program without one. */
  welcome: Welcome | undefined;
  /** The program's own buttons; they close the menu. */
  more: readonly HTMLButtonElement[];
  about: HTMLDialogElement;
  /** The program's own keys for the list of them, in columns; without any an empty list. */
  keys: readonly (readonly Key[])[];
  /** Says something to the user, already in the page's language. */
  say: (text: string) => void;
}

/**
 * Undo, redo, reset, open, save and the menu with the language, the colours, what else
 * the program sets there, and the box about it. Puts them into `into` and takes their
 * keys, so the program calls `shortcuts` no more.
 */
export function headTools(into: HTMLElement, dress: Dress, o: Tools) {
  const { icons, t } = dress;
  const square = (
    id: "undo" | "redo" | "reset" | "menu",
    name: string,
    tip: string,
    run: () => void,
  ) => button(icons.icon(id), run, { id, class: "square", "aria-label": name, title: tip });
  const file = (id: "open" | "store", name: string, tip: string, run: () => void) => {
    const b = button(icons.icon(id), run, { id, class: "file", title: tip });
    b.append(h("span", {}, name));
    return b;
  };
  // None of them leaves in a field what was typed there and not understood.
  const undoes = () => {
    otherObject();
    o.work.undo();
  };
  const redoes = () => {
    otherObject();
    o.work.redo();
  };
  const opens = () => {
    otherObject();
    o.open.run();
  };
  const undo = square("undo", t("Undo"), `${t("Undo")} (Ctrl+Z)`, () => {
    undoes();
  });
  const redo = square("redo", t("Redo"), `${t("Redo")} (Ctrl+Y)`, () => {
    redoes();
  });
  const reset = t("Reset to standard settings");
  /** Whether it was said that the work gets lost; then the language counts more. */
  let warned = false;
  const language = languageList(t, o.language.now, (to) => {
    o.work.settled().then(
      () => {
        o.language.change(to);
      },
      () => {
        if (warned) o.language.change(to);
        else {
          warned = true;
          language.value = o.language.now;
          o.say(
            t(
              "The browser cannot keep your work. Save it as a file, then choose the language again.",
            ),
          );
        }
      },
    );
  });
  const settings = h(
    "div",
    { class: "menu-settings" },
    h("div", { class: "language" }, icons.icon("language"), language),
    themeButton(dress, o.theme.storedAs, o.theme.shown),
    ...o.settings,
  );
  const keys = keysBox(t, o.keys);
  /** What opened it is gone by then: the keyboard goes on from the button of the menu. */
  const show = (dialog: HTMLDialogElement) => {
    dialog.addEventListener(
      "close",
      () => {
        menu.focus();
      },
      { once: true },
    );
    showFromTop(dialog);
  };
  const box = h(
    "div",
    { id: "menu-box", hidden: true },
    settings,
    ...o.more,
    button(t("Keyboard shortcuts"), () => {
      show(keys);
    }),
    button(t("About"), () => {
      show(o.about);
    }),
  );
  const isMenuOpen = () => box.hidden === false;
  const openMenu = (open: boolean) => {
    if (open) hint?.done();
    box.hidden = !open;
    menu.setAttribute("aria-expanded", String(open));
  };
  const menu = square("menu", t("Menu"), t("Menu"), () => {
    openMenu(!isMenuOpen());
  });
  menu.setAttribute("aria-controls", box.id);
  const toPrinter = () => {
    openMenu(true);
    box.querySelector<HTMLElement>("#printer")?.focus();
  };
  const hint = o.welcome && welcomeHint(t, o.welcome, { toPrinter, menu });
  openMenu(false);
  // Before the click arrives, so that a button elsewhere on the page can open the menu.
  document.addEventListener(
    "click",
    (e) => {
      const way = e.composedPath();
      if (!way.includes(menu) && !way.includes(settings)) openMenu(false);
    },
    { capture: true },
  );
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !isMenuOpen()) return;
    // For the listeners of the program: it means nothing else then.
    e.preventDefault();
    openMenu(false);
    menu.focus();
  });
  shortcuts({
    save: o.save.run,
    open: opens,
    undo: undoes,
    redo: redoes,
  });
  // What hangs on the button of the menu needs its rules.
  into.classList.add("tools");
  into.append(
    undo,
    redo,
    square("reset", reset, reset, () => {
      otherObject();
      o.say(
        o.reset.run()
          ? t("Done. Undo brings your design back.")
          : t("All settings are the standard ones already."),
      );
    }),
    file("open", t("Open"), `${o.open.tip} (Ctrl+O)`, opens),
    file("store", t("Save"), `${o.save.tip} (Ctrl+S)`, o.save.run),
    menu,
    ...(hint ? [hint.element] : []),
    box,
  );
  const sync = () => {
    undo.disabled = !o.work.canUndo;
    redo.disabled = !o.work.canRedo;
  };
  sync();
  return {
    openMenu,
    /** Opens the menu at the printer, where the program has put `printerRows`. */
    toPrinter,
    /** A button that says which printer or bed counts and leads there; `sync` it when that changes. */
    printerButton: (says: () => string) => {
      const element = button(says(), toPrinter, { class: "to-printer", "aria-haspopup": "true" });
      return { element, sync: () => (element.textContent = says()) };
    },
    isMenuOpen,
    /** Greys out undo and redo when there is no step for them. */
    sync,
  };
}

/** Millimetres or inches, for the settings in the menu; `sync` shows what `get` gives. */
export function lengthChoice(
  t: Dress["t"],
  { get, put }: { get: () => LengthUnit; put: (to: LengthUnit) => void },
): { element: HTMLElement; sync: () => void } {
  const all = radios<LengthUnit>(
    "unit",
    [
      { value: "mm", label: t("Millimetres"), inside: document.createTextNode("mm") },
      { value: "in", label: t("Inches"), inside: document.createTextNode("in") },
    ],
    put,
  );
  const sync = () => {
    for (const one of all) one.input.checked = one.value === get();
  };
  sync();
  const element = h(
    "div",
    { id: "unit", class: "segments", role: "radiogroup", "aria-label": t("Unit of length") },
    ...all.map((one) => one.element),
  );
  return { element, sync };
}

/** Goes through the colours: like the system, light, dark. The page follows at once. */
function themeButton(
  { icons: { icon }, t }: Dress,
  storedAs: string,
  shown: () => void,
): HTMLButtonElement {
  const names: Record<Theme, string> = {
    auto: t("Colours: like the system"),
    light: t("Colours: light"),
    dark: t("Colours: dark"),
  };
  const before = kept(storedAs);
  let theme: Theme = before === "light" || before === "dark" ? before : "auto";
  const say = () => {
    choice.replaceChildren(icon(theme), names[theme]);
  };
  const choice = button(
    "",
    () => {
      theme = nextTheme(theme);
      keep(storedAs, theme);
      follow(theme);
      say();
    },
    { id: "theme" },
  );
  const follow = theming(theme, shown);
  say();
  return choice;
}

function languageList(
  t: Dress["t"],
  language: string,
  change: (to: string) => void,
): HTMLSelectElement {
  const list = h(
    "select",
    { id: "language", "aria-label": t("Language") },
    ...languageEntries(LANGUAGES),
  );
  list.value = language;
  list.addEventListener("change", () => {
    change(list.value);
  });
  return list;
}

export interface Looks {
  /** The view they are for; their keys count while it is shown. */
  canvas: HTMLElement;
  /** Shift and 1 to 4 do it everywhere; the digits alone too, where they mean nothing else. */
  keys: "digits" | "with Shift";
  look: (from: Direction) => void;
  /**
   * The short message of the page: a button that has no effect now says why when it is pressed, as
   * a finger and the keyboard see no tooltip. The text is translated.
   */
  say: (text: string) => void;
  /**
   * Whether what is shown lies on print beds now, asked again by `sync`: nothing is cut open or lit
   * there. Undefined for a view that never shows them.
   */
  onBeds: (() => boolean) | undefined;
  /**
   * A button that shows plain colours and lines instead of what comes off the printer.
   * The choice is kept under `storedAs`, and `show` hears of it at once and whenever it
   * changes; while the light is on, the other look is shown. Undefined is for a view that has one
   * look only.
   */
  plain: { storedAs: string; show: (plain: boolean) => void } | undefined;
  /**
   * A button that takes the front half away, to look inside. `open` does it; `why` says
   * why it has no effect now for another reason than `onBeds`, asked again by `sync`.
   * Undefined is for a view of what has no inside.
   */
  cut: { open: (open: boolean) => void; why: () => string | undefined } | undefined;
  /**
   * Buttons that come closer, go farther away, and show all of it from where one looks now, such as
   * `closer` and `whole` of `SolidsView`. Undefined where the program has such buttons elsewhere.
   */
  zoom: { closer: (times: number) => void; whole: () => void } | undefined;
  /**
   * A button that turns a light on in the solids: `light` of `SolidsView`. The choice is kept under
   * `storedAs`, and is `first` before there was one. `show` hears of it at once and whenever it
   * changes. `there` is whether there is something to light: else the button is left out, and the
   * light is off. `why` says why it has no effect now for another reason than `onBeds` and a solid
   * that is cut open, such as `lightFault`. `sync` asks both again. While it is on, the `.model`
   * around the canvas is dark and says that this is a rough preview.
   */
  light?: {
    storedAs: string;
    first: boolean;
    there: () => boolean;
    show: (on: boolean) => void;
    why: () => string | undefined;
  };
}

/** One press of a button comes closer by so much. */
const CLOSER = 1.25;

/** Buttons that look at the solids from where one wants, and choose how they are shown. */
export function lookButtons(
  { icons: { icon }, t }: Dress,
  { canvas, keys, look, say, onBeds, plain, cut, zoom, light }: Looks,
) {
  const all: [Direction, name: string, tip: string][] = [
    ["home", t("Corner"), t("Look from: corner")],
    ["front", t("Front"), t("Look from: front")],
    ["top", t("Top"), t("Look from: top")],
    ["below", t("Below"), t("Look from: below")],
  ];
  const buttons = all.map(([from, name, tip], i) => {
    const key = `Shift+${i + 1}`;
    return button(
      icon(from === "home" ? "cube" : from),
      () => {
        look(from);
      },
      {
        class: "square",
        "aria-label": name,
        "aria-keyshortcuts": key,
        title: `${tip} (${key})`,
      },
    );
  });
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || covered() || canvas.clientWidth === 0) return;
    const { target } = e;
    if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return;
    if (target instanceof HTMLInputElement && /^(text|number|search)$/.test(target.type)) return;
    // With Shift, each keyboard has other signs on its digits.
    const shifted = e.shiftKey ? /^Digit(\d)$/.exec(e.code)?.[1] : undefined;
    const i = Number(shifted ?? (keys === "digits" ? e.key : undefined)) - 1;
    const from = all[i];
    if (from && buttons[i]?.hidden === false) look(from[0]);
  });
  let isOpen = false;
  const cutter = button(
    icon("cut"),
    () => {
      if (isOut(cutter, say)) return;
      isOpen = !isOpen;
      // The cut faces the front.
      if (isOpen) look("home");
      sync();
    },
    { class: "square", id: "cut", "aria-label": t("Cut open") },
  );
  let wasOpen = false;
  const changed = () => {
    sync();
  };
  const lamp =
    light &&
    lightButton(icon("bulb"), t, canvas, {
      ...{ ...light, say, changed },
      why: () =>
        light.why() ??
        (onBeds?.()
          ? t("On the print bed the light is off.")
          : wasOpen
            ? t("Cut open it is shown without light.")
            : undefined),
    });
  const plainer =
    plain &&
    toggled(
      icon("plain"),
      { id: "plain", class: "square", "aria-label": t("Plain view") },
      t("Plain colours and lines"),
      {
        ...{ ...plain, say, changed, first: false },
        why: () => (lamp?.isOn() ? t("Turn the light off to see this.") : undefined),
      },
    );
  const sync = () => {
    const why = onBeds?.() ? t("On the print bed nothing is cut open.") : cut?.why();
    putOut(cutter, why, t("Takes the front half away, to look inside"));
    const open = isOpen && why === undefined;
    cutter.setAttribute("aria-pressed", String(open));
    if (open !== wasOpen) cut?.open(open);
    wasOpen = open;
    // Each may depend on those before.
    lamp?.sync();
    plainer?.sync();
  };
  sync();
  const nearer: [icon: "farther" | "closer" | "whole", name: string, run: () => void][] = zoom
    ? [
        ["farther", t("Zoom out"), () => zoom.closer(1 / CLOSER)],
        ["closer", t("Zoom in"), () => zoom.closer(CLOSER)],
        ["whole", t("Show all"), () => zoom.whole()],
      ]
    : [];
  const element = h(
    "div",
    { class: "looks", role: "group", "aria-label": t("Look from") },
    ...buttons,
    ...(cut ? [cutter] : []),
    ...(lamp ? [lamp.element] : []),
    ...(plainer ? [plainer.element] : []),
    ...nearer.map(([id, name, run]) =>
      button(icon(id), run, { class: "square zoom", "aria-label": name, title: name }),
    ),
  );
  element.prepend(opener(element, icon("look"), t("Look from")));
  return {
    /** Asks anew whether something can be cut open, lit, or shown plainly. */
    sync,
    element,
    /** Leaves out where nothing is to be seen from, with its key. */
    offer: (directions: readonly Direction[]): void => {
      all.forEach(([from], i) => {
        const one = buttons[i];
        if (one) one.hidden = !directions.includes(from);
      });
    },
  };
}

/** In a narrow view the buttons would cover what is looked at: this one brings them, until one is used. */
function opener(group: HTMLElement, inside: Node, name: string): HTMLButtonElement {
  const put = (open: boolean) => {
    group.classList.toggle("open", open);
    b.setAttribute("aria-expanded", String(open));
  };
  const isOpen = () => group.classList.contains("open");
  const b = button(
    inside,
    () => {
      put(!isOpen());
    },
    { class: "square opener", "aria-label": name, title: name, "aria-expanded": "false" },
  );
  const close = () => {
    if (!isOpen()) return;
    const inUse = group.contains(document.activeElement);
    put(false);
    if (inUse && b.checkVisibility()) b.focus();
  };
  group.addEventListener("click", (e) => {
    // One press of these is seldom enough.
    if (!(e.target as Element).closest(".opener, .zoom")) close();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!group.contains(e.target as Node)) close();
  });
  group.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !isOpen()) return;
    // It means nothing else then.
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  return b;
}

/**
 * Puts a button out while there is a reason. It can still be reached and pressed, to hear it: see
 * `isOut`.
 */
function putOut(b: HTMLButtonElement, why: string | undefined, tip: string): void {
  b.setAttribute("aria-disabled", String(why !== undefined));
  b.title = why ?? tip;
  b.ariaDescription = why ?? null;
}
/** Whether a button that is pressed is out; it says why then. */
function isOut(b: HTMLButtonElement, say: (text: string) => void): boolean {
  if (b.ariaDisabled !== "true") return false;
  if (b.title !== "") say(b.title);
  return true;
}

interface Toggled {
  element: HTMLButtonElement;
  /** Asks anew whether it has an effect. */
  sync: () => void;
  isOn: () => boolean;
}
interface Toggle {
  storedAs: string;
  first: boolean;
  show: (on: boolean) => void;
  why: () => string | undefined;
  say: (text: string) => void;
  changed: () => void;
}
/** A button that stays pressed, also for the next visit; it is out while `why` has a reason. */
function toggled(
  inside: Node,
  more: Record<"id" | "class" | "aria-label", string>,
  tip: string,
  { storedAs, first, show, why, say, changed }: Toggle,
): Toggled {
  const before = kept(storedAs);
  let wanted = before === null ? first : before === "true";
  let was: boolean | undefined;
  const element = button(
    inside,
    () => {
      if (isOut(element, say)) return;
      wanted = !wanted;
      keep(storedAs, String(wanted));
      // What is shown now may be a reason for the other buttons.
      changed();
    },
    more,
  );
  const sync = () => {
    const reason = why();
    putOut(element, reason, tip);
    const on = wanted && reason === undefined;
    element.setAttribute("aria-pressed", String(on));
    if (on !== was) show(on);
    was = on;
  };
  return { element, sync, isOn: () => was === true };
}

function lightButton(
  inside: Node,
  t: Dress["t"],
  canvas: HTMLElement,
  { there, show, why, ...o }: Toggle & { there: () => boolean },
): Toggled {
  const around = canvas.closest<HTMLElement>(".model");
  if (!around) throw new Error("the view lies in no .model, which gets dark for the light");
  const whole = h(
    "span",
    { id: "rough" },
    t("Rough preview. Infill, filament and your light change it."),
  );
  const said = h(
    "p",
    { class: "rough", hidden: true },
    whole,
    // A small view has no room for more.
    h("span", { class: "brief", "aria-hidden": "true" }, t("Rough preview")),
  );
  canvas.after(said);
  const made = toggled(
    inside,
    { id: "light-on", class: "square bulb", "aria-label": t("Light on") },
    t("Shows it with the light on"),
    {
      ...o,
      show: (on) => {
        around.toggleAttribute("data-lit", on);
        said.hidden = !on;
        if (on) made.element.setAttribute("aria-describedby", whole.id);
        else made.element.removeAttribute("aria-describedby");
        show(on);
      },
      why: () => (there() ? why() : ""),
    },
  );
  return {
    ...made,
    sync: () => {
      made.element.hidden = !there();
      made.sync();
    },
  };
}

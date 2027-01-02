// What the page of every program does around its own work: say something, show that
// it is busy, take files and the usual keys. Texts come translated from the app.
import { otherObject } from "./controls.ts";
import { h, typing } from "./dom.ts";
import type { Say } from "./filament.ts";
import { Superseded } from "../work/desk.ts";
import { messageOf } from "../work/message.ts";
import { kept } from "../work/store.ts";

export interface Announcer {
  /**
   * What stays true whatever changes, such as that nothing can be kept, is `lasting`: `clear`
   * leaves it for its time.
   */
  (text: string, lasting?: "lasting"): void;
  /** Takes the message away, before the next change makes it untrue; not a lasting one. */
  clear: () => void;
}

/**
 * Shows a message for a while in `line`, at the lower edge of the view; the next one takes
 * its place.
 */
export function announcer(line: HTMLElement, forMs: number): Announcer {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lasts = false;
  const hide = () => {
    clearTimeout(timer);
    line.hidden = true;
  };
  const say = (text: string, lasting?: "lasting") => {
    lasts = lasting !== undefined;
    line.textContent = text;
    line.hidden = false;
    // Below the view lies the area with the export, and on a phone the settings below that.
    const area = document.querySelector("footer")?.getBoundingClientRect();
    line.style.bottom = area?.height ? `${innerHeight - area.top + 8}px` : "";
    clearTimeout(timer);
    timer = setTimeout(() => {
      lasts = false;
      hide();
    }, forMs);
  };
  return Object.assign(say, {
    clear: () => {
      if (!lasts) hide();
    },
  });
}

/**
 * Gives what runs the work of a button and says what went wrong with it. A question that a newer
 * one took the place of went right.
 */
export const runner =
  (t: Say, say: (text: string) => void) =>
  (work: () => Promise<unknown>): void => {
    // Also what it throws before its first wait.
    void (async () => work())().catch((e: unknown) => {
      if (!(e instanceof Superseded)) say(t(messageOf(e)));
    });
  };

/**
 * The line in the view that says how large the squares below the object are, in mm. Call
 * `sync` after another unit or object.
 */
export function scaleLine(t: Say, square: () => number, length: (mm: number) => string) {
  const element = h("p", { class: "scale" });
  const sync = () => {
    element.textContent = t("1 square = {0}", length(square()));
  };
  sync();
  return { element, sync };
}

/**
 * Says in `line` what is being done, once that takes longer than a second, and from three
 * seconds on for how long already; of several things the last one begun. What it returns
 * begins one, with its text, and returns what ends it. Until then the page's body has
 * `data-busy`.
 */
export function progress(line: HTMLElement): (text: string) => () => void {
  const jobs = new Map<symbol, { text: string; since: number }>();
  // Apart from the text: it changes all the time, which nobody wants read out.
  const said = h("span", { role: "status" });
  const clock = h("span", { class: "clock", "aria-hidden": "true" });
  line.removeAttribute("role");
  line.replaceChildren(said, clock);
  const { lang } = document.documentElement;
  const seconds = new Intl.NumberFormat(lang || "en", {
    ...{ style: "unit", unit: "second", unitDisplay: "narrow" },
  } as const);
  let timer: ReturnType<typeof setInterval> | undefined;
  const say = () => {
    const now = performance.now();
    const shown = [...jobs.values()].filter((j) => now - j.since >= 1000).at(-1);
    line.hidden = shown === undefined;
    const text = shown?.text ?? "";
    if (said.textContent !== text) said.textContent = text;
    const taken = shown ? Math.floor((now - shown.since) / 1000) : 0;
    clock.textContent = taken < 3 ? "" : seconds.format(taken);
  };
  return (text) => {
    const job = Symbol();
    jobs.set(job, { text, since: performance.now() });
    document.body.toggleAttribute("data-busy", true);
    timer ??= setInterval(say, 250);
    say();
    return () => {
      jobs.delete(job);
      if (jobs.size === 0) {
        document.body.removeAttribute("data-busy");
        clearInterval(timer);
        timer = undefined;
      }
      say();
    };
  };
}

export type Theme = "auto" | "light" | "dark";
export const THEMES = ["auto", "light", "dark"] as const;

const darkSystem = () => matchMedia("(prefers-color-scheme: dark)");
/** Whether the page is dark, also before `theming` has set it; `storedAs` is where the choice is kept. */
export function isDark(storedAs: string): boolean {
  const theme = document.documentElement.dataset.theme ?? kept(storedAs);
  return theme === "dark" || (theme !== "light" && darkSystem().matches);
}

/**
 * Lets the page follow the chosen colours, and the system's with "auto": it sets
 * `data-theme` and tells `shown`. What it returns shows another choice.
 */
export function theming(chosen: Theme, shown: (dark: boolean) => void): (theme: Theme) => void {
  const system = darkSystem();
  let now = chosen;
  const show = () => {
    const dark = now === "auto" ? system.matches : now === "dark";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    shown(dark);
  };
  system.addEventListener("change", show);
  show();
  return (theme) => {
    now = theme;
    show();
  };
}

/** What one click after the other goes through. */
export const nextTheme = (theme: Theme): Theme =>
  THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] ?? "auto";

/** The entries of a list of languages, each by its own name. */
export const languageEntries = (
  languages: readonly (readonly [code: string, name: string])[],
): HTMLOptionElement[] =>
  languages.map(([code, name]) => h("option", { value: code, lang: code }, name));

/** Whether a dialog lies over the page. Then nobody sees what a key or a file would change. */
export const covered = (): boolean => document.querySelector("dialog[open]") !== null;

/**
 * Ctrl+S, Ctrl+O, Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, with Cmd on a Mac. The browser never
 * saves or opens the page itself. Under a dialog nothing happens, and undo is left
 * to a field while something is being typed there.
 */
export function shortcuts(on: {
  save: () => void;
  open: () => void;
  undo: () => void;
  redo: () => void;
}): void {
  const isTyping = typing();
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "s" || key === "o") {
      e.preventDefault();
      if (covered() || e.repeat) return;
      // What is being typed counts, too.
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
      (key === "s" ? on.save : on.open)();
      return;
    }
    const act = key === "z" ? (e.shiftKey ? on.redo : on.undo) : key === "y" ? on.redo : undefined;
    if (!act || covered() || isTyping(e.target)) return;
    e.preventDefault();
    act();
  });
}

/**
 * Takes a file that is dropped on the page or pasted. While one is held over it, the
 * page's body has the class `over`, which frame.css shows with the text in the body's
 * `data-drop`. The page's own pictures and texts can be dragged,
 * too, and are none; under a dialog nothing is taken.
 */
export function acceptFiles(take: (file: File) => void): void {
  let ownDrag = false;
  const over = (on: boolean) => {
    document.body.classList.toggle("over", on);
  };
  const brings = (e: DragEvent) => !ownDrag && e.dataTransfer?.types.includes("Files") === true;
  document.addEventListener("dragstart", () => (ownDrag = true));
  document.addEventListener("dragend", () => (ownDrag = false));
  document.addEventListener("dragover", (e) => {
    if (!brings(e)) return;
    // Else the browser would open the file in place of the page.
    e.preventDefault();
    over(!covered());
  });
  document.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) over(false);
  });
  document.addEventListener("drop", (e) => {
    over(false);
    if (!brings(e)) return;
    e.preventDefault();
    const file = e.dataTransfer?.files[0];
    if (file && !covered()) take(file);
  });
  document.addEventListener("paste", (e) => {
    const file = e.clipboardData?.files[0];
    if (!file || covered()) return;
    // Office programs put a picture beside the text that was copied; a field wants the text.
    const field =
      e.target instanceof Element && e.target.closest("input, textarea, [contenteditable]");
    if (field && e.clipboardData?.types.includes("text/plain")) return;
    e.preventDefault();
    take(file);
  });
}

/** Opens a box at its beginning: the button that takes the keyboard is at its end. */
export function showFromTop(box: HTMLDialogElement): void {
  box.showModal();
  box.scrollTop = 0;
}

/** Keeps a copy of a page from the web, to show it at once and without a network. */
export function keepOffline(): void {
  if ("serviceWorker" in navigator && isSecureContext && location.protocol.startsWith("http"))
    navigator.serviceWorker.register("./sw.js").catch(() => undefined);
}

/**
 * Keeps the control in use where it is on the screen while `change` shows the settings in
 * `panel` anew: when rows below it go, a panel scrolled to its end gets shorter and would
 * drop it from under the pointer. The panel keeps as much room at its end as that takes,
 * until it is scrolled away. No cure for rows that come and go above a control: what
 * decides belongs above what it decides.
 *
 * `of` names whose settings the panel shows after the change. When these are others than
 * before, it is scrolled to where they were last, at first to their beginning.
 */
export function steady(panel: HTMLElement): (change: () => void, of: string) => void {
  const scrolled = new Map<string, number>();
  let shown: string | undefined;
  let used: Element | undefined;
  let spare = 0;
  const keep = (px: number) => {
    spare = Math.max(0, Math.ceil(px));
    panel.style.setProperty("--spare", `${spare}px`);
  };
  const below = () => panel.scrollHeight - panel.clientHeight - panel.scrollTop;
  // The browser's own way to do this would correct a second time.
  panel.style.overflowAnchor = "none";
  for (const event of ["pointerdown", "focusin", "keydown"])
    panel.addEventListener(event, (e) => (used = e.target as Element), true);
  panel.addEventListener("scroll", () => {
    if (spare === 0) return;
    if (panel.scrollTop <= 0) keep(0);
    else if (below() > 1) keep(spare - below());
  });
  return (change, of) => {
    if (shown !== undefined && shown !== of) {
      otherObject();
      scrolled.set(shown, panel.scrollTop);
      shown = of;
      change();
      keep(0);
      panel.scrollTop = scrolled.get(of) ?? 0;
      return;
    }
    shown = of;
    const top = () => (used?.isConnected && used.checkVisibility() ? used : undefined);
    const one = top();
    const before = one?.getBoundingClientRect().top;
    change();
    if (before === undefined || top() !== one || !one) return;
    const moved = one.getBoundingClientRect().top - before;
    if (Math.abs(moved) < 1) return;
    // Twice: the first may only fill a panel that is longer than what is in it.
    for (let i = 0; i < 2 && moved > below(); i++) keep(spare + moved - below());
    panel.scrollTop += moved;
  };
}

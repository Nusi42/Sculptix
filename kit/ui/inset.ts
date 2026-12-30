// A small picture over the view that belongs to the setting in use: what it measures, or
// how it was before. What is in it is the program's; when it comes and goes, and where it
// lies beside a phone's keyboard, is the same everywhere.
import { h } from "./dom.ts";

/** So much of the page must be covered before it is a keyboard and no toolbar. */
const KEYBOARD = 120;
/** How long it stays after a finger has left a control that takes no focus. */
const LINGER = 2000;
const CONTROL = "input,select,button,textarea,[tabindex]";

export interface InsetOptions {
  /** The settings. */
  panel: HTMLElement;
  /** What it lies over; pressing it closes the picture. The program puts `element` there. */
  view: HTMLElement;
  /** What a row of settings is. */
  row?: string;
  /**
   * What to show for a row, if anything. `first` is true once when a row comes into use,
   * before anything changes: the time to keep what was. Rows that a mouse only points at
   * are asked for as well, never as the first.
   */
  content: (row: HTMLElement, first: boolean) => Element | undefined;
  /** The row is no longer in use. */
  gone?: (row: HTMLElement) => void;
}

export class Inset {
  readonly element = h("div", { id: "inset", hidden: true });
  private readonly o: InsetOptions;
  /** The row in use, and the one that the mouse points at. */
  private used: HTMLElement | undefined;
  private pointed: HTMLElement | undefined;
  /** Its explanation is open: it stays without the focus. */
  private pinned = false;
  /** A finger or a button is down on a control. */
  private held = false;
  private leaving: ReturnType<typeof setTimeout> | undefined;

  constructor(o: InsetOptions) {
    this.o = o;
    const { panel, view } = o;
    const rowOf = (e: Event) =>
      (e.target as Element).closest<HTMLElement>(o.row ?? "[data-key]") ?? undefined;
    const markOf = (e: Event) => (e.target as Element).closest(".info");
    const all = () => {
      this.pointed = undefined;
      this.use(undefined);
    };
    // Not every browser gives a control the focus when a finger touches it.
    panel.addEventListener(
      "pointerdown",
      (e) => {
        const control = (e.target as Element).closest(CONTROL);
        if (!control || control.matches(":disabled") || markOf(e)) return;
        this.held = true;
        this.use(rowOf(e), this.pinned && rowOf(e) === this.used);
      },
      true,
    );
    const released = (e: PointerEvent) => {
      if (!this.held) return;
      this.held = false;
      if (this.pinned || this.used?.contains(document.activeElement)) return;
      // The touch became a scroll: the control was not meant.
      if (e.type === "pointercancel") this.use(undefined);
      else
        this.leaving = setTimeout(() => {
          this.use(undefined);
        }, LINGER);
    };
    document.addEventListener("pointerup", released, true);
    document.addEventListener("pointercancel", released, true);
    panel.addEventListener("focusin", (e) => {
      // Before the click on a mark, which decides itself.
      if (markOf(e) && this.held) return;
      this.use(rowOf(e), this.pinned && rowOf(e) === this.used);
    });
    panel.addEventListener("focusout", (e) => {
      if (!e.relatedTarget && !this.pinned && !this.held && rowOf(e) === this.used)
        this.use(undefined);
    });
    panel.addEventListener("click", (e) => {
      const mark = markOf(e);
      if (!mark) return;
      const open = mark.getAttribute("aria-expanded") === "true";
      this.use(open ? rowOf(e) : undefined, open);
    });
    panel.addEventListener("pointerover", (e) => {
      if (e.pointerType !== "mouse" || rowOf(e) === this.pointed) return;
      this.pointed = rowOf(e);
      this.show();
    });
    panel.addEventListener("pointerleave", () => {
      if (!this.pointed) return;
      this.pointed = undefined;
      this.show();
    });
    view.addEventListener("pointerdown", (e) => {
      if (!this.element.contains(e.target as Node)) all();
    });
    this.element.addEventListener("click", (e) => {
      e.stopPropagation();
      all();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") all();
    });
    const place = () => {
      this.place();
    };
    for (const event of ["resize", "scroll"]) window.visualViewport?.addEventListener(event, place);
    panel.addEventListener("scroll", place);
  }

  private use(row: HTMLElement | undefined, pinned = false): void {
    clearTimeout(this.leaving);
    this.pinned = pinned;
    const was = this.used;
    this.used = row;
    if (was && was !== row) this.o.gone?.(was);
    this.show(row !== undefined && row !== was);
  }

  private ask(row: HTMLElement | undefined, first: boolean): Element | undefined {
    return row?.isConnected && row.checkVisibility() ? this.o.content(row, first) : undefined;
  }

  /** Asks anew what to show: after every change of what the settings are of. */
  show(first = false): void {
    const mine = this.ask(this.used, first);
    const inside = (this.pointed === this.used ? undefined : this.ask(this.pointed, false)) ?? mine;
    this.element.hidden = !inside;
    this.element.replaceChildren(...(inside ? [inside] : []));
    this.place();
  }

  /** With the keyboard of a phone open, it lies in what is left to see of the page. */
  private place(): void {
    const seen = window.visualViewport;
    const covered = seen !== null && innerHeight - seen.height * seen.scale > KEYBOARD;
    this.element.classList.toggle("floating", covered);
    if (!covered || !this.used || this.element.hidden) {
      this.element.style.top = "";
      return;
    }
    const { top, bottom } = this.used.getBoundingClientRect();
    const visible = { top: seen.offsetTop, bottom: seen.offsetTop + seen.height };
    const y = besideKeyboard(visible, { top, bottom }, this.element.offsetHeight);
    this.element.style.top = `${y}px`;
  }
}

interface Around {
  top: number;
  bottom: number;
}
/**
 * Where it lies while a keyboard covers part of the page: at the top of what is left to
 * see, or at its bottom when the row in use is at the top.
 */
export function besideKeyboard(seen: Around, row: Around, high: number): number {
  const edge = 6;
  const above = seen.top + edge;
  return row.top < above + high + edge ? Math.max(above, seen.bottom - high - edge) : above;
}

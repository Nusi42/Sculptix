// The guard of "a control changes only what lies below it": whatever is used, it stays where it
// is, and so does everything above, with its values. Else the next click would hit something else.
// Only the line with what is really used of a number (`used` of a row) may come and go above it:
// that has to be said, and `steady` keeps the control where it is on the screen meanwhile.
import type { Page } from "@playwright/test";

export interface Order {
  /** The scrolling element with the settings, usually "#settings". */
  panel: string;
  /** Matches while something is computed; else `data-busy` or `data-ready="false"` of the body. */
  busy?: string;
  /** What else in the panel has a place to keep, beside rows, titles of groups and paragraphs. */
  places?: string;
  /** Buttons that set something, as all others are left alone. */
  buttons?: string;
  /** Controls inside these are not used. */
  except?: string;
  /** Names of rows that are two views of one value: those may change each other. */
  pairs?: readonly string[];
  /** For how many ms nothing may be computed before a use is over. */
  quiet?: number;
}
interface Use {
  /** What all controls said before. */
  was: string;
  /** "Width: 0" */
  name: string;
  /** The row it is in. */
  row: string;
  faults: { text: string; changes?: string }[];
  /** Whether there is something to undo: a number beyond its limit changes nothing. */
  changed: boolean;
}
interface Helper {
  settle: (quiet: number) => Promise<void>;
  count: () => number;
  all: () => string;
  use: (nth: number, quiet: number) => Promise<Use | undefined>;
}
type Helped = Window & { kitOrder?: Helper };

/**
 * Uses every control that is shown and takes it back: a number goes up, and to 0 or its least, a
 * list to its last other choice. What went wrong, a line each, to be compared with an empty list;
 * how to get to the settings is up to the test. Numbers have to be shown in mm and with a decimal
 * point, as with `asUsual`; what else stands in a field is left alone.
 */
export async function orderFaults(page: Page, o: Order): Promise<string[]> {
  const quiet = o.quiet ?? 70;
  await page.evaluate(help, {
    panel: o.panel,
    busy: o.busy ?? 'body[data-busy], body[data-ready="false"]',
    places: ["summary", ".row", "p", o.places].filter(Boolean).join(),
    buttons: ["[data-value]", o.buttons].filter(Boolean).join(),
    except: o.except ?? "",
  });
  const settle = () => page.evaluate((ms) => (window as Helped).kitOrder?.settle(ms), quiet);
  await settle();
  const count = await page.evaluate(() => (window as Helped).kitOrder?.count() ?? 0);
  // Nothing would be looked at then, and nothing found.
  if (count < 2) return [`only ${count} controls are shown in ${o.panel}`];
  const pairs = new Set(o.pairs);
  const faults: string[] = [];
  for (let nth = 0; nth < count; nth++) {
    const use = await page.evaluate(
      ([nth, quiet]) => (window as Helped).kitOrder?.use(nth, quiet),
      [nth, quiet] as const,
    );
    if (!use) throw new Error(`there is no control ${nth} of ${count} any more`);
    for (const { text, changes } of use.faults)
      if (changes === undefined || !pairs.has(use.row) || !pairs.has(changes))
        faults.push(`${use.name} ${text}`);
    if (!use.changed) continue;
    await page.keyboard.press("Control+z");
    await settle();
    // All that follow would be looked at in another state.
    const now = await page.evaluate(() => (window as Helped).kitOrder?.all());
    if (now !== use.was) return [...faults, `${use.name} is not taken back by one undo`];
  }
  return faults;
}

/** Runs in the page: finds rows, uses what is in them and says what has moved. */
function help(o: Record<"panel" | "busy" | "places" | "buttons" | "except", string>) {
  const found = document.querySelector<HTMLElement>(o.panel);
  if (!found) throw new Error(`no ${o.panel}`);
  const root = found;
  const style = document.createElement("style");
  style.textContent = ".used { position: absolute }";
  document.head.append(style);
  const seen = (e: Element) => e.checkVisibility() && e.getBoundingClientRect().height > 0;
  const nameOf = (e: Element): string => {
    // What a closed group says beside its title is no part of its name.
    const name = e.matches("summary")
      ? e.firstChild
      : (e.querySelector(".name > label, .name > span, :scope > label") ??
        // The name of a line in a list is a button, with tags beside it that come and go.
        e.querySelector(":scope > .name"));
    return ((name ?? e).textContent ?? "").trim().slice(0, 40);
  };
  const pressed = (b: Element) => b.ariaPressed ?? b.ariaChecked ?? b.className;
  /** What the controls in it say, and which buttons are pressed. */
  const valueOf = (e: Element) =>
    [...e.querySelectorAll<HTMLInputElement>(`input, select, ${o.buttons}`)]
      .filter(seen)
      .map((i) =>
        i.matches("[type=checkbox], [type=radio]")
          ? i.checked
          : i.matches("input, select")
            ? i.value
            : pressed(i),
      )
      .join();
  /** Where something lies in the panel, however far that is scrolled. */
  const top = (e: Element) =>
    e.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
  const above = (control: Element) =>
    [...root.querySelectorAll(o.places)]
      .filter(
        (e) =>
          seen(e) &&
          !e.contains(control) &&
          (e.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      )
      .map((e) => ({ e, name: nameOf(e), value: valueOf(e), top: Math.round(top(e)) }));
  const all = () => valueOf(root);
  const write = (i: HTMLInputElement | HTMLSelectElement, value: string) => {
    i.value = value;
    for (const type of ["input", "change"]) i.dispatchEvent(new Event(type, { bubbles: true }));
  };
  interface Way {
    control: HTMLElement;
    row: string;
    name: string;
    use: () => void;
  }
  const controls = () => [
    ...root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
      `input:not([type=range], [type=color], [type=file]), select, ${o.buttons}`,
    ),
  ];
  const rowOf = (i: HTMLElement) => {
    const around = i.closest(".row");
    return around ? nameOf(around) : i.textContent.trim() || (i.ariaLabel ?? "");
  };
  /** Everything that can be set, each with how to do so. */
  const uses = (): Way[] =>
    controls()
      .filter((i) => seen(i) && !i.disabled && (o.except === "" || !i.closest(o.except)))
      .flatMap((i): Way[] => {
        const row = rowOf(i);
        const click = (name: string): Way => ({
          ...{ control: i, row, name },
          use: () => {
            i.click();
          },
        });
        if (i instanceof HTMLSelectElement) {
          const others = [...i.options].filter((one) => one.value !== i.value && one.value !== "");
          return others.slice(-1).map(({ value }) => ({
            ...{ control: i, row, name: `${row}: ${value}` },
            use: () => {
              write(i, value);
            },
          }));
        }
        if (i instanceof HTMLButtonElement || i.type === "checkbox") return [click(row)];
        if (i.type === "radio") return i.checked ? [] : [click(`${row}: ${i.value}`)];
        const n = Number(i.value);
        if (i.value === "" || Number.isNaN(n)) return [];
        // At 0, or the least it can be, something may switch off.
        return [String(n + 2), "0"].map((v) => ({
          ...{ control: i, row, name: `${row}: ${v}` },
          use: () => {
            write(i, v);
          },
        }));
      });
  /** Until nothing is computed for so many ms; meanwhile it watches where the control is. */
  const settled = async (quiet: number, watch: () => void) => {
    let since = performance.now();
    while (performance.now() - since < quiet) {
      await new Promise((done) => {
        requestAnimationFrame(done);
      });
      watch();
      if (document.querySelector(o.busy)) since = performance.now();
    }
  };
  const helper: Helper = {
    settle: (quiet) => settled(quiet, () => undefined),
    count: () => uses().length,
    all,
    use: async (nth, quiet) => {
      const one = uses()[nth];
      if (!one) return undefined;
      const { control, name, row } = one;
      const [before, was] = [above(control), all()];
      const at = top(control);
      // One that is made anew by its own use is the same one in the same row.
      const same = () => controls().filter((i) => rowOf(i) === row);
      const place = same().findIndex((i) => i === control);
      let moved = 0;
      one.use();
      await settled(quiet, () => {
        if (control.isConnected && seen(control))
          moved = Math.max(moved, Math.abs(top(control) - at));
      });
      const changed = all() !== was;
      const now = control.isConnected ? control : same()[place];
      if (!now || !seen(now))
        return { name, row, was, changed, faults: [{ text: "takes itself away" }] };
      moved = Math.max(moved, Math.abs(top(now) - at));
      const faults: Use["faults"] = moved > 1 ? [{ text: `moves by ${Math.round(moved)} px` }] : [];
      const after = above(now);
      let gone = false;
      for (const b of before) {
        // One that was made anew is known by its name; the text of a paragraph may change.
        const a = after.find(
          (x) => (x.e === b.e || x.name === b.name) && Math.abs(x.top - b.top) <= 1,
        );
        // With the first one all below it have moved.
        if (!a && !gone) faults.push({ text: `moves or removes ${b.name}` });
        gone ||= !a;
        if (!a) continue;
        if (a.value !== b.value) faults.push({ text: `changes ${b.name}`, changes: b.name });
      }
      return { name, row, was, faults, changed };
    },
  };
  (window as Helped).kitOrder = helper;
}

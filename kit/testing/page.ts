// What the page tests of every program do in the same way. What returns faults gives a line for
// each, to be compared with an empty list.
import type { Page } from "@playwright/test";
import { drawsAll, plainly } from "./graphics.ts";

/**
 * As somebody finds the page who was here before: without the hint of a first visit, and in mm
 * wherever the test runs. `program` is what the names in `store.ts` begin with.
 */
export const visitedBefore = async (page: Page, program: string): Promise<void> => {
  await page.addInitScript((program) => {
    localStorage.setItem(`${program}.welcome`, "seen");
    if (localStorage.getItem(`${program}.unit`) === null)
      localStorage.setItem(`${program}.unit`, "mm");
  }, program);
};

/** How most tests find the page: used before, with solids shown plainly, and all of them drawn. */
export async function asUsual(page: Page, program: string): Promise<void> {
  drawsAll(page);
  await visitedBefore(page, program);
  await plainly(page, `${program}.plain`);
}

/** Shows the page in this language; "test" puts everything that is translated into ⟦ ⟧. */
export const inLanguage = async (page: Page, program: string, code: string): Promise<void> => {
  await page.addInitScript(
    ([name, code]) => {
      localStorage.setItem(name, code);
    },
    [`${program}.language`, code] as const,
  );
};

/** As in a browser that keeps nothing: every way to do so throws. */
export const keepsNothing = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    for (const name of ["localStorage", "indexedDB"])
      Object.defineProperty(window, name, {
        get: () => {
          throw new DOMException("no storage", "SecurityError");
        },
      });
  });
};

/**
 * Drags a file, or a text, over the page and lets go. `taken` is whether the page keeps the
 * browser from opening it, which takes both, `marked` whether it shows that it may be dropped.
 */
export const drop = (
  page: Page,
  what: string | { name: string; content: string; type?: string },
): Promise<{ taken: boolean; marked: boolean }> =>
  page.evaluate((what) => {
    const dataTransfer = new DataTransfer();
    if (typeof what === "string") dataTransfer.setData("text/plain", what);
    else dataTransfer.items.add(new File([what.content], what.name, { type: what.type ?? "" }));
    const send = (name: string) => {
      const e = new DragEvent(name, { dataTransfer, bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const over = send("dragover");
    const marked = document.body.classList.contains("over");
    return { taken: send("drop") && over, marked };
  }, what);

/** The same in every language, keys to press included. */
const SAME =
  /^(((Ctrl|Shift|Alt)\+)+\w+|PLA|PETG|ASA|mm|in|3MF|STL|STEP|OBJ|[\d.,\s×·%°-]*(mm|in)?)$/;
/**
 * What is on the page and was not translated, in the language "test" (`inLanguage`), hidden parts
 * and texts for screen readers included. `same` is what this program calls the same everywhere,
 * `except` where the user's own words are; what is said there in a tooltip, or to who hears the
 * page, is looked at all the same.
 */
export const untranslated = (
  page: Page,
  { same = [], except = "" }: { same?: readonly (string | RegExp)[]; except?: string } = {},
): Promise<string[]> =>
  page
    .evaluate((except) => {
      const out = new Set<string>();
      const look = (text: string | null) => {
        const s = text?.trim() ?? "";
        // One text may be within another; what is between them is looked at, too.
        let rest = s;
        for (let was = ""; was !== rest;) [was, rest] = [rest, rest.replace(/⟦[^⟦⟧]*⟧/g, "\n")];
        // One with an element inside is several texts, the first and the last with one bracket.
        rest = rest.replace(/⟦[^⟦⟧]*$|^[^⟦⟧]*⟧/g, "\n");
        for (const part of rest === s ? [s] : rest.split(/\n|·/)) {
          const words = rest === s ? s : part.replace(/^[\s\p{P}×]+|[\s\p{P}×]+$/gu, "");
          if (/\p{L}{2}/u.test(words)) out.add(words);
        }
      };
      const names = "script, style, pre, kbd, h1, #language, #about h2, #about summary, #inset";
      const skip = names + (except && `, ${except}`);
      const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = all.nextNode(); n; n = all.nextNode())
        if (!n.parentElement?.closest(skip)) look(n.textContent);
      for (const e of document.querySelectorAll("body *"))
        if (!e.closest(names))
          for (const name of ["aria-label", "title", "alt", "placeholder", "data-word"])
            look(e.getAttribute(name));
      return [...out];
    }, except)
    .then((all) =>
      all.filter(
        (s) => ![SAME, ...same].some((one) => (typeof one === "string" ? one === s : one.test(s))),
      ),
    );

/**
 * Which of these, such as the buttons over the view, have something else lying on their middle or
 * on their left or right end. None at all to look at is a fault, too.
 */
export const covered = (page: Page, which: string): Promise<string[]> =>
  page.locator(which).evaluateAll((all, which) => {
    const seen = all.filter((e) => e.getBoundingClientRect().width > 0 && e.checkVisibility());
    if (seen.length === 0) return [`nothing of ${which} is seen`];
    return seen.flatMap((e) => {
      const { left, top, width, height } = e.getBoundingClientRect();
      const name = e.ariaLabel ?? (e.textContent.trim() || e.id);
      const on = [width / 2, 3, width - 3]
        .map((x) => document.elementFromPoint(left + x, top + height / 2))
        .find((there) => !e.contains(there));
      return on === undefined ? [] : [`${name} lies under ${on?.id ?? "nothing"}`];
    });
  }, which);

/** By how many px the page is wider than the window. */
export const tooWide = (page: Page): Promise<number> =>
  page.evaluate(() =>
    Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  );

/**
 * Whether a first visit is led to the printer, and only that one. `open` goes to the page and
 * waits for it; what it opens has to be new to this browser.
 */
export async function firstVisitFaults(page: Page, open: () => Promise<void>): Promise<string[]> {
  const faults: string[] = [];
  const hint = page.locator("#welcome");
  await open();
  if (!(await hint.isVisible())) return ["a first visit has no hint"];
  const [box, menu, window] = await Promise.all([
    hint.boundingBox(),
    page.locator("#menu").boundingBox(),
    page.evaluate(() => [innerWidth, innerHeight] as const),
  ]);
  if (!box || !menu) return ["the hint or the menu has no place"];
  if (Math.abs(box.y - menu.y - menu.height) > 12) faults.push("the hint is not at the menu");
  if (box.x < 0 || box.x + box.width > window[0] || box.y + box.height > window[1])
    faults.push("the hint is not wholly in sight");
  await hint.getByRole("button").first().click();
  if (await hint.isVisible()) faults.push("the hint stays when it was followed");
  // The menu opens, and the keyboard is there.
  const at = await page.evaluate(() => document.querySelector("#menu-box #printer:focus") !== null);
  if (!at) faults.push("the hint does not lead to the printer");
  await open();
  if (await hint.isVisible()) faults.push("a second visit has the hint, too");
  return faults;
}

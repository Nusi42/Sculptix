// What the page tests of every program do in the same way. What returns faults gives a line for
// each, to be compared with an empty list.
import { readFileSync } from "node:fs";
import type { Browser, BrowserContextOptions, FileChooser, Locator, Page } from "@playwright/test";
import { LANGUAGES } from "../ui/lang.ts";
import { drawsAll, loseGraphics, plainly, seenIn, unlit } from "./graphics.ts";
import { alike } from "./pictures.ts";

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

/**
 * How most tests find the page: used before, with solids shown plainly and without a light, and all
 * of them drawn.
 */
export async function asUsual(page: Page, program: string): Promise<void> {
  drawsAll(page);
  await visitedBefore(page, program);
  await plainly(page, `${program}.plain`);
  await unlit(page, `${program}.lit`);
}

/** What goes wrong in the page from now on, to be compared with an empty list at the end. */
export function errorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/** A page on a phone, for fingers. Close its context at the end: `page.context().close()`. */
export const onPhone = async (
  browser: Browser,
  more: BrowserContextOptions = {},
): Promise<Page> => {
  const context = await browser.newContext({
    ...{ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true },
    ...more,
  });
  return context.newPage();
};

/** Shows the page in this language; "test" puts everything that is translated into ⟦ ⟧. */
export const inLanguage = async (page: Page, program: string, code: string): Promise<void> => {
  await page.addInitScript(
    ([name, code]) => {
      localStorage.setItem(name, code);
    },
    [`${program}.language`, code] as const,
  );
};

/** For `roomFaults`: every language, each shown by `visit`, which goes to the page and waits for it. */
export const everyLanguage = (page: Page, program: string, visit: () => Promise<unknown>) => ({
  languages: LANGUAGES.map(([code]) => code),
  show: async (code: string): Promise<void> => {
    await inLanguage(page, program, code);
    await visit();
  },
});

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

/**
 * Pastes a file, and a text if there is one beside it, `into` the first such element, and tells
 * whether the page took it: a text for a field is left to the browser.
 */
export const paste = (
  page: Page,
  into: string,
  { file, text }: { file?: { name: string; content: string; type?: string }; text?: string },
): Promise<boolean> =>
  page
    .locator(into)
    .first()
    .evaluate(
      (at, { file, text }) => {
        const clipboardData = new DataTransfer();
        if (file)
          clipboardData.items.add(new File([file.content], file.name, { type: file.type ?? "" }));
        if (text !== undefined) clipboardData.setData("text/plain", text);
        const e = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
        at.dispatchEvent(e);
        return e.defaultPrevented;
      },
      { file, text },
    );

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

/** Drags with the left button from the middle of something, or from a place on the page. */
export async function dragBy(
  page: Page,
  from: Locator | { x: number; y: number },
  [dx, dy]: readonly [dx: number, dy: number],
  steps = 5,
): Promise<void> {
  let at: { x: number; y: number };
  if ("x" in from) at = from;
  else {
    const box = await from.boundingBox();
    if (!box) throw new Error("what is to be dragged is not shown");
    at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + dx, at.y + dy, { steps });
  await page.mouse.up();
}

/**
 * Whether the settings fold away on a phone, come back, and follow the finger. The page is open,
 * with touch and as narrow as a phone held upright.
 */
export async function foldFaults(page: Page): Promise<string[]> {
  const faults: string[] = [];
  const fold = page.locator("#fold");
  const settings = page.locator("#settings");
  const high = async () => (await page.locator("#stage").boundingBox())?.height ?? 0;
  const before = await high();
  await fold.tap();
  if (await settings.isVisible()) faults.push("a tap does not fold the settings away");
  if ((await fold.getAttribute("aria-expanded")) !== "false")
    faults.push("the button does not say so");
  if ((await high()) <= before * 1.2) faults.push("the view gets no larger");
  await fold.tap();
  if (!(await settings.isVisible())) faults.push("a second tap does not bring them back");
  await dragBy(page, fold, [0, 60]);
  const dragged = (await high()) - before;
  if (Math.abs(dragged - 60) > 4)
    faults.push(`a drag by 60 px makes the view ${dragged} px higher`);
  await dragBy(page, fold, [0, 600]);
  if (await settings.isVisible()) faults.push("dragged all the way down the settings stay");
  await fold.tap();
  if (!(await settings.isVisible())) faults.push("after that a tap does not bring them back");
  return faults;
}

/** Phones held either way, a tablet and a small window. */
export const SCREENS = [
  [360, 740],
  [390, 844],
  [740, 360],
  [844, 390],
  [1024, 768],
  [1280, 800],
] as const;

/**
 * Which texts have no room: in each language, on each screen, in each part of the program. Cut
 * off texts of buttons, settings wider than their place, buttons beyond the window, a header
 * that is too high and a view that is too low are told. `show` loads the page in that language.
 */
export async function roomFaults(
  page: Page,
  o: {
    languages: readonly string[];
    show: (language: string) => Promise<void>;
    screens?: readonly (readonly [width: number, height: number])[];
    /** Goes to each part of the program; one that has none leaves it out. */
    parts?: readonly { name: string; open: () => Promise<void> }[];
    /** What else has a text that must not be cut off, as a selector. */
    texts?: string;
    /** How high the header may be, upright on a phone and otherwise, and the view at least. */
    header?: readonly [upright: number, otherwise: number];
    view?: number;
  },
): Promise<string[]> {
  const wrong: string[] = [];
  const texts = ["#settings button:not(.info)", ".word", ...(o.texts ? [o.texts] : [])].join(", ");
  const [upright, otherwise] = o.header ?? [110, 64];
  for (const language of o.languages) {
    await o.show(language);
    for (const [width, height] of o.screens ?? SCREENS) {
      await page.setViewportSize({ width, height });
      for (const part of o.parts ?? [{ name: "", open: () => Promise.resolve() }]) {
        await part.open();
        const found = await page.evaluate(
          ({ texts, head, view }) => {
            const out: string[] = [];
            const high = (which: string) =>
              document.querySelector(which)?.getBoundingClientRect().height;
            const header = high("header") ?? 0;
            if (header > head) out.push(`the header is ${header} px high`);
            const stage = high("#stage") ?? Infinity;
            if (stage < view) out.push(`the view is ${stage} px high`);
            const settings = document.querySelector("#settings");
            if (settings && settings.scrollWidth > settings.clientWidth + 1)
              out.push(`settings: ${settings.scrollWidth} of ${settings.clientWidth}`);
            for (const e of document.querySelectorAll(texts))
              if (e.checkVisibility() && e.scrollWidth > e.clientWidth + 2)
                out.push(`${e.textContent}: ${e.scrollWidth} of ${e.clientWidth}`);
            for (const e of document.querySelectorAll(
              "header button, footer :is(button, select)",
            )) {
              const { left, right } = e.getBoundingClientRect();
              if (e.checkVisibility() && (left < -0.5 || right > innerWidth + 0.5))
                out.push(`${e.id || e.textContent} is beyond the window`);
            }
            return out;
          },
          { texts, head: width < 600 ? upright : otherwise, view: o.view ?? 150 },
        );
        const where = [language, `${width}x${height}`, part.name].filter(Boolean).join(" ");
        wrong.push(...found.map((f) => `${where}: ${f}`));
      }
    }
  }
  return wrong;
}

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

/**
 * Turns the view until a size in it lies outside, and tells when that makes the page larger; also
 * when none ever came outside, as then nothing was tried.
 */
export async function sizesFaults(page: Page, view: Locator): Promise<string[]> {
  const box = await view.boundingBox();
  if (!box) return ["the view is not seen"];
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  let outside = false;
  for (let i = 0; i < 12; i++) {
    await page.mouse.move(x, y);
    if (i < 4) await page.mouse.wheel(0, -300);
    await page.mouse.down();
    await page.mouse.move(x + 90, y + (i % 2 ? 60 : -60), { steps: 3 });
    await page.mouse.up();
    const seen = await page.evaluate(async () => {
      await new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(done));
      });
      const all = document.documentElement;
      return {
        outside: [...document.querySelectorAll(".size:not([hidden])")].some((s) => {
          const { right, bottom } = s.getBoundingClientRect();
          return right > innerWidth || bottom > innerHeight;
        }),
        larger: all.scrollWidth > innerWidth || all.scrollHeight > innerHeight,
      };
    });
    outside ||= seen.outside;
    if (seen.larger) return ["a size makes the page larger"];
  }
  return outside ? [] : ["no size came outside the view"];
}

/**
 * Whether a view of solids follows the pointer, the wheel and the keys, comes back with a double
 * click, and is the same after the graphics card was away.
 */
export async function viewFaults(page: Page, view: Locator): Promise<string[]> {
  const faults: string[] = [];
  const first = await seenIn(view);
  let before = first;
  const turns = async (by: string, act: () => Promise<unknown>) => {
    await act();
    const now = await seenIn(view);
    if (alike(now, before)) faults.push(`${by} changes nothing`);
    before = now;
  };
  await turns("the pointer", () => dragBy(page, view, [-120, 70], 3));
  await turns("the wheel", () => page.mouse.wheel(0, -300));
  await turns("a key", async () => {
    await view.press("ArrowLeft");
    // The frame of what the keys go to is no answer.
    await view.blur();
  });
  await view.dblclick();
  // Without what the pointer lights up.
  await page.mouse.move(2, 2);
  await view.blur();
  if (!alike(await seenIn(view), first)) faults.push("a double click does not bring it back");
  await loseGraphics(view);
  if (!alike(await seenIn(view), first))
    faults.push("it is another one after the graphics card was away");
  return faults;
}

/**
 * Whether the colours follow the system until others are chosen, and stay as chosen in another
 * language, one that is read from the right. `open` goes to the page, which is new to this browser.
 */
export async function themeFaults(page: Page, open: () => Promise<unknown>): Promise<string[]> {
  const faults: string[] = [];
  const has = async (name: "theme" | "dir", value: string, when: string) => {
    await page
      .waitForFunction(
        ([name, value]) =>
          (name === "dir"
            ? document.documentElement.dir
            : document.documentElement.dataset.theme) === value,
        [name, value] as const,
        { timeout: 5000 },
      )
      .catch(() => faults.push(`${when} it is not ${value}`));
  };
  await page.emulateMedia({ colorScheme: "light" });
  await open();
  await has("theme", "light", "like a light system");
  await page.emulateMedia({ colorScheme: "dark" });
  await has("theme", "dark", "once the system is dark");
  await page.locator("#menu").click();
  await page.locator("#theme").click();
  await has("theme", "light", "once light is chosen");
  await page.locator("#language").selectOption("ar");
  await has("dir", "rtl", "in Arabic");
  await has("theme", "light", "in another language");
  return faults;
}

/**
 * What is saved by `act`, such as a click on a button: what the file is called, and what it holds.
 * A file that takes longer to make than what a test usually waits for needs a `timeout` of its own,
 * in ms.
 */
export async function savedBy(
  page: Page,
  act: () => Promise<unknown>,
  { timeout }: { timeout?: number } = {},
): Promise<{ name: string; bytes: Buffer }> {
  const download = page.waitForEvent("download", timeout === undefined ? {} : { timeout });
  const [file] = await Promise.all([download, act()]);
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

/** Gives these files to what `act` opens to choose some. */
export async function chosenBy(
  page: Page,
  act: () => Promise<unknown>,
  files: Parameters<FileChooser["setFiles"]>[0],
): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), act()]);
  await chooser.setFiles(files);
}

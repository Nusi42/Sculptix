// A control changes only what lies below it: whatever is used, it stays where it is, and so
// does everything above, with its values. Else the next click would hit something else.
import { expect, test } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { drawsAll } from "../kit/testing/graphics.ts";
import { asUsual } from "./visit.ts";

const PAGE = pathToFileURL("dist/site/index.html").href;

interface Way {
  name: string;
  step: string;
  /** What is set before, by the names of the rows; a button by its text. */
  first?: (readonly [row: string, value: string | boolean] | string)[];
  /**
   * What it has to wait for: a preview, as the colours are listed there, or a print, which
   * takes a moment to begin and whose facts lie above everything.
   */
  shows?: "preview" | "print";
}
const WAYS: Way[] = [
  { name: "the picture", step: "picture" },
  { name: "the relief", step: "relief", first: ["3"] },
  { name: "the relief from nothing", step: "relief", first: [["Depth from", "flat"]] },
  { name: "one filament", step: "colours", shows: "preview", first: ["One filament"] },
  {
    name: "a changing filament",
    step: "colours",
    shows: "preview",
    first: ["One filament", "More about Stone", "Rainbow"],
  },
  { name: "coloured areas", step: "colours", shows: "preview", first: ["Coloured areas"] },
  { name: "filament painting", step: "colours", shows: "preview", first: ["Filament painting"] },
  {
    name: "filament painting by hand",
    step: "colours",
    shows: "preview",
    first: ["Filament painting", ["Find the best changes", false]],
  },
  { name: "mixed colours", step: "colours", shows: "preview", first: ["Mixed colours"] },
  { name: "the object", step: "object" },
  {
    name: "a framed object",
    step: "object",
    first: [
      ["Shape", "rounded"],
      ["Frame", "round"],
      ["To hang it", "magnets"],
    ],
  },
  { name: "the print", step: "print", shows: "print" },
  {
    name: "a print in tiles",
    step: "print",
    first: [["Split into tiles", "own"]],
    shows: "print",
  },
];
/** Two views of one value may change each other. */
const PAIRS = ["Width", "Height"];

/** Lets the page find rows, use what is in them and say what has moved. */
function helpers(): void {
  const UNITS = "summary,.row,.buttons,.styles,.layer,.band,.filament-list > li,p,#grams";
  const root = () => document.querySelector<HTMLElement>("#settings")!;
  const seen = (e: Element) => e.checkVisibility() && e.getBoundingClientRect().height > 0;
  const nameOf = (e: Element) =>
    // What it takes is something new, but stays as high.
    e.id === "grams"
      ? "the facts"
      : // What a closed group says beside its title is no part of its name.
        (
          (e.matches("summary") ? e.firstChild : e.querySelector(".name > label, .name > span")) ??
          e
        )
          .textContent!.trim()
          .slice(0, 40);
  const valueOf = (e: Element) =>
    [...e.querySelectorAll<HTMLInputElement>("input, select")]
      .filter(seen)
      .map((i) => (i.matches("[type=checkbox], [type=radio]") ? i.checked : i.value))
      .join();
  /** Where something lies in the panel, however far that is scrolled. */
  const top = (e: Element) =>
    e.getBoundingClientRect().top - root().getBoundingClientRect().top + root().scrollTop;
  const above = (control: Element) =>
    [...root().querySelectorAll(UNITS)]
      .filter(
        (e) =>
          seen(e) &&
          !e.contains(control) &&
          e.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING,
      )
      .map((e) => ({ name: nameOf(e), value: valueOf(e), top: Math.round(top(e)) }));
  const send = (e: Element, type: string) => e.dispatchEvent(new Event(type, { bubbles: true }));
  const write = (i: HTMLInputElement | HTMLSelectElement, value: string) => {
    i.value = value;
    send(i, "input");
    send(i, "change");
  };
  /** Everything that can be set, each with how to do so. */
  const uses = () =>
    [
      ...root().querySelectorAll<HTMLInputElement>(
        "input:not([type=range], [type=color]), select, .styles button, [data-value]",
      ),
    ]
      .filter((i) => seen(i) && !i.disabled && !i.closest(".layer, .filament-head"))
      .flatMap((i): { control: HTMLElement; name: string; use: () => void }[] => {
        const row = i.closest(".row");
        const name = row ? nameOf(row) : i.textContent.trim() || (i.ariaLabel ?? "");
        const click = { control: i, name: `${name} ${i.value}`, use: () => i.click() };
        if (i instanceof HTMLSelectElement) {
          const others = [...i.options].filter((o) => o.value !== i.value && o.value !== "");
          return others.slice(-1).map(({ value }) => ({
            control: i,
            name: `${name}: ${value}`,
            use: () => write(i, value),
          }));
        }
        if (i.matches("button, [type=checkbox]")) return [click];
        if (i.matches("[type=radio]")) return i.checked ? [] : [click];
        const n = Number(i.value);
        if (i.value === "" || Number.isNaN(n)) return [];
        // Up, and down to the least, where something may switch off.
        return [String(n + 2), "0"].map((v) => ({
          control: i,
          name: `${name}: ${v}`,
          use: () => write(i, v),
        }));
      });
  const frame = () =>
    new Promise((done) => {
      requestAnimationFrame(done);
    });
  /** Until nothing is computed for so many ms; meanwhile it watches where the control is. */
  const settled = async (quiet: number, all: boolean, watch: () => void) => {
    let since = performance.now();
    while (performance.now() - since < quiet) {
      await frame();
      watch();
      if (all && document.body.hasAttribute("data-busy")) since = performance.now();
    }
  };
  Object.assign(window, {
    order: {
      prepare: (row: string, value: string | boolean) => {
        const e = [...root().querySelectorAll(".row")].find((r) => seen(r) && nameOf(r) === row);
        const radio = e?.querySelector<HTMLInputElement>(`[type=radio][value="${value}"]`);
        const box = e?.querySelector<HTMLInputElement>("[type=checkbox]");
        const list = e?.querySelector("select");
        if (radio) radio.click();
        else if (box) {
          if (box.checked !== value) box.click();
        } else if (list) write(list, String(value));
        else throw new Error(`no ${row}`);
      },
      settle: (quiet: number, all: boolean) => settled(quiet, all, () => undefined),
      count: () => uses().length,
      use: async (nth: number, quiet: number, all: boolean) => {
        const one = uses()[nth];
        if (!one) return [];
        const { control, name } = one;
        const [before, at] = [above(control), top(control)];
        let moved = 0;
        one.use();
        await settled(quiet, all, () => {
          if (control.isConnected && seen(control))
            moved = Math.max(moved, Math.abs(top(control) - at));
        });
        const wrong = moved > 1 ? [`${name} moves by ${Math.round(moved)} px`] : [];
        if (!control.isConnected) return wrong;
        const after = above(control);
        for (const b of before) {
          const a = after.find((x) => x.name === b.name && Math.abs(x.top - b.top) <= 1);
          if (!a) wrong.push(`${name} moves or removes ${b.name}`);
          else if (a.value !== b.value) wrong.push(`${name} changes ${b.name}`);
        }
        return wrong;
      },
    },
  });
}
interface Order {
  prepare: (row: string, value: string | boolean) => void;
  settle: (quiet: number, all: boolean) => Promise<void>;
  count: () => number;
  use: (nth: number, quiet: number, all: boolean) => Promise<string[]>;
}

// Without a graphics card the look of a print takes seconds, which most tests need not wait for.
test.beforeEach(async ({ page }) => {
  drawsAll(page);
  await asUsual(page);
});

for (const { name, step, first = [], shows } of WAYS)
  test(`nothing above a control changes: ${name}`, async ({ page }) => {
    test.setTimeout(150_000);
    const quiet = shows === "print" ? 520 : 70;
    await page.addInitScript(helpers);
    await page.goto(PAGE);
    await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
    const settle = (ms: number, all: boolean) =>
      page.evaluate(([ms, all]) => (window as unknown as { order: Order }).order.settle(ms, all), [
        ms,
        all,
      ] as const);
    await settle(550, true);
    if (shows === "print") {
      // The settings are the same in colours, but every print takes longer to make.
      await page.locator("[data-step=colours]").click();
      await page.locator(".styles button", { hasText: "One filament" }).click();
      await settle(quiet, true);
    }
    await page.locator(`[data-step=${step}]`).click();
    await settle(quiet, true);
    for (const one of first) {
      if (typeof one === "string")
        await page.locator("#settings").getByRole("button", { name: one, exact: true }).click();
      else
        await page.evaluate(
          ([row, value]) => {
            (window as unknown as { order: Order }).order.prepare(row, value);
          },
          [...one] as const,
        );
      await settle(quiet, true);
    }
    const count = await page.evaluate(() => (window as unknown as { order: Order }).order.count());
    expect(count).toBeGreaterThan(2);
    const wrong: string[] = [];
    for (let nth = 0; nth < count; nth++) {
      const found = await page.evaluate(
        ([nth, quiet, all]) => (window as unknown as { order: Order }).order.use(nth, quiet, all),
        [nth, quiet, shows !== undefined] as const,
      );
      wrong.push(...found);
      if (await page.locator("#undo").isEnabled()) await page.keyboard.press("Control+z");
      await settle(40, shows === "preview");
    }
    const paired = new RegExp(`^(${PAIRS.join("|")}): [\\d.]+ changes (${PAIRS.join("|")})$`);
    expect(wrong.filter((w) => !paired.test(w))).toEqual([]);
  });

test("the settings of a print stay in place while its facts are computed", async ({ page }) => {
  await page.goto(PAGE);
  await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
  await page.locator("[data-step=print]").click();
  const top = async () => (await page.locator(".to-printer").boundingBox())?.y;
  const before = await top();
  await expect(page.locator("#grams tr").first()).toBeVisible({ timeout: 40_000 });
  expect(await top()).toBe(before);
});

for (const [width, height] of [
  [1280, 420],
  [390, 700],
])
  test(`a control at the end of the panel stays put when rows below it go: ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto(PAGE);
    await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
    const panel = page.locator("#settings");
    /** As far as the control stays in sight; typing would scroll to it otherwise. */
    const toEnd = async (control: ReturnType<typeof page.locator>) => {
      await panel.evaluate((e) => {
        e.scrollTo(0, e.scrollHeight);
      });
      await control.scrollIntoViewIfNeeded();
    };
    const y = async (what: ReturnType<typeof page.locator>) => (await what.boundingBox())?.y ?? -1;

    await page.locator("[data-step=object]").click();
    await page.getByRole("radio", { name: "Magnets" }).check();
    const bend = page.getByRole("textbox", { name: "Bend around" });
    await bend.focus();
    await toEnd(bend);
    const before = await y(bend);
    await bend.fill("90");
    await bend.press("Enter");
    await expect(page.getByLabel("Print a stand")).toBeHidden();
    expect(Math.abs((await y(bend)) - before)).toBeLessThanOrEqual(1);

    // The colours shown change later, once the preview is computed.
    await page.locator("[data-step=colours]").click();
    await page.getByRole("button", { name: "Coloured areas" }).click();
    const legend = page.locator("#legend");
    await expect(legend.locator("span")).toHaveCount(6);
    const base = page.getByRole("radiogroup", { name: "Filament of the base" });
    const colours = page.getByRole("textbox", { name: "At most this many colours" });
    await expect(base).toBeVisible();
    await colours.focus();
    await toEnd(colours);
    const at = await y(colours);
    await colours.fill("2");
    await colours.press("Enter");
    await expect(legend.locator("span")).toHaveCount(2);
    expect(Math.abs((await y(colours)) - at)).toBeLessThanOrEqual(1);
  });

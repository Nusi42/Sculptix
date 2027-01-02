// A control changes only what lies below it, in every step and every way of printing.
import { expect, test, type Locator } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { orderFaults } from "../kit/testing/order.ts";
import { asUsual } from "../kit/testing/page.ts";

const PAGE = pathToFileURL("dist/site/index.html").href;

/** Sets something in the panel before. */
type Set = (panel: Locator) => Promise<unknown>;
const press =
  (name: string): Set =>
  (panel) =>
    panel.getByRole("button", { name, exact: true }).click();
const choose =
  (row: string, value: string): Set =>
  (panel) =>
    panel.getByRole("radiogroup", { name: row }).locator(`[value="${value}"]`).check();

const WAYS: { name: string; step: string; first?: Set[] }[] = [
  { name: "the picture", step: "picture" },
  { name: "the relief", step: "relief", first: [press("3")] },
  { name: "the relief from nothing", step: "relief", first: [choose("Depth from", "flat")] },
  { name: "one filament", step: "colours", first: [press("One filament")] },
  {
    name: "a changing filament",
    step: "colours",
    first: [press("One filament"), press("More about Stone"), press("Rainbow")],
  },
  { name: "coloured areas", step: "colours", first: [press("Coloured areas")] },
  { name: "filament painting", step: "colours", first: [press("Filament painting")] },
  {
    name: "filament painting by hand",
    step: "colours",
    first: [
      press("Filament painting"),
      (panel) => panel.getByLabel("Find the best changes").uncheck(),
    ],
  },
  { name: "mixed colours", step: "colours", first: [press("Mixed colours")] },
  { name: "the object", step: "object" },
  {
    name: "a framed object",
    step: "object",
    first: [choose("Shape", "rounded"), choose("Frame", "round"), choose("To hang it", "magnets")],
  },
  {
    name: "texts on the object",
    step: "object",
    first: [
      (panel) => panel.locator("[data-key=add-mark] .buttons button").first().click(),
      (panel) => panel.locator("textarea").fill("For you"),
      choose("Side", "front"),
    ],
  },
  {
    name: "a text on the stand",
    step: "object",
    first: [
      (panel) => panel.getByLabel("Print a stand").check(),
      (panel) => panel.locator("[data-key=add-mark] .buttons button").first().click(),
      (panel) => panel.locator("textarea").fill("For you"),
      choose("Side", "stand"),
    ],
  },
  { name: "the print", step: "print" },
  {
    name: "a print in tiles",
    step: "print",
    first: [choose("Split into tiles", "own")],
  },
];

test.beforeEach(async ({ page }) => {
  await asUsual(page, "Sculptix");
});

for (const { name, step, first = [] } of WAYS)
  test(`nothing above a control changes: ${name}`, async ({ page }) => {
    test.setTimeout(150_000);
    // Work begins a moment after what asks for it, and a print some more after that.
    const quiet = step === "print" ? 520 : 70;
    await page.goto(PAGE);
    await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
    const idle = async () => {
      await page.waitForTimeout(550);
      await expect(page.locator("body")).not.toHaveAttribute("data-busy", /.*/, {
        timeout: 60_000,
      });
    };
    await idle();
    if (step === "print") {
      // The settings are the same in colours, but every print takes longer to make.
      await page.locator("[data-step=colours]").click();
      await page.locator(".styles button", { hasText: "One filament" }).click();
      await idle();
    }
    await page.locator(`[data-step=${step}]`).click();
    await idle();
    for (const set of first) {
      await set(page.locator("#settings"));
      await idle();
    }
    const faults = await orderFaults(page, {
      panel: "#settings",
      places: ".buttons, .styles, .layer, .band, .filament-list > li, #grams",
      buttons: ".styles button",
      except: ".layer, .filament-head",
      pairs: ["Width", "Height"],
      quiet,
      // No setting of the object waits for the print of it, which takes seconds each time.
      ...(step === "object" && { busy: "never" }),
    });
    expect(faults).toEqual([]);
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

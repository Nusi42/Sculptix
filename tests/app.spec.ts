// The built page, opened from disk like the offline file.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PRINTERS } from "../kit/print/printers.ts";
import { NEW_MARK } from "../engine/marks.ts";
import { projectFile } from "../engine/project.ts";
import { unzip } from "../kit/print/zip.ts";
import { loseGraphics, plainly, seenIn } from "../kit/testing/graphics.ts";
import {
  asUsual,
  chosenBy,
  covered,
  dragBy,
  drop,
  firstVisitFaults,
  inLanguage,
  keepsNothing,
  roomFaults,
  savedBy,
  SCREENS,
  tooWide,
  untranslated,
  visitedBefore,
} from "../kit/testing/page.ts";
import { copyFaults, devFaults, serveSite } from "../kit/testing/site.ts";
import { alike } from "../kit/testing/pictures.ts";

/** The program for the disk, with the AI inside. */
const WHOLE = pathToFileURL("dist/index.html").href;
/** The same page without the AI: it loads faster. */
const LIGHT = pathToFileURL("dist/site/index.html").href;

/** Waits until nothing is worked on any more. */
async function idle(page: Page): Promise<void> {
  // Work begins a moment after what asks for it.
  await page.waitForTimeout(550);
  await expect(page.locator("body")).not.toHaveAttribute("data-busy", /.*/, { timeout: 60_000 });
}

async function open(page: Page, at = LIGHT): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(at);
  await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
  await idle(page);
  return errors;
}

/** How near one looks, in per cent: at 100 all of it fills the view. */
const nearnessOf = async (page: Page) =>
  Number(await page.locator("#view").getAttribute("data-nearness"));
const near = (page: Page, percent: number) => expect.poll(() => nearnessOf(page)).toBe(percent);

/** In a view that is not so wide the buttons over it wait behind the eye. */
const openLooks = async (page: Page) => {
  const eye = page.getByRole("button", { name: "Look from", exact: true });
  if ((await eye.getAttribute("aria-expanded")) === "false") await eye.click();
};

/** The view once it is finished. */
const drawnIn = async (page: Page): Promise<Buffer> => {
  const view = page.locator("#view");
  await expect(view).toHaveAttribute("data-drawn", "true", { timeout: 60_000 });
  return view.screenshot();
};

const go = async (page: Page, step: string) => {
  await page.locator(`[data-step=${step}]`).click();
  await idle(page);
};

const saved = async (page: Page, act: () => Promise<void>) => {
  const { name, bytes } = await savedBy(page, act);
  return { name, bytes: new Uint8Array(bytes) };
};
const exportAs = async (page: Page, format: string) => {
  await page.locator("#format").selectOption(format);
  await page.locator("#export").click();
};
const project = async (page: Page) =>
  projectFile("test").read((await saved(page, () => page.locator("#store").click())).bytes);

/** From the row in the settings to the list in the menu. */
const choosePrinter = async (page: Page, name: string) => {
  await page.locator(".to-printer").click();
  await expect(page.locator("#printing select")).toBeFocused();
  await page.locator("#printing select").selectOption(name);
  await page.keyboard.press("Escape");
  await expect(page.locator("#printing")).toBeHidden();
};

/** Gives the first filament one of the ready spools with several colours. */
const takeSpool = async (page: Page, name: string): Promise<void> => {
  await page.getByRole("button", { name: "More about Stone" }).click();
  await page.getByRole("group", { name: "Ready spools" }).getByRole("button", { name }).click();
};

/** Everything in one filament, as a picture is made where the printer does not change it. */
const inOne = async (page: Page) => {
  await page.locator("[data-step=colours]").click();
  await page.locator(".styles button", { hasText: "One filament" }).click();
  await idle(page);
};

/** Puts the pointer to a place of the view, given in shares of it. */
async function place(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = await page.locator("#view").boundingBox();
  if (!box) throw new Error("no view");
  return [box.x + box.width * x, box.y + box.height * y];
}
async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...(await place(page, ...from)));
  await page.mouse.down();
  await page.mouse.move(...(await place(page, ...to)), { steps: 12 });
  await page.mouse.up();
}

/** A drawing: a dark disc on white. */
const drawing = (page: Page) =>
  page.evaluate(() => {
    const c = Object.assign(document.createElement("canvas"), { width: 400, height: 300 });
    const to = c.getContext("2d");
    if (!to) return "";
    to.fillStyle = "#ffffff";
    to.fillRect(0, 0, 400, 300);
    to.fillStyle = "#2255cc";
    to.arc(200, 150, 90, 0, 7);
    to.fill();
    return c.toDataURL("image/png").split(",")[1];
  });
async function openDrawing(page: Page): Promise<void> {
  const buffer = Buffer.from(await drawing(page), "base64");
  await chosenBy(page, () => page.locator("#open").click(), {
    name: "disc.png",
    mimeType: "image/png",
    buffer,
  });
  await expect(page.locator("#name")).toHaveValue("disc");
  await idle(page);
}

test.beforeEach(async ({ page }) => {
  await asUsual(page, "Sculptix");
});

test("shows a sample at first and makes a 3MF of it", async ({ page }) => {
  const errors = await open(page, WHOLE);
  await go(page, "print");
  await expect(page.locator("#facts")).toContainText("150 × 112.5 ×");
  const file = await saved(page, () => exportAs(page, "3mf"));
  expect(file.name).toBe("Snail.3mf");
  expect([...(await unzip(file.bytes)).keys()]).toContain("3D/3dmodel.model");
  expect(errors).toEqual([]);
});

test("the AI finds the depth of a picture, and a thing in it", async ({ page }) => {
  const errors = await open(page, WHOLE);
  await openDrawing(page);
  const depth = (await project(page)).depth;
  expect(depth?.at.some((v) => v > 0.5)).toBe(true);
  await page.locator("[data-tool=pick]").click();
  await page.mouse.click(...(await place(page, 0.5, 0.5)));
  await idle(page);
  await page.locator("#to-layer").click();
  await idle(page);
  const { design, labels } = await project(page);
  expect(design.layers).toHaveLength(2);
  // The disc covers 21 % of the picture.
  const share = labels.reduce((a, b) => a + b, 0) / labels.length;
  expect(share).toBeGreaterThan(0.18);
  expect(share).toBeLessThan(0.24);
  expect(errors).toEqual([]);
});

test("what the AI finds late gives way to what was done meanwhile", async ({ page }) => {
  const errors = await open(page, WHOLE);
  const buffer = Buffer.from(await drawing(page), "base64");
  const file = { name: "disc.png", mimeType: "image/png", buffer };
  const choose = async (button: Locator) => {
    await chosenBy(page, () => button.click(), file);
  };
  await choose(page.locator("#open"));
  await expect(page.locator("#name")).toHaveValue("disc");
  // The estimate goes on for the picture that is turned.
  await page.getByRole("button", { name: "Turn", exact: true }).click();
  await idle(page);
  const turned = await project(page);
  expect([turned.width, turned.height]).toEqual([300, 400]);
  expect([turned.depth?.width, turned.depth?.height]).toEqual([300, 400]);
  // A depth map that is opened while the AI works stays.
  await choose(page.locator("#open"));
  await expect.poll(() => page.locator("body").getAttribute("data-busy")).not.toBeNull();
  await page.locator("[data-step=relief]").click();
  await choose(page.getByRole("button", { name: "Use a depth map…" }));
  await idle(page);
  const { depth } = await project(page);
  expect([depth?.width, depth?.height]).toEqual([400, 300]);
  expect(errors).toEqual([]);
});

test("a reset brings back what the AI said, also after the picture was turned", async ({
  page,
}) => {
  const errors = await open(page);
  const turn = async () => {
    await go(page, "picture");
    await page.getByRole("button", { name: "Turn", exact: true }).click();
    await idle(page);
  };
  await turn();
  const known = (await project(page)).depth;
  await page.locator("#undo").click();
  await go(page, "relief");
  await chosenBy(page, () => page.getByRole("button", { name: "Use a depth map…" }).click(), {
    ...{ name: "disc.png", mimeType: "image/png" },
    buffer: Buffer.from(await drawing(page), "base64"),
  });
  await idle(page);
  await turn();
  const own = await project(page);
  expect(own.design.given).toBe("file");
  expect(own.depth).not.toEqual(known);
  await page.locator("#reset").click();
  await idle(page);
  const after = await project(page);
  expect(after.design.given).toBe("no");
  expect(after.depth).toEqual(known);
  expect(errors).toEqual([]);
});

test("Invert takes the selection as the tolerance left it", async ({ page }) => {
  const errors = await open(page);
  await page.locator("[data-tool=wand]").click();
  const tolerance = (to: string) =>
    page
      .locator("#options label", { hasText: "Tolerance" })
      .locator("input")
      .evaluate((e: HTMLInputElement, value) => {
        e.value = value;
        e.dispatchEvent(new Event("input", { bubbles: true }));
      }, to);
  /** What share of the picture is selected after a click and a wider tolerance. */
  const share = async (invert: boolean) => {
    await tolerance("1");
    await page.mouse.click(...(await place(page, 0.25, 0.2)));
    await tolerance("60");
    if (invert) await page.getByRole("button", { name: "Invert", exact: true }).click();
    await page.locator("#to-layer").click();
    await idle(page);
    const { labels } = await project(page);
    await page.locator("#undo").click();
    await idle(page);
    return labels.reduce((a, b) => a + b, 0) / labels.length;
  };
  const inside = await share(false);
  expect(inside).toBeGreaterThan(0.1);
  expect(inside + (await share(true))).toBeCloseTo(1, 5);
  expect(errors).toEqual([]);
});

test("two fingers move the view and leave the selection alone", async ({ browser }) => {
  const context = await browser.newContext({
    ...{ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true },
  });
  const page = await context.newPage();
  await asUsual(page, "Sculptix");
  const errors = await open(page);
  const fingers = await context.newCDPSession(page);
  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", ...at: number[][]) => {
    const places = await Promise.all(at.map(([x, y]) => place(page, x, y)));
    await fingers.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: places.map(([x, y], id) => ({ x, y, id })),
    });
  };
  const pinch = async () => {
    await touch("touchStart", [0.45, 0.5]);
    await touch("touchStart", [0.45, 0.5], [0.6, 0.5]);
    await touch("touchMove", [0.44, 0.5], [0.61, 0.5]);
    await touch("touchEnd");
  };
  const tap = async (x: number, y: number) => {
    await page.touchscreen.tap(...(await place(page, x, y)));
    // Twice at once would close the lasso.
    await page.waitForTimeout(400);
  };
  const made = page.locator("#to-layer");
  await page.locator("[data-tool=wand]").tap();
  await pinch();
  await expect(made).toBeDisabled();
  await tap(0.5, 0.5);
  await expect(made).toBeEnabled();
  await page.locator("[data-tool=lasso]").tap();
  await page.getByRole("button", { name: "Select nothing" }).tap();
  await tap(0.4, 0.45);
  await tap(0.6, 0.45);
  await pinch();
  await tap(0.5, 0.6);
  await expect(made).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(made).toBeEnabled();
  expect(errors).toEqual([]);
  await context.close();
});

test("brushes change the relief, and undo takes it back", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  const errors = await open(page);
  await go(page, "relief");
  await expect(page.locator("#undo")).toBeDisabled();
  await page.keyboard.press("b");
  await drag(page, [0.35, 0.5], [0.5, 0.5]);
  await idle(page);
  expect((await project(page)).edit.some((v) => v > 0.02)).toBe(true);
  await page.locator("#undo").click();
  await idle(page);
  expect((await project(page)).edit.every((v) => v === 0)).toBe(true);
  await page.locator("#redo").click();
  await page.locator("[data-tool=ramp]").click();
  await drag(page, [0.3, 0.6], [0.7, 0.6]);
  await idle(page);
  expect((await project(page)).edit.some((v) => v > 0.3)).toBe(true);
  expect(errors).toEqual([]);
});

test("a selection by colour becomes a layer with settings of its own", async ({ page }) => {
  const errors = await open(page);
  await page.locator("[data-tool=wand]").click();
  await page.mouse.click(...(await place(page, 0.25, 0.2)));
  await page.getByRole("button", { name: "New layer", exact: true }).click();
  await idle(page);
  await go(page, "relief");
  await expect(page.locator(".layer")).toHaveCount(2);
  await expect(page.locator(".layer .name").nth(1)).toHaveAttribute("aria-pressed", "true");
  const raise = page.locator(".row", { hasText: "Raise" }).locator("input:not([type=range])");
  await raise.fill("30");
  await raise.press("Enter");
  await idle(page);
  expect((await project(page)).design.layers[1].lift).toBeCloseTo(0.3);
  await page.locator(".group button", { hasText: /^3$/ }).click();
  await expect(page.locator(".layer")).toHaveCount(3);
  expect(errors).toEqual([]);
});

const ways = [
  ["Coloured areas", 2],
  ["Filament painting", 2],
  ["Mixed colours", 2],
  ["Mixing nozzle", 2],
  ["Lithophane", 1],
] as const;
for (const [way, least] of ways)
  test(`prints as: ${way}`, async ({ page }) => {
    const errors = await open(page);
    await go(page, "colours");
    await page.locator(".styles button", { hasText: way }).click();
    await idle(page);
    await go(page, "print");
    expect(await page.locator("#grams tr").count()).toBeGreaterThanOrEqual(least);
    const file = await saved(page, () => exportAs(page, "3mf"));
    expect(file.bytes.length).toBeGreaterThan(10_000);
    const guide = await saved(page, () => exportAs(page, "instructions"));
    const text = new TextDecoder().decode(guide.bytes);
    expect(text).toContain("<!doctype html>");
    expect(text).toContain("Settings of the slicer");
    if (way === "Mixing nozzle") expect(text).toContain("M163 S0 P");
    if (way === "Filament painting") expect(text).toContain("Changes of the filament");
    expect(errors).toEqual([]);
  });

test("the format is kept, and a file held over the page is told where to go", async ({ page }) => {
  const errors = await open(page);
  const format = page.locator("#status select");
  await format.selectOption("obj");
  await page.reload();
  await expect(format).toHaveValue("obj");
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["x"], "x.png"));
    document.body.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }),
    );
  });
  await expect(page.locator("body")).toHaveClass(/\bover\b/);
  await expect(page.locator("body")).toHaveAttribute(
    "data-drop",
    "Drop a picture, a 3D model, a route or a design",
  );
  // Over the whole page, as in the kit's style.
  const shown = () => getComputedStyle(document.body, "::after").content;
  expect(await page.evaluate(shown)).toBe('"Drop a picture, a 3D model, a route or a design"');
  expect(errors).toEqual([]);
});

test("a filament without a name goes by its number, and what is open stays so", async ({
  page,
}) => {
  const errors = await open(page);
  await go(page, "colours");
  await page.getByLabel("Start with a set").selectOption("Red, yellow, blue, white");
  await page.getByRole("button", { name: "Add a filament" }).click();
  const list = page.locator(".filament-list > li");
  await expect(list).toHaveCount(5);
  const base = page.getByRole("radiogroup", { name: "Filament of the base" }).getByRole("radio");
  await expect(base.last()).toHaveAccessibleName("Filament 5");
  await page.getByRole("button", { name: "More about Filament 5" }).click();
  const finish = page.getByRole("combobox", { name: "Finish" }).last();
  await finish.selectOption("Slightly glossy");
  expect((await project(page)).design.filaments[4].finish).toBe("glossy");
  await finish.selectOption("Silk");
  await page.getByRole("button", { name: "Delete Red" }).click();
  await expect(list).toHaveCount(4);
  await expect(page.getByRole("button", { name: "More about Filament 4" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.getByRole("button", { name: "It changes its colour…" }).click();
  await page.getByLabel("Colour 2 of Filament 4 as hex, RGB or CMYK").fill("rgb(0, 255, 0)");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Length of a colour" })).toBeVisible();
  const { filaments } = (await project(page)).design;
  expect(filaments.map((f) => f.name)).toEqual(["White", "Yellow", "Blue", ""]);
  expect(filaments.map((f) => f.finish)).toEqual(["matt", "matt", "matt", "silk"]);
  // It began with a common colour that none of the others was like.
  expect(filaments[3].cycle).toEqual(["#1a1a1a", "#00ff00"]);
  expect(errors).toEqual([]);
});

test("a changing spool colours the print by its height", async ({ page }) => {
  const errors = await open(page);
  await inOne(page);
  await takeSpool(page, "Rainbow");
  await idle(page);
  await expect(page.locator("#strip")).toBeVisible();
  await page.locator(".wish").nth(2).click();
  await idle(page);
  expect((await project(page)).design.cutOff).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("large prints are split, one file for each plate", async ({ page }) => {
  const errors = await open(page);
  await go(page, "print");
  await choosePrinter(page, "Bambu Lab A1 mini");
  await page.locator("[data-step=object]").click();
  const width = page.getByRole("textbox", { name: "Width", exact: true });
  await width.fill("220");
  await width.press("Enter");
  await go(page, "print");
  await expect(page.locator("#facts")).toContainText("on 2 print beds");
  const file = await saved(page, () => exportAs(page, "3mf"));
  expect(file.name).toBe("Snail.zip");
  expect([...(await unzip(file.bytes)).keys()]).toContain("Snail-plate-2.3mf");
  expect(errors).toEqual([]);
});

test("a file that holds no design is told apart from a picture", async ({ page }) => {
  await open(page);
  const buffer = Buffer.from('{"program":"Other"}');
  await chosenBy(page, () => page.locator("#open").click(), {
    name: "box.json",
    mimeType: "application/json",
    buffer,
  });
  await expect(page.locator("#toast")).toHaveText(
    "Only pictures, 3D models (STL, OBJ), routes (GPX, KML, KMZ) and designs can be opened here.",
  );
  await expect(page.locator("#name")).toHaveValue("Snail");
});

test("a closed group says how much in it is changed", async ({ page }) => {
  const errors = await open(page);
  // What a first visit begins with is no change of the user's, nor of the reset.
  const all = (open: boolean) =>
    page.locator("details").evaluateAll((list, o) => {
      for (const e of list) (e as HTMLDetailsElement).open = o;
    }, open);
  await all(false);
  await expect(page.locator(".count").filter({ hasText: /./ })).toHaveCount(0);
  await page.locator("#reset").click();
  await expect(page.locator("#undo")).toBeDisabled();
  await all(true);
  await go(page, "object");
  const size = page.locator("details", { has: page.locator("summary", { hasText: "Size" }) });
  const count = size.locator(".count");
  await size.locator("summary").click();
  await expect(count).toHaveText("");
  await size.locator("summary").click();
  const base = page.getByRole("textbox", { name: "Thickness of the base" });
  await base.fill("3.5");
  await base.press("Enter");
  await size.locator("summary").click();
  await expect(count).toHaveText("1 changed");
  await page.locator("#reset").click();
  await expect(count).toHaveText("");
  expect(errors).toEqual([]);
});

test("in several filaments it is told how often one nozzle changes them", async ({ page }) => {
  const errors = await open(page);
  await inOne(page);
  await go(page, "print");
  const changes = page.locator("#facts span").nth(2);
  await expect(changes).toHaveCount(0);
  await go(page, "colours");
  await page.getByRole("button", { name: "Coloured areas" }).click();
  await go(page, "print");
  await idle(page);
  await expect(changes).toHaveText(/^Filament changes with one nozzle: about \d+/);
  // The way out is there, as one step.
  const before = (await project(page)).design;
  await changes.getByRole("button", { name: "One filament" }).click();
  await idle(page);
  await expect(changes).toHaveCount(0);
  await expect(page.locator("#toast")).toContainText("Undo brings your design back");
  expect((await project(page)).design.style).toBe("one");
  await page.locator("#undo").click();
  await idle(page);
  expect((await project(page)).design).toEqual(before);
  expect(errors).toEqual([]);
});

test("weight and time are told, and the cost once there is a price", async ({ page }) => {
  const errors = await open(page);
  await go(page, "print");
  const taken = page.locator("#facts span").nth(1);
  await expect(taken).toHaveText(/^About \d+ g PETG, \d+ h \d+ min to print$/);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("#price").fill("25,5");
  await page.locator("#price").press("Enter");
  await expect(taken).toHaveText(/ to print, filament for \d+\.\d\d$/);
  await page.reload();
  await go(page, "print");
  await expect(taken).toContainText("filament for", { timeout: 40_000 });
  await expect(page.locator("#price")).toHaveValue("25.5");
  expect(errors).toEqual([]);
});

test("a small print is split when asked, and its tiles click together", async ({ page }) => {
  const errors = await open(page);
  await go(page, "print");
  await page.getByRole("radio", { name: "As many as I say" }).check();
  await page.getByRole("radio", { name: "Tabs that click in" }).check();
  await expect(page.locator("#facts span").first()).toHaveText(/ · Parts: 4$/);
  await page.getByText("Every part on a print bed of its own").click();
  await expect(page.locator("#facts")).toContainText("Parts: 4 · on 4 print beds");
  const file = await saved(page, () => exportAs(page, "3mf"));
  expect((await unzip(file.bytes)).size).toBe(4);
  expect(errors).toEqual([]);
});

test("a printer for one filament gets a bed for each, whatever is opened", async ({ page }) => {
  const errors = await open(page);
  await go(page, "relief");
  await page.locator("#settings").getByRole("button", { name: "2", exact: true }).click();
  await page.getByRole("switch", { name: "Print as a piece of its own" }).check();
  await inOne(page);
  await go(page, "relief");
  const spools = page.getByRole("radiogroup", { name: "Filament", exact: true });
  // Without a piece of its own there is only one filament, and the row says so.
  const own = page.getByRole("switch", { name: "Print as a piece of its own" });
  await own.uncheck();
  await expect(spools.getByRole("radio").first()).toBeDisabled();
  await expect(page.locator("#settings")).toContainText("Here all is in one filament");
  await own.check();
  // Bent, no layer is a piece of its own, and the switch says so.
  const bend = async (degrees: string) => {
    await go(page, "object");
    await page.getByRole("textbox", { name: "Bend around" }).fill(degrees);
    await page.getByRole("textbox", { name: "Bend around" }).press("Enter");
    await go(page, "relief");
  };
  await bend("90");
  await expect(own).toBeDisabled();
  await expect(page.locator("#settings")).toContainText("have no pieces of their own");
  await bend("0");
  await expect(own).toBeEnabled();
  await spools.getByRole("radio", { name: "Terracotta" }).check();
  await go(page, "print");
  await expect(page.locator("#facts span").first()).toHaveText(/ · Parts: 2$/);
  await page.getByRole("button", { name: "Menu" }).click();
  const beds = page.getByRole("switch", { name: "A print bed for each filament" });
  await expect(beds).not.toBeChecked();
  await beds.check();
  await page.keyboard.press("Escape");
  await expect(page.locator("#facts")).toContainText("Parts: 2 · on 2 print beds");
  const guide = await saved(page, () => exportAs(page, "instructions"));
  expect(new TextDecoder().decode(guide.bytes)).toMatch(/<th>Filament<\/th>.*Terracotta/s);
  // It belongs to the printer: a reset and the next visit keep it.
  await page.locator("#reset").click();
  await expect.poll(async () => (await project(page)).design.oneFilament).toBe(true);
  await page.reload();
  await expect(page.locator("#name")).toHaveValue("Snail", { timeout: 20_000 });
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(beds).toBeChecked();
  expect(errors).toEqual([]);
});

test("a lithophane 2 m wide is split into plates by itself", async ({ page }) => {
  const errors = await open(page);
  await go(page, "colours");
  await page.getByRole("button", { name: "Lithophane" }).click();
  await go(page, "object");
  const width = page.getByRole("textbox", { name: "Width" });
  await width.fill("2000");
  await width.press("Enter");
  await go(page, "print");
  await expect(page.locator("#facts")).toContainText("Parts: 63 · on 63 print beds", {
    timeout: 60_000,
  });
  // What every one has to say, and no fault.
  await expect(page.locator("#notes li")).toHaveText([/^Only for an LED light/]);
  await expect(page.getByRole("radiogroup", { name: "Split into tiles" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the printer is chosen in the menu and holds for everything", async ({ page }) => {
  const errors = await open(page);
  await go(page, "print");
  const row = page.locator(".to-printer");
  const list = page.locator("#printing select");
  await expect(row).toHaveText("250 × 250 mm");
  const before = await saved(page, () => page.locator("#store").click());
  await expect(list.locator("optgroup")).toHaveCount(Object.keys(PRINTERS).length);
  await choosePrinter(page, "Prusa XL");
  await expect(row).toHaveText("Prusa XL");
  await expect(page.locator("#undo")).toBeDisabled();

  // Another bed is another printer.
  await row.click();
  const width = page.getByRole("textbox", { name: "Print bed width" });
  await expect(width).toHaveValue("360");
  await width.fill("340");
  await width.press("Enter");
  await expect(list).toHaveValue("");
  await expect(row).toHaveText("340 × 360 mm");
  await page.keyboard.press("Escape");

  // A file made for another bed, undo, a reset and the next visit change nothing.
  await chosenBy(page, () => page.locator("#open").click(), {
    name: before.name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(before.bytes),
  });
  await expect(page.locator("#undo")).toBeEnabled();
  await idle(page);
  await expect(row).toHaveText("340 × 360 mm");
  expect((await project(page)).design.bedWidth).toBe(340);
  await page.locator("#undo").click();
  await expect(row).toHaveText("340 × 360 mm");
  await page.locator("#reset").click();
  await expect(row).toHaveText("340 × 360 mm");
  await page.reload();
  await idle(page);
  await go(page, "print");
  await expect(row).toHaveText("340 × 360 mm");
  expect(errors).toEqual([]);
});

test("the test card, the depth map and the STL are saved", async ({ page }) => {
  const errors = await open(page);
  await go(page, "colours");
  const card = await saved(page, () =>
    page.getByRole("button", { name: "Test card", exact: true }).click(),
  );
  expect(card.name).toBe("Test card.3mf");
  await expect(page.locator("#toast")).toContainText("Open the file with Import");
  // What is exported afterwards is the relief again.
  const relief = await saved(page, () => exportAs(page, "3mf"));
  expect(relief.name).toBe("Snail.3mf");
  await expect(page.locator("#facts")).toContainText("150 × 112.5");
  await go(page, "print");
  const png = await saved(page, () => exportAs(page, "depth"));
  await inOne(page);
  expect(png.bytes[24]).toBe(16);
  const stl = await saved(page, () => exportAs(page, "stl"));
  expect(stl.name).toBe("Snail.stl");
  expect(errors).toEqual([]);
});

test("a picture that is dropped while the page begins is opened", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(LIGHT);
  await page.evaluate(
    async (data) => {
      const file = new File([await (await fetch(data)).blob()], "disc.png", { type: "image/png" });
      const all = new DataTransfer();
      all.items.add(file);
      for (const kind of ["dragover", "drop"])
        document.body.dispatchEvent(
          new DragEvent(kind, { dataTransfer: all, bubbles: true, cancelable: true }),
        );
    },
    `data:image/png;base64,${await drawing(page)}`,
  );
  await expect(page.locator("#name")).toHaveValue("disc", { timeout: 30_000 });
  await idle(page);
  await expect(page.locator("#name")).toHaveValue("disc");
  expect(errors).toEqual([]);
});

test("the work is there again after a reload, and a saved file opens", async ({ page }) => {
  const errors = await open(page);
  await openDrawingAsBrightness(page);
  const file = await saved(page, () => page.locator("#store").click());
  expect(file.name).toBe("disc.sculptix");
  // Kept a moment after the last change.
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.locator("#name")).toHaveValue("disc");
  await page.getByRole("button", { name: "Try the snail" }).click();
  await expect(page.locator("#name")).toHaveValue("Snail", { timeout: 20_000 });
  await idle(page);
  await chosenBy(page, () => page.locator("#open").click(), {
    name: file.name,
    mimeType: "application/zip",
    buffer: Buffer.from(file.bytes),
  });
  await expect(page.locator("#name")).toHaveValue("disc");
  await idle(page);
  expect((await project(page)).design.source).toBe("brightness");
  expect(errors).toEqual([]);
});
async function openDrawingAsBrightness(page: Page): Promise<void> {
  await go(page, "relief");
  await page.getByRole("radio", { name: "Brightness", exact: true }).check();
  await openDrawing(page);
}

test("the picture is cropped, turned and mirrored with all that is on it", async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.press("c");
  await page.getByLabel("Proportions").selectOption("1 : 1");
  // One after the other does not make the frame smaller.
  await page.getByLabel("Proportions").selectOption("16 : 9");
  await page.getByLabel("Proportions").selectOption("1 : 1");
  await page.keyboard.press("Escape");
  expect((await project(page)).width).toBe(720);
  await page.keyboard.press("c");
  await page.getByLabel("Proportions").selectOption("1 : 1");
  await page.keyboard.press("Enter");
  await idle(page);
  let p = await project(page);
  expect([p.width, p.height]).toEqual([540, 540]);
  expect(p.depth?.width).toBe(p.width);
  await page.keyboard.press("c");
  await page.getByLabel("Proportions").selectOption("16 : 9");
  await page.locator("#apply-crop").click();
  await idle(page);
  await page.getByRole("button", { name: "Turn", exact: true }).click();
  await idle(page);
  await page.getByRole("button", { name: "Mirror" }).click();
  await idle(page);
  p = await project(page);
  expect(p.height / p.width).toBeCloseTo(16 / 9, 1);
  expect(p.labels.length).toBe(p.width * p.height);
  expect(errors).toEqual([]);
});

test("every handle of the crop frame can be taken", async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.press("c");
  const text = page.locator("#options .unit");
  for (const [x, y] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]) {
    const before = (await text.textContent()) ?? "";
    const handle = page.locator(`.handles [data-sides="${x},${y}"]`);
    await dragBy(page, handle, [-x * 40, -y * 40], 3);
    await expect(text, `${x} ${y}`).not.toHaveText(before);
  }
  const [width, height] = ((await text.textContent()) ?? "").split(" × ").map(Number);
  await page.keyboard.press("Enter");
  await idle(page);
  const p = await project(page);
  expect([p.width, p.height]).toEqual([width, height]);
  expect(errors).toEqual([]);
});

test("a click on the relief chooses the layer that lies there", async ({ page }) => {
  const errors = await open(page);
  const hint = page.locator("#hint");
  await go(page, "relief");
  // With a single layer there is nothing to choose.
  await expect(hint).not.toContainText("choose its layer");
  await page.locator('[data-tool="box"]').click();
  await drag(page, [0.3, 0.35], [0.5, 0.65]);
  await page.locator("#to-layer").click();
  await idle(page);
  const names = page.locator(".layer .name");
  await expect(names).toHaveCount(2);
  const chosen = async (index: number) => {
    await expect(names.nth(index)).toHaveAttribute("aria-pressed", "true");
    await expect(names.nth(1 - index)).toHaveAttribute("aria-pressed", "false");
  };
  const { design } = await project(page);
  await page.locator('[data-tool="move"]').click();
  await expect(hint).toContainText("choose its layer");
  await chosen(1);
  await page.mouse.click(...(await place(page, 0.65, 0.5)));
  await chosen(0);
  await page.mouse.click(...(await place(page, 0.4, 0.5)));
  await chosen(1);
  // Turning the relief or moving it is no click, nor is one beside it.
  await drag(page, [0.65, 0.5], [0.7, 0.5]);
  await page.mouse.click(...(await place(page, 0.01, 0.98)));
  await chosen(1);
  // Other tools and steps keep their own clicks.
  await page.locator('[data-tool="box"]').click();
  await page.mouse.click(...(await place(page, 0.65, 0.5)));
  await chosen(1);
  await go(page, "colours");
  await expect(hint).not.toContainText("choose its layer");
  await page.mouse.click(...(await place(page, 0.65, 0.5)));
  await go(page, "relief");
  await chosen(1);
  // Nothing of the work was changed by it.
  expect((await project(page)).design).toEqual(design);
  expect(errors).toEqual([]);
});

test("a crop is kept when one goes on, and undo brings the picture back", async ({ page }) => {
  const errors = await open(page);
  const size = async () => {
    const { width, height } = await project(page);
    return [width, height];
  };
  const whole = await size();
  const draw = async () => {
    await page.keyboard.press("c");
    await dragBy(page, page.locator('.handles [data-sides="1,1"]'), [-90, -60], 3);
  };
  // A frame around everything leaves nothing out, and the cross drops what was drawn.
  await page.keyboard.press("c");
  await go(page, "relief");
  await go(page, "picture");
  await draw();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await idle(page);
  expect(await size()).toEqual(whole);
  await expect(page.locator("#undo")).toBeDisabled();
  await draw();
  await go(page, "relief");
  await expect(page.locator("#toast")).toHaveText("Cropped. Undo brings it back.");
  await expect(page.locator("[data-step=relief]")).toHaveAttribute("aria-current", "step");
  const less = await size();
  expect(less[0]).toBeLessThan(whole[0]);
  expect(less[1]).toBeLessThan(whole[1]);
  await page.locator("#undo").click();
  await idle(page);
  expect(await size()).toEqual(whole);
  // Turning the picture crops it to the frame that is drawn, as one step.
  await go(page, "picture");
  await draw();
  await page.getByRole("button", { name: "Turn", exact: true }).click();
  await idle(page);
  const turned = await size();
  expect(turned[0]).toBeLessThan(whole[1]);
  expect(turned[1]).toBeLessThan(whole[0]);
  await page.locator("#undo").click();
  await idle(page);
  expect(await size()).toEqual(whole);
  expect(errors).toEqual([]);
});

for (const [held, viewport] of [
  ["upright", { width: 390, height: 844 }],
  ["sideways", { width: 844, height: 390 }],
] as const)
  test(`a phone held ${held} names the tools and shows what comes next`, async ({ browser }) => {
    const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await visitedBefore(page, "Sculptix");
    const errors = await open(page);
    const said = page.locator("#explained");
    const inSight = async (id: string) => {
      const box = await page.locator(id).boundingBox();
      if (!box) throw new Error(`no ${id}`);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      // Nothing lies over it.
      const top = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.id,
        [box.x + 4, box.y + box.height / 2],
      );
      expect(`#${top}`).toBe(id);
    };
    await page.locator('[data-tool="crop"]').tap();
    await expect(said).toHaveText("Crop Drag the frame or its handles.");
    await inSight("#apply-crop");
    await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeInViewport({
      ratio: 0.9,
    });
    await page.keyboard.press("Escape");
    await go(page, "relief");
    await page.locator('[data-tool="box"]').tap();
    await expect(said).toHaveText("Rectangle Drag from corner to corner.");
    await inSight("#to-layer");
    // It makes way for the finger, and names the views as well.
    await page.touchscreen.tap(...(await place(page, 0.5, 0.5)));
    await expect(said).toBeHidden();
    await page.locator('#view-of label:has([data-value="plates"])').tap();
    await expect(said).toHaveText("Print bed");
    await expect(said).toBeHidden();
    expect(errors).toEqual([]);
    await context.close();
  });

test("a finger takes every corner of the crop frame, also a little beside it", async ({
  browser,
}) => {
  const context = await browser.newContext({
    ...{ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true },
  });
  const page = await context.newPage();
  await visitedBefore(page, "Sculptix");
  const errors = await open(page);
  await page.locator('[data-tool="crop"]').click();
  const text = page.locator("#options .unit");
  const size = async () => ((await text.textContent()) ?? "").split(" × ").map(Number);
  const view = await page.locator("#crop").boundingBox();
  if (!view) throw new Error("no view");
  for (const [x, y] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const before = await size();
    const box = await page.locator(`.handles [data-sides="${x},${y}"]`).boundingBox();
    if (!box) throw new Error("no handle");
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(view.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(view.x + view.width + 1);
    // From 16 px inside of its middle, where the frame itself would be moved otherwise.
    const [px, py] = [box.x + box.width / 2 - x * 16, box.y + box.height / 2 - y * 16];
    await page.mouse.move(px, py);
    await page.mouse.down();
    await page.mouse.move(px - x * 2, py - y * 2);
    const near = await size();
    // The frame does not jump to the finger.
    expect(before[0] - near[0]).toBeLessThan(12);
    await page.mouse.move(px - x * 30, py - y * 20, { steps: 3 });
    await page.mouse.up();
    const after = await size();
    expect(after[0]).toBeLessThan(before[0]);
    expect(after[1]).toBeLessThan(before[1]);
  }
  await page.screenshot({ path: test.info().outputPath("crop.png") });
  // Escape takes back what is being pulled, and leaves the frame.
  const last = await text.textContent();
  const box = await page.locator('.handles [data-sides="1,1"]').boundingBox();
  if (!box) throw new Error("no handle");
  await page.mouse.move(box.x + 22, box.y + 22);
  await page.mouse.down();
  await page.mouse.move(box.x - 20, box.y - 20);
  await expect(text).not.toHaveText(last ?? "");
  await page.keyboard.press("Escape");
  await expect(text).toHaveText(last ?? "");
  await page.mouse.up();
  await expect(page.locator('.handles [data-sides="1,1"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator('.handles [data-sides="1,1"]')).toBeHidden();
  expect(errors).toEqual([]);
  await context.close();
});

test("areas are selected by dragging, added, cut and moved as in other programs", async ({
  page,
}) => {
  const errors = await open(page);
  const layer = async () => {
    await page.keyboard.press("Control+j");
    await idle(page);
  };
  const held = async (key: string, from: [number, number], to: [number, number]) => {
    await page.keyboard.down(key);
    await drag(page, from, to);
    await page.keyboard.up(key);
  };
  await page.keyboard.press("m");
  await drag(page, [0.15, 0.15], [0.29, 0.35]);
  await layer();
  await drag(page, [0.35, 0.15], [0.49, 0.35]);
  await held("Shift", [0.49, 0.15], [0.63, 0.35]);
  await layer();
  await drag(page, [0.15, 0.45], [0.29, 0.65]);
  await held("Alt", [0.22, 0.4], [0.33, 0.7]);
  await layer();
  await page.keyboard.press("Shift+M");
  await drag(page, [0.35, 0.45], [0.49, 0.65]);
  await layer();
  await page.keyboard.press("l");
  await page.mouse.click(...(await place(page, 0.55, 0.45)));
  await page.mouse.click(...(await place(page, 0.69, 0.45)));
  await page.mouse.click(...(await place(page, 0.69, 0.65)));
  await page.keyboard.press("Enter");
  await layer();
  const { labels } = await project(page);
  const [box, two, half, oval, corner] = [1, 2, 3, 4, 5].map(
    (n) => labels.filter((l) => l === n).length,
  );
  expect(box / labels.length).toBeGreaterThan(0.03);
  expect(two / box).toBeCloseTo(2, 1);
  expect(half / box).toBeCloseTo(0.5, 1);
  expect(oval / box).toBeCloseTo(Math.PI / 4, 1);
  expect(corner / box).toBeCloseTo(0.5, 1);
  expect(errors).toEqual([]);
});

test("everything, nothing and the rest are selected by key, and Escape lets go", async ({
  page,
}) => {
  const errors = await open(page);
  const layer = page.locator("#to-layer");
  await page.keyboard.press("m");
  await expect(layer).toBeDisabled();
  await page.keyboard.press("Control+a");
  await expect(layer).toBeEnabled();
  await page.keyboard.press("i");
  await expect(layer).toBeDisabled();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+d");
  await expect(layer).toBeDisabled();
  // Escape while something is drawn drops it.
  await page.mouse.move(...(await place(page, 0.3, 0.3)));
  await page.mouse.down();
  await page.mouse.move(...(await place(page, 0.5, 0.5)), { steps: 3 });
  await expect(page.locator("#sketch")).not.toHaveAttribute("hidden", /.*/);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(layer).toBeDisabled();
  // A slider that was used last does not keep the keys to itself.
  await go(page, "relief");
  await page.keyboard.press("b");
  await page.locator("#options input").first().click();
  await page.keyboard.press("w");
  await expect(page.locator("[data-tool=wand]")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("?");
  await expect(page.locator("#keys")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("4");
  await expect(page.locator("[data-step=object]")).toHaveAttribute("aria-current", "step");
  expect(errors).toEqual([]);
});

test("plus zooms once, whether the view or the page has the keyboard", async ({ page }) => {
  await open(page);
  const nearness = async () => {
    await page.keyboard.press("0");
    await near(page, 100);
    await page.keyboard.press("+");
    await expect.poll(() => nearnessOf(page)).not.toBe(100);
    return nearnessOf(page);
  };
  await page.locator("#view").focus();
  expect(await nearness()).toBeLessThan(130);
  await page.locator("[data-step=relief]").focus();
  expect(await nearness()).toBeLessThan(130);
});

test("the view comes back when the graphics card was taken away", async ({ page }) => {
  const errors = await open(page);
  await page.locator("[data-step=relief]").click();
  const look = async () => {
    await expect(page.locator("body")).not.toHaveAttribute("data-busy");
    return page.locator("#view").screenshot();
  };
  const before = await look();
  await loseGraphics(page.locator("#view"));
  await expect(async () => {
    expect(alike(await look(), before)).toBe(true);
  }).toPass({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test("the wheel zooms to the pointer, and 0 shows all again", async ({ page }) => {
  const errors = await open(page);
  await page.mouse.move(...(await place(page, 0.3, 0.3)));
  await page.mouse.wheel(0, -400);
  await expect.poll(() => nearnessOf(page)).not.toBe(100);
  await page.keyboard.press("0");
  await near(page, 100);
  // The buttons do the same from the middle.
  const press = async (name: string) => {
    await openLooks(page);
    await page.locator(".looks").getByRole("button", { name }).click();
  };
  await press("Zoom in");
  await near(page, 125);
  await press("Zoom out");
  await near(page, 100);
  await press("Zoom in");
  await press("Show all");
  await near(page, 100);
  expect(errors).toEqual([]);
});

test("each part keeps its own view and its place in the settings", async ({ page }) => {
  const errors = await open(page);
  // So low that the settings have to be scrolled.
  await page.setViewportSize({ width: 1280, height: 520 });
  const settings = page.locator("#settings");
  const scrolled = () => settings.evaluate((e) => Math.round(e.scrollTop));
  await go(page, "object");
  await page.locator("#view").focus();
  await page.keyboard.press("+");
  await page.keyboard.press("+");
  await expect.poll(() => nearnessOf(page)).not.toBe(100);
  const closer = await nearnessOf(page);
  expect(closer).toBeGreaterThan(125);
  await settings.evaluate((e) => (e.scrollTop = 120));
  expect(await scrolled()).toBe(120);

  await go(page, "print");
  await near(page, 100);
  expect(await scrolled()).toBe(0);
  await page.locator("#view").focus();
  await page.keyboard.press("-");
  await expect.poll(() => nearnessOf(page)).not.toBe(100);
  const far = await nearnessOf(page);

  await go(page, "object");
  await near(page, closer);
  expect(await scrolled()).toBe(120);
  await go(page, "print");
  await near(page, far);

  // Another picture is seen as a whole, wherever one looks.
  await page.locator("[data-step=picture]").click();
  await page.getByRole("button", { name: "Try the snail" }).click();
  await idle(page);
  await go(page, "object");
  await near(page, 100);
  await go(page, "print");
  await near(page, 100);
  expect(errors).toEqual([]);
});

test("the mouse turns and moves the view, with a brush in hand, too", async ({ page }) => {
  const errors = await open(page);
  await go(page, "relief");
  const view = page.locator("#view");
  const look = async () => (await view.screenshot()).toString("base64");
  // The view may still be drawing what came with the step.
  let start = "";
  await expect
    .poll(async () => {
      const before = start;
      start = await look();
      return start === before;
    })
    .toBe(true);
  // The right button moves: the view is the same again when it is dragged back.
  const right = async (to: [number, number], from: [number, number]) => {
    await page.mouse.move(...(await place(page, ...from)));
    await page.mouse.down({ button: "right" });
    await page.mouse.move(...(await place(page, ...to)), { steps: 4 });
    await page.mouse.up({ button: "right" });
  };
  await right([0.6, 0.6], [0.4, 0.4]);
  const moved = await look();
  expect(moved).not.toBe(start);
  await page.keyboard.press("0");
  await page.mouse.move(...(await place(page, 0.4, 0.4)));
  await expect.poll(async () => (await look()) === start).toBe(true);
  await page.keyboard.press("b");
  await page.keyboard.down("Control");
  await drag(page, [0.4, 0.4], [0.6, 0.5]);
  await page.keyboard.up("Control");
  await expect(page.locator("#undo")).toBeDisabled();
  await page.keyboard.press("v");
  // What only was moved is all back with 0; what was turned is not.
  await page.keyboard.press("0");
  expect(await look()).not.toBe(start);
  await page.mouse.dblclick(...(await place(page, 0.4, 0.4)));
  await expect.poll(look).toBe(start);
  expect(errors).toEqual([]);
});

test("the reset is in the header on the narrowest phone, and its message can be read", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 640 },
    hasTouch: true,
    isMobile: true,
    colorScheme: "light",
  });
  const page = await context.newPage();
  await asUsual(page, "Sculptix");
  await open(page);
  const tops = await page
    .locator("#more > :visible")
    .evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => r.y + r.height / 2));
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(4);
  // Nothing was changed yet, so there is nothing to say.
  await page.locator("#reset").click();
  await expect(page.locator("#toast")).toHaveText("All settings are the standard ones already.");
  await go(page, "object");
  await page.getByRole("radio", { name: "Heart" }).check();
  await page.locator("#reset").click();
  await expect(page.locator("#toast")).toHaveText("Done. Undo brings your design back.");
  const [message, corner] = await Promise.all(
    ["#toast", "#corner"].map((of) => page.locator(of).boundingBox()),
  );
  expect((message?.y ?? 0) + (message?.height ?? 0)).toBeLessThanOrEqual(corner?.y ?? 0);
  const [text, back] = await page.locator("#toast").evaluate((e) => {
    const { color, backgroundColor } = getComputedStyle(e);
    return [color, backgroundColor].map((c) => (c.match(/\d+/g) ?? []).slice(0, 3).map(Number));
  });
  expect(Math.min(...text.map((v, i) => Math.abs(v - back[i])))).toBeGreaterThan(150);
  await context.close();
});

test("a lithophane is shown with its light, which only an LED may be", async ({ page }) => {
  const errors = await open(page);
  const bulb = page.getByRole("button", { name: "Light on", exact: true });
  const object = page.getByRole("radio", { name: "Object", exact: true });
  await object.check();
  await idle(page);
  await expect(bulb).toBeHidden();
  await expect(page.locator("#notes")).not.toContainText("LED");
  await go(page, "colours");
  await page.getByRole("button", { name: "Lithophane" }).click();
  await object.check();
  await idle(page);
  await expect(page.locator("#notes")).toContainText("Only for an LED light");
  const stage = page.locator("#stage");
  await expect(stage).not.toHaveAttribute("data-lit");
  const dark = await drawnIn(page);
  await bulb.click();
  await expect(stage).toHaveAttribute("data-lit");
  await expect(page.locator("#corner")).toBeHidden();
  expect((await drawnIn(page)).equals(dark)).toBe(false);
  // Bent around it has the lamp inside.
  await go(page, "object");
  await page.getByRole("textbox", { name: "Bend around" }).fill("180");
  await page.getByRole("textbox", { name: "Bend around" }).press("Enter");
  await idle(page);
  await drawnIn(page);
  // On the print bed there is none, and the button says so.
  await page.getByRole("radio", { name: "Print bed", exact: true }).check();
  await idle(page);
  await expect(bulb).toBeDisabled();
  await expect(stage).not.toHaveAttribute("data-lit");
  expect(errors).toEqual([]);
});

test("a lithophane gives back the thickness that was set before", async ({ page }) => {
  const errors = await open(page);
  await go(page, "object");
  const base = page.getByRole("textbox", { name: "Thickness of the base" });
  await base.fill("3.5");
  await base.press("Enter");
  await go(page, "colours");
  await page.getByRole("button", { name: "Lithophane" }).click();
  await expect(page.locator("#toast")).toHaveText(
    "Thickness of the base: 0.8 mm · Depth of the relief: 2.4 mm",
  );
  expect((await project(page)).design.base).toBe(0.8);
  await page.getByRole("button", { name: "Coloured areas" }).click();
  await expect(page.locator("#toast")).toHaveText(
    "Thickness of the base: 3.5 mm · Depth of the relief: 7 mm",
  );
  const { base: again, depth } = (await project(page)).design;
  expect([again, depth]).toEqual([3.5, 7]);
  expect(errors).toEqual([]);
});

test("a set of filaments says that it replaced the changes made by hand", async ({ page }) => {
  const errors = await open(page);
  await go(page, "colours");
  const sets = page.getByLabel("Start with a set");
  await sets.selectOption("Earth and stone");
  await expect(page.locator("#toast")).toHaveText("Done. Undo brings your design back.");
  await page.getByRole("button", { name: "Filament painting" }).click();
  await idle(page);
  await page.getByLabel("Find the best changes").uncheck();
  await sets.selectOption("Black, grey, white");
  await expect(page.locator("#toast")).toContainText("Your own filament changes were replaced.");
  expect(errors).toEqual([]);
});

test("what is to be known about a print lies below the view, whatever step it is", async ({
  page,
}) => {
  const errors = await open(page);
  await inOne(page);
  await go(page, "object");
  await page.getByRole("radio", { name: "Keyhole for a screw" }).check();
  const notes = page.locator("#notes");
  await expect(notes).toContainText("to hold the keyhole");
  await go(page, "print");
  await expect(notes).toBeInViewport();
  await page.getByRole("radio", { name: "Never" }).check();
  await choosePrinter(page, "Bambu Lab A1 mini");
  await go(page, "object");
  const width = page.getByRole("textbox", { name: "Width", exact: true });
  await width.fill("400");
  await width.press("Enter");
  await expect(notes.locator("li").first()).toContainText("larger than your print bed");
  await notes.getByRole("button", { name: "Printer" }).click();
  await expect(page.locator("#printer")).toBeFocused();
  expect(errors).toEqual([]);
});

test("a name that is cleared shows what files are called, and the tab bears the name", async ({
  page,
}) => {
  const errors = await open(page);
  const name = page.locator("#name");
  await name.fill("Garden");
  await expect(page).toHaveTitle("Garden – Sculptix");
  await name.fill("");
  await expect(page).toHaveTitle("Sculptix");
  await expect(name).toHaveAttribute("placeholder", "Relief");
  await go(page, "print");
  expect((await saved(page, () => exportAs(page, "3mf"))).name).toBe("Relief.3mf");
  expect(errors).toEqual([]);
});

test("a setting in use shows the print before and after", async ({ page }) => {
  const errors = await open(page);
  const inset = page.locator("#inset");
  await expect(inset).toBeHidden();
  // The picture is on screen, so the print is in the corner.
  const contrast = page.getByRole("textbox", { name: "Contrast" });
  await contrast.focus();
  await expect(inset.locator("canvas")).toHaveCount(1);
  await contrast.fill("60");
  await contrast.press("Enter");
  await expect(inset.locator("canvas")).toHaveCount(2);
  await expect(inset.locator("figcaption span")).toHaveText(["0 %", "60 %"]);
  await go(page, "relief");
  const even = page.getByRole("textbox", { name: "Even out" });
  await even.fill("10");
  await even.press("Enter");
  await expect(inset.locator("path.old")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(inset).toBeHidden();
  await go(page, "print");
  await page.getByRole("textbox", { name: "Layer height" }).focus();
  await expect(inset).toHaveText("0.12 mm");
  expect(errors).toEqual([]);
});

test("magnets are seen from behind while they are set", async ({ page }) => {
  const errors = await open(page);
  await go(page, "object");
  await page.getByRole("radio", { name: "Holes for magnets" }).check();
  await page.waitForTimeout(600);
  await idle(page);
  const look = async (name: string) => {
    await page.getByRole("textbox", { name, exact: true }).focus();
    await page.waitForTimeout(200);
    return page.locator("#view").screenshot();
  };
  const [front, behind] = [await look("Width"), await look("Magnet, across")];
  expect(alike(front, behind, 20)).toBe(false);
  expect(alike(await look("Width"), front)).toBe(true);
  // Another step is looked at from the front again, too.
  const stance = () => page.locator("#rulers path").getAttribute("d");
  const before = await stance();
  await look("Magnet, across");
  expect(await stance()).not.toBe(before);
  await go(page, "relief");
  await go(page, "object");
  await idle(page);
  expect(await stance()).toBe(before);
  expect(errors).toEqual([]);
});

test("what does nothing says why, and a number that is cut off says what is used", async ({
  page,
}) => {
  const errors = await open(page);
  await go(page, "relief");
  const raise = page.locator("[data-key=lift]");
  await expect(raise.getByRole("textbox")).toBeDisabled();
  await raise.locator(".info").click();
  await expect(raise).toContainText("There is only one layer.");
  await page.getByRole("button", { name: "2", exact: true }).click();
  await expect(raise.getByRole("textbox")).toBeEnabled();
  await go(page, "colours");
  await page.getByRole("button", { name: "Coloured areas" }).click();
  const colours = page.locator("[data-key=colours]");
  await expect(colours.locator(".used")).toHaveText("");
  await colours.getByRole("textbox").fill("20");
  await colours.getByRole("textbox").press("Enter");
  await expect(colours.locator(".used")).toHaveText("6");
  await page.getByRole("button", { name: "Lithophane" }).click();
  await go(page, "relief");
  await expect(page.getByRole("textbox", { name: "Lean back" })).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "Depth of the relief" })).toBeEnabled();
  await go(page, "print");
  expect(errors).toEqual([]);
});

test("rulers tell how large the print is", async ({ page }) => {
  const errors = await open(page);
  const rulers = page.locator("#rulers");
  // The picture itself has no size yet.
  await expect(rulers).toBeHidden();
  await go(page, "relief");
  await expect(rulers.locator(".size")).toHaveText(["150 mm", "112.5 mm"]);
  await go(page, "object");
  const width = page.getByRole("textbox", { name: "Width" });
  await width.fill("600");
  await width.press("Enter");
  await go(page, "relief");
  await expect(rulers.locator(".size")).toHaveText(["600 mm", "450 mm"]);
  await go(page, "print");
  await expect(rulers).toBeHidden();
  expect(errors).toEqual([]);
});

test("the object is put together, also one that stands while it prints", async ({ page }) => {
  const errors = await open(page);
  await openDrawing(page);
  await go(page, "print");
  await page.getByRole("radio", { name: "As many as I say" }).check();
  await page.getByRole("switch", { name: "Print it upright" }).check();
  await idle(page);
  const shows = async (view: string) => {
    await page.locator(`#view-of label:has([data-value=${view}])`).click();
    await idle(page);
  };
  const rulers = page.locator("#rulers .size");
  // Only what is whole has a width and a height; on the bed the tiles stand apart.
  await shows("plates");
  await expect(rulers.first()).toBeHidden();
  await shows("object");
  await expect(rulers).toHaveText(["150 mm", "112.5 mm"]);
  // Bent, it is narrower than flat, and the facts say the same as the rulers.
  await go(page, "object");
  await page.getByRole("textbox", { name: "Bend around" }).fill("180");
  await page.getByRole("textbox", { name: "Bend around" }).press("Enter");
  await idle(page);
  const [wide, deep] = (await rulers.allTextContents()).map(parseFloat);
  expect(wide).toBeLessThan(120);
  expect(deep).toBeGreaterThan(40);
  await expect(page.locator("#facts")).toContainText(`${wide} × 112.5 × ${deep} mm`);
  expect(errors).toEqual([]);
});

test("a wide and low print that is bent is seen as a whole", async ({ page }) => {
  await plainly(page, "Sculptix.plain");
  const errors = await open(page);
  const wide = await page.evaluate(() => {
    const c = Object.assign(document.createElement("canvas"), { width: 600, height: 120 });
    const to = c.getContext("2d");
    if (!to) throw new Error("no canvas");
    to.fillRect(0, 0, 300, 120);
    return c.toDataURL("image/png").split(",")[1];
  });
  const buffer = Buffer.from(wide, "base64");
  await chosenBy(page, () => page.locator("#open").click(), {
    name: "wide.png",
    mimeType: "image/png",
    buffer,
  });
  await expect(page.locator("#name")).toHaveValue("wide");
  await idle(page);
  await go(page, "object");
  await page.locator("#view-of label:has([data-value=object])").click();
  const bend = page.getByRole("textbox", { name: "Bend around" });
  for (const degrees of ["180", "270", "350"]) {
    await bend.fill(degrees);
    await bend.press("Enter");
    await idle(page);
    await seenIn(page.locator("#view"));
    // Only what is drawn: no buttons, rulers or messages.
    const style = "body * { visibility: hidden } #view { visibility: visible !important }";
    const shot = (await page.locator("#view").screenshot({ style })).toString("base64");
    // Under the buttons, and at both sides, there is only the ground.
    const reaches = await page.evaluate(async (shot) => {
      const picture = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${shot}`)).blob(),
      );
      const { width, height } = picture;
      const c = Object.assign(document.createElement("canvas"), { width, height });
      const to = c.getContext("2d");
      if (!to) throw new Error("no canvas");
      to.drawImage(picture, 0, 0);
      const { data } = to.getImageData(0, 0, width, height);
      const other = (x: number, y: number) =>
        [0, 1, 2].some((a) => Math.abs(data[(y * width + x) * 4 + a] - data[a]) > 24);
      let [top, left, right] = [height, width, 0];
      // Below are the zoom and the light.
      for (let y = 0; y < height * 0.6; y++)
        for (let x = 0; x < width; x++)
          if (other(x, y)) {
            top = Math.min(top, y);
            left = Math.min(left, x);
            right = Math.max(right, x);
          }
      return { top, left, right: width - 1 - right };
    }, shot);
    expect(reaches.top, degrees).toBeGreaterThan(40);
    expect(reaches.top, degrees).toBeLessThan(260);
    expect(Math.min(reaches.left, reaches.right), degrees).toBeGreaterThan(8);
  }
  expect(errors).toEqual([]);
});

test("texts and pictures are put on the back and the front, and pulled around", async ({
  page,
}) => {
  await plainly(page, "Sculptix.plain");
  const errors = await open(page);
  await go(page, "object");
  const add = page.locator("[data-key=add-mark]");
  await add.getByRole("button", { name: "Text", exact: true }).click();
  // One writes at once, and sees the back.
  await page.keyboard.type("For you\n2027");
  await idle(page);
  const marks = async () => (await project(page)).design.marks;
  const [first] = await marks();
  expect(first).toMatchObject({
    side: "back",
    kind: "text",
    text: "For you\n2027",
    x: 0.5,
    y: 0.5,
  });
  const frame = page.locator("#mark-frames .chosen");
  const before = await frame.boundingBox();
  if (!before) throw new Error("no frame");
  const [x, y] = [before.x + before.width / 2, before.y + before.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y - 40, { steps: 4 });
  await page.mouse.up();
  await idle(page);
  // As one looks at it: right is right, and up is up.
  const [pulled] = await marks();
  expect(pulled.x).toBeGreaterThan(0.55);
  expect(pulled.y).toBeGreaterThan(0.55);
  const after = await frame.boundingBox();
  expect(Math.abs((after?.x ?? 0) - before.x - 50)).toBeLessThan(4);
  expect(Math.abs((after?.y ?? 0) - before.y + 40)).toBeLessThan(4);
  // One pull is one step.
  await page.keyboard.press("Control+z");
  await idle(page);
  expect((await marks())[0]).toEqual(first);
  expect(errors).toEqual([]);
});

test("the stand has a filament and texts of its own, which are pulled along its slope", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await plainly(page, "Sculptix.plain");
  const errors = await open(page);
  await go(page, "object");
  const settings = page.locator("#settings");
  const side = settings.getByRole("radiogroup", { name: "Side", exact: true });
  await page.locator("[data-key=add-mark]").getByRole("button", { name: "Text" }).click();
  await page.keyboard.type("Snail");
  // Without a stand there is nothing to write on.
  await expect(side.getByRole("radio", { name: "Stand", exact: true })).toBeDisabled();
  await expect(settings.getByRole("radiogroup", { name: "Filament of the stand" })).toBeHidden();
  await settings.getByLabel("Print a stand").check();
  await settings
    .getByRole("radiogroup", { name: "Filament of the stand" })
    .getByRole("radio", { name: "Terracotta" })
    .check({ force: true });
  await side.getByRole("radio", { name: "Stand", exact: true }).check({ force: true });
  await idle(page);
  const design = async () => (await project(page)).design;
  const kept = await design();
  expect(kept.standFilament).toBe(2);
  expect(kept.marks[0]).toMatchObject({ side: "stand", x: 0.5, y: 0.5 });
  const frame = page.locator("#mark-frames .chosen");
  const before = await frame.boundingBox();
  if (!before) throw new Error("no frame");
  // The width is told above the object, not across the letters.
  const told = await page.locator("#rulers .size").first().boundingBox();
  expect((told?.y ?? Infinity) + (told?.height ?? 0)).toBeLessThan(before.y);
  const [x, y] = [before.x + before.width / 2, before.y + before.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y, { steps: 4 });
  await page.mouse.up();
  await idle(page);
  const [pulled] = (await design()).marks;
  expect(pulled.x).toBeGreaterThan(0.55);
  const after = await frame.boundingBox();
  expect(Math.abs((after?.x ?? 0) - before.x - 40)).toBeLessThan(4);
  expect(Math.abs((after?.y ?? 0) - before.y)).toBeLessThan(4);
  // Off again, it is kept, and its settings say why they wait.
  await settings.getByLabel("Print a stand").uncheck();
  await idle(page);
  await expect(frame).toBeHidden();
  const waits = settings.locator(".blocked", { hasText: "Switch on “Print a stand” first." });
  await expect(waits.first()).toBeVisible();
  expect((await design()).marks[0].side).toBe("stand");
  expect(errors).toEqual([]);
});

test("a smaller set of filaments leaves no text in one that is gone", async ({ page }) => {
  const errors = await open(page);
  await go(page, "object");
  await page.locator("[data-key=add-mark]").getByRole("button", { name: "Text" }).click();
  await page.keyboard.type("Snail");
  const own = page.locator("#settings").getByRole("radiogroup", { name: "Filament", exact: true });
  await own.getByRole("radio").last().check({ force: true });
  await idle(page);
  expect((await project(page)).design.marks[0].filament).toBe(5);
  await go(page, "colours");
  await page.getByLabel("Start with a set").selectOption("Red, yellow, blue, white");
  await idle(page);
  const { filaments, marks } = (await project(page)).design;
  expect([filaments.length, marks[0].filament]).toEqual([4, -1]);
  expect(errors).toEqual([]);
});

test("a picture on the front stands out in a filament that is seen", async ({ page }) => {
  test.setTimeout(120_000);
  await plainly(page, "Sculptix.plain");
  const errors = await open(page);
  await go(page, "object");
  const add = page.locator("[data-key=add-mark]");
  const marks = async () => (await project(page)).design.marks;
  await add.getByRole("button", { name: "Text", exact: true }).click();
  const buffer = Buffer.from(await drawing(page), "base64");
  await chosenBy(page, () => add.getByRole("button", { name: "Picture", exact: true }).click(), {
    name: "disc.png",
    mimeType: "image/png",
    buffer,
  });
  await expect(page.locator(".marks button")).toHaveCount(2);
  await page
    .getByRole("radiogroup", { name: "Side" })
    .getByRole("radio", { name: "Front" })
    .check();
  await idle(page);
  const second = (await marks())[1];
  expect(second).toMatchObject({ side: "front", kind: "picture", look: "raised" });
  // Level, it is higher than along the relief; on the back that cannot be chosen, and says why.
  const level = page.getByRole("radio", { name: "Raised, flat on top" });
  await level.check({ force: true });
  await idle(page);
  expect((await marks())[1].look).toBe("level");
  expect(second.filament).toBeGreaterThan(0);
  expect(second.picture).toMatch(/^data:image\//);
  const raised = page.getByRole("radio", { name: "Raised", exact: true });
  await expect(raised).toBeEnabled();
  await page.locator(".marks button").first().click();
  await expect(raised).toBeDisabled();
  await expect(level).toBeDisabled();
  await page.locator("#settings").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.locator(".marks button")).toHaveCount(1);
  // A ball has no side for them, and says so; they come back with the flat form.
  await page.getByRole("radiogroup", { name: "Form" }).getByRole("radio", { name: "Ball" }).check();
  await expect(add.getByRole("button", { name: "Text", exact: true })).toBeDisabled();
  await idle(page);
  await page.getByRole("radiogroup", { name: "Form" }).getByRole("radio", { name: "Flat" }).check();
  await expect(add.getByRole("button", { name: "Text", exact: true })).toBeEnabled();
  expect(errors).toEqual([]);
});

test("a damaged picture is told, and texts stay with the picture they were made for", async ({
  page,
}) => {
  await plainly(page, "Sculptix.plain");
  const errors = await open(page);
  await go(page, "object");
  const add = page.locator("[data-key=add-mark] .buttons button").first();
  await add.click();
  await page.keyboard.type("Ж");
  await idle(page);
  await expect(page.locator("#notes")).toContainText("letters that this font lacks: Ж");
  // The keyboard goes on where something is left.
  await page.locator("#settings").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(add).toBeFocused();
  await add.click();
  await page.keyboard.type("For you");
  const file = await project(page);
  const damaged = { ...NEW_MARK, kind: "picture" as const, picture: "data:image/png;base64,AAAA" };
  file.design.marks.push(damaged);
  const buffer = Buffer.from(await projectFile("test").write(file));
  await chosenBy(page, () => page.locator("#open").click(), {
    name: "damaged.sculptix",
    mimeType: "application/zip",
    buffer,
  });
  await expect(page.locator("#notes")).toContainText("nothing to print in one of your pictures");
  await idle(page);
  expect((await project(page)).design.marks).toHaveLength(2);
  const other = Buffer.from(await drawing(page), "base64");
  await chosenBy(page, () => page.locator("#open").click(), {
    name: "disc.png",
    mimeType: "image/png",
    buffer: other,
  });
  await expect(page.locator("#name")).toHaveValue("disc");
  await idle(page);
  expect((await project(page)).design.marks).toEqual([]);
  expect(errors).toEqual([]);
});

test("the finest detail is shown, and what the picture gives at most", async ({ page }) => {
  const errors = await open(page);
  await go(page, "print");
  const row = page.locator("[data-key=fineness]");
  const field = row.getByRole("textbox");
  await field.focus();
  const inset = page.locator("#inset");
  await expect(inset.locator("canvas")).toHaveCount(2);
  await expect(inset).toHaveText("0.4 mm");
  await expect(row.locator(".used")).toHaveText("");
  await field.fill("0.1");
  await field.press("Enter");
  await expect(row.locator(".used")).toHaveText("0.2 mm");
  await expect(inset).toHaveText("0.2 mm");
  expect(errors).toEqual([]);
});

test("a reset keeps the picture and the printer, and undo takes it back", async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+j");
  await go(page, "relief");
  await page.keyboard.press("b");
  await drag(page, [0.35, 0.5], [0.5, 0.5]);
  await go(page, "colours");
  await takeSpool(page, "Rainbow");
  await go(page, "object");
  await page.getByRole("radio", { name: "Heart" }).check();
  await go(page, "print");
  await choosePrinter(page, "Prusa XL");
  await idle(page);
  const before = await project(page);
  await page.getByRole("button", { name: "Reset to standard settings" }).click();
  await idle(page);
  const after = await project(page);
  expect(after.design.shape).toBe("rectangle");
  expect(after.design.layers).toHaveLength(1);
  expect(after.labels.some((l) => l > 0)).toBe(false);
  expect(after.edit.some((v) => v !== 0)).toBe(false);
  expect(after.design.filaments.map((f) => f.name)).toEqual([
    ...["Stone", "Black", "Terracotta", "Leaf green", "Sky blue", "White"],
  ]);
  expect([after.design.style, after.design.material]).toEqual(["areas", "petg"]);
  expect([after.design.printer, after.design.bedWidth]).toEqual(["Prusa XL", 360]);
  expect(after.width).toBe(before.width);
  await page.locator("#undo").click();
  await idle(page);
  const back = await project(page);
  expect(back.design).toEqual(before.design);
  expect(back.edit).toEqual(before.edit);
  expect(errors).toEqual([]);
});

test("a number takes a comma, marks what it cannot read and goes with the arrow keys", async ({
  page,
}) => {
  const errors = await open(page);
  await go(page, "object");
  const base = page.getByRole("textbox", { name: "Thickness of the base" });
  await base.fill("3,5");
  await base.press("Enter");
  await expect(base).toHaveValue("3.5");
  await base.press("ArrowUp");
  await expect(base).toHaveValue("3.6");
  // Quick changes of one number are one step.
  await base.press("Control+z");
  await expect(base).toHaveValue("2");
  await base.fill("abc");
  await base.press("Enter");
  await expect(base).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toHaveText("Not understood: 2 mm still counts.");
  expect((await project(page)).design.base).toBe(2);
  expect(errors).toEqual([]);
});

test("what is done while a picture is turned or cropped stays", async ({ page }) => {
  const errors = await open(page);
  const before = await project(page);
  const turn = page.getByRole("button", { name: "Turn", exact: true });
  await turn.evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await idle(page);
  const p = await project(page);
  expect([p.width, p.height]).toEqual([before.width, before.height]);
  expect(Buffer.from(p.picture).equals(Buffer.from(before.picture))).toBe(false);
  await turn.evaluate((b: HTMLButtonElement) => {
    b.click();
    const name = document.querySelector<HTMLInputElement>("#name");
    if (!name) throw new Error("no name");
    name.value = "Meanwhile";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    name.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await idle(page);
  await expect(page.locator("#name")).toHaveValue("Meanwhile");
  const last = await project(page);
  expect([last.name, last.width]).toEqual(["Meanwhile", before.height]);
  expect(errors).toEqual([]);
});

/** Packing a picture takes long enough to do something meanwhile. */
const slowly = (page: Page) =>
  page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const usual = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, ...how) {
      usual.call(this, (blob) => setTimeout(() => done(blob), 1500), ...how);
    };
  });

test("a stroke on what is no longer there is dropped, and undo stays undone", async ({ page }) => {
  const errors = await open(page);
  await go(page, "relief");
  await page.locator("[data-tool=raise]").click();
  const stroke = async (x: number, meanwhile: () => Promise<void>) => {
    await page.mouse.move(...(await place(page, x, 0.5)));
    await page.mouse.down();
    await page.waitForTimeout(300);
    await meanwhile();
    await page.mouse.up();
    await idle(page);
    return (await project(page)).edit.some((v) => v !== 0);
  };
  expect(await stroke(0.4, () => Promise.resolve())).toBe(true);
  expect(await stroke(0.6, () => page.keyboard.press("Control+z"))).toBe(false);
  await expect(page.locator("#redo")).toBeEnabled();
  // The picture is turned while the brush is at work.
  const { width, height } = await project(page);
  await slowly(page);
  await page.evaluate(() => {
    const one = (of: string) => document.querySelector<HTMLElement>(of);
    one('[aria-label="Turn"]')?.click();
    one("[data-tool=raise]")?.click();
  });
  expect(await stroke(0.5, () => page.waitForTimeout(2000))).toBe(false);
  const turned = await project(page);
  expect([turned.width, turned.height]).toEqual([height, width]);
  expect(errors).toEqual([]);
});

test("a crop begun while the picture turns has the frame of the turned one", async ({ page }) => {
  const errors = await open(page);
  const { width, height } = await project(page);
  await slowly(page);
  await page.getByRole("button", { name: "Turn", exact: true }).click();
  await page.locator("[data-tool=crop]").click();
  await expect(page.locator("#crop-size")).toHaveText(`${height} × ${width}`);
  await go(page, "relief");
  const after = await project(page);
  expect([after.width, after.height]).toEqual([height, width]);
  expect(errors).toEqual([]);
});

test("an export has what was set when it was asked for", async ({ page }) => {
  const errors = await open(page);
  await inOne(page);
  await go(page, "object");
  const width = page.getByRole("textbox", { name: "Width", exact: true });
  await width.fill("80");
  await width.press("Enter");
  const guide = await saved(page, async () => {
    await exportAs(page, "instructions");
    await width.fill("60");
    await width.press("Enter");
  });
  expect(new TextDecoder().decode(guide.bytes)).toContain("80 × 60 × ");
  const file = await saved(page, async () => {
    await exportAs(page, "stl");
    await width.fill("70");
    await width.press("Enter");
  });
  expect(file.name).toBe("Snail.stl");
  await expect(page.locator("#facts")).toContainText("70 × 52.5 × ");
  expect(errors).toEqual([]);
});

test("a setting changed while something is selected shows afterwards", async ({ page }) => {
  await open(page);
  await go(page, "relief");
  await page.locator("[data-tool=box]").click();
  const inside = page.getByRole("switch", { name: "Turn inside out" });
  const seen = () => seenIn(page.locator("#view"));
  const before = await seen();
  await page.mouse.move(...(await place(page, 0.3, 0.3)));
  await page.mouse.down();
  await page.mouse.move(...(await place(page, 0.35, 0.35)));
  await inside.evaluate((e: HTMLInputElement) => {
    e.click();
  });
  await idle(page);
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await idle(page);
  expect(alike(before, await seen())).toBe(false);
});

test("Escape leaves the crop and nothing else, and a dialog keeps the keys", async ({ page }) => {
  const errors = await open(page);
  await go(page, "relief");
  await page.keyboard.press("Control+a");
  await expect(page.locator("#to-layer")).toBeEnabled();
  await page.keyboard.press("c");
  await expect(page.locator("#apply-crop")).toBeVisible();
  await page.locator("#menu").click();
  await page.getByRole("button", { name: "About" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("#apply-crop")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#apply-crop")).toBeHidden();
  await expect(page.locator("#to-layer")).toBeEnabled();
  expect(errors).toEqual([]);
});

test("filament changes by hand say their limits, and which lie above the print", async ({
  page,
}) => {
  const errors = await open(page);
  await go(page, "colours");
  await page.getByRole("button", { name: "Filament painting" }).click();
  await idle(page);
  await page.getByRole("radio", { name: "I do", exact: true }).check();
  await page.getByLabel("Find the best changes").uncheck();
  const all = page.locator(".band");
  const second = all.nth(1).getByRole("textbox", { name: "From layer" });
  await second.fill("1");
  await second.press("Enter");
  await expect(all.nth(1)).toContainText("At least 2.");
  await expect(second).toHaveValue("2");
  await expect(second).toBeFocused();
  // It cannot jump over the next one.
  const next = Number(await all.nth(2).getByRole("textbox", { name: "From layer" }).inputValue());
  await second.fill(String(next + 5));
  await second.press("Enter");
  await expect(second).toHaveValue(String(next - 1));
  await expect(all.nth(1)).toContainText(`At most ${next - 1}.`);
  const last = all.last().getByRole("textbox", { name: "From layer" });
  await last.fill("1500");
  await last.press("Enter");
  await expect(all.last()).toContainText(/The object has about \d+ layers\./);
  const made = (await all.count()) - 2;
  // That one is not counted below the view, which also offers to do without them.
  await go(page, "object");
  const facts = page.locator("#facts");
  await expect(facts).toContainText(`Filament changes by hand: about ${made}`);
  await facts.getByRole("button", { name: "One filament" }).click();
  await expect(page.locator("#toast")).toContainText("Your own filament changes were replaced.");
  expect(errors).toEqual([]);
});

test("a 3MF of several filaments says how a slicer opens it", async ({ page }) => {
  const errors = await open(page);
  const hint = page.locator("#toast", { hasText: "Open the file with Import" });
  const format = page.locator("#format");
  const write = () => saved(page, () => page.locator("#export").click());
  await go(page, "object");
  const place = () => page.locator("#export").boundingBox();
  const before = await place();
  await format.selectOption("stl");
  await write();
  await expect(hint).toBeHidden();
  await format.selectOption("3mf");
  await write();
  await expect(hint).toBeVisible();
  expect(await place()).toEqual(before);
  await page.locator("#facts").getByRole("button", { name: "One filament" }).click();
  await expect(hint).toBeHidden();
  await idle(page);
  await write();
  await expect(hint).toBeHidden();
  expect(errors).toEqual([]);
});

test("a first visit is led to the printer, once", async ({ browser }) => {
  const context = await browser.newContext({
    ...{ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true },
  });
  const page = await context.newPage();
  await plainly(page, "Sculptix.plain");
  const faults = await firstVisitFaults(page, async () => {
    await open(page);
  });
  expect(faults).toEqual([]);
  await context.close();
});

test("new work begins in filaments the printer can change", async ({ page }) => {
  const errors = await open(page);
  const first = (await project(page)).design;
  expect([first.style, first.change, first.material]).toEqual(["areas", "printer", "petg"]);
  expect(first.filaments).toHaveLength(6);
  await page.locator("#menu").click();
  await page.getByRole("switch", { name: "Changes filaments by itself" }).uncheck();
  // That says the same as a bed for each, and nothing about the size of the bed.
  await expect(page.getByRole("switch", { name: "A print bed for each filament" })).toBeChecked();
  await page.keyboard.press("Escape");
  await idle(page);
  const now = (await project(page)).design;
  expect([now.style, now.oneFilament, now.printer]).toEqual(["areas", true, ""]);
  // What is usual is another now, and a print by hand counts as no change.
  await go(page, "colours");
  await page.locator("#reset").click();
  await idle(page);
  expect((await project(page)).design.style).toBe("one");
  await page.locator(".styles button", { hasText: "Filament painting" }).click();
  await idle(page);
  await page.locator("details").evaluateAll((list) => {
    for (const e of list) (e as HTMLDetailsElement).open = false;
  });
  await expect(page.locator(".count").filter({ hasText: /./ })).toHaveCount(0);
  await page.locator("details").evaluateAll((list) => {
    for (const e of list) (e as HTMLDetailsElement).open = true;
  });
  for (const style of ["bands", "one"]) {
    expect((await project(page)).design.style).toBe(style);
    await page.locator("#undo").click();
    await idle(page);
  }
  // What is there stays; what comes begins in one filament, also after another visit.
  // It is kept a moment after the last change.
  await page.waitForTimeout(2500);
  await page.reload();
  await idle(page);
  await openDrawing(page);
  const next = (await project(page)).design;
  expect([next.style, next.change]).toEqual(["one", "hand"]);
  // A way that somebody chose stays.
  await go(page, "colours");
  await page.locator(".styles button", { hasText: "Mixed colours" }).click();
  await idle(page);
  await openDrawing(page);
  expect((await project(page)).design.style).toBe("layers");
  // A reset asks the printer, too.
  await page.locator("#reset").click();
  await idle(page);
  expect((await project(page)).design.style).toBe("one");
  expect(errors).toEqual([]);
});

test("one filament is for this object, and what was chosen for the next one", async ({ page }) => {
  // Six pictures are made ready one after the other.
  test.setTimeout(120_000);
  const errors = await open(page);
  // Also where the browser keeps nothing.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("full");
    };
  });
  const way = async () => (await project(page)).design.style;
  const another = async () => {
    await go(page, "picture");
    await page.getByRole("button", { name: "Try the snail" }).click();
    await expect.poll(async () => (await project(page)).design.style).not.toBe("one");
    await idle(page);
  };
  const toOne = async () => {
    await go(page, "object");
    await page.locator("#facts").getByRole("button", { name: "One filament" }).click();
    await idle(page);
    expect(await way()).toBe("one");
    await another();
  };
  await toOne();
  expect(await way()).toBe("areas");
  await go(page, "colours");
  await page.locator(".styles button", { hasText: "Mixed colours" }).click();
  await idle(page);
  await toOne();
  expect(await way()).toBe("layers");
  // A choice that was taken back is none.
  for (let n = 0; n < 3; n++) await page.locator("#undo").click();
  await idle(page);
  expect(await way()).toBe("areas");
  await another();
  expect(await way()).toBe("areas");
  expect(errors).toEqual([]);
});

/** Puts a saved file in place of what the browser keeps, and comes back. */
async function comeBack(page: Page, name: string): Promise<void> {
  const bytes = [...readFileSync(`tests/saved/${name}.sculptix`)];
  // What is there is kept a moment after the last change.
  await page.waitForTimeout(2500);
  await page.evaluate(async (bytes) => {
    const db = await new Promise<IDBDatabase>((done) => {
      const ask = indexedDB.open("Sculptix", 1);
      ask.onsuccess = () => {
        done(ask.result);
      };
    });
    await new Promise<void>((done) => {
      const t = db.transaction("work", "readwrite");
      t.oncomplete = () => {
        done();
      };
      t.objectStore("work").put(Uint8Array.from(bytes), "last");
    });
    db.close();
  }, bytes);
  await page.reload();
  await idle(page);
}

test("the way chosen in version 1.4 stays, and a file that is opened chooses nothing", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = await open(page);
  const way = async () => {
    const { style, change } = (await project(page)).design;
    return `${style}, ${change}`;
  };
  // A map is of this way for itself only.
  await comeBack(page, "1.3.0_4");
  await openDrawing(page);
  expect(await way()).toBe("areas, printer");
  await comeBack(page, "1.3.0_10");
  expect(await way()).toBe("bands, printer");
  await openDrawing(page);
  expect(await way()).toBe("bands, printer");
  await page.locator("#reset").click();
  await idle(page);
  await chosenBy(page, () => page.locator("#open").click(), "tests/saved/1.3.0_10.sculptix");
  await expect.poll(way).toBe("bands, printer");
  await openDrawing(page);
  expect(await way()).toBe("areas, printer");
  // A lithophane that was chosen outlives a file of another way.
  await go(page, "colours");
  await page.locator(".styles button", { hasText: "Lithophane" }).click();
  await idle(page);
  await chosenBy(page, () => page.locator("#open").click(), "tests/saved/1.3.0_10.sculptix");
  await expect.poll(way).toBe("bands, printer");
  await openDrawing(page);
  const { style, base, depth } = (await project(page)).design;
  expect([style, base, depth]).toEqual(["lithophane", 0.8, 2.4]);
  expect(errors).toEqual([]);
});

test("choosing what is chosen already is no step", async ({ page }) => {
  const errors = await open(page);
  await go(page, "colours");
  await page.locator(".styles button", { hasText: "Coloured areas" }).click();
  await idle(page);
  expect((await project(page)).design.nextStyle).toBe("areas");
  await expect(page.locator("#undo")).toBeDisabled();
  // A reset finds nothing to take back, but forgets that.
  await page.locator("#reset").click();
  await idle(page);
  expect((await project(page)).design.nextStyle).toBe("");
  await expect(page.locator("#undo")).toBeDisabled();
  // Every other choice is a step, however quickly they follow.
  await page.evaluate(() => {
    for (const nth of [0, 2])
      document.querySelectorAll<HTMLButtonElement>(".styles button")[nth].click();
  });
  await page.locator("#undo").click();
  await idle(page);
  expect((await project(page)).design.style).toBe("one");
  expect(errors).toEqual([]);
});

test("a material that somebody chose stays for the next picture", async ({ page }) => {
  const errors = await open(page);
  const material = async () => (await project(page)).design.material;
  await go(page, "colours");
  await page.getByRole("radio", { name: "ASA", exact: true }).check();
  await idle(page);
  await openDrawing(page);
  expect(await material()).toBe("asa");
  await page.locator("#reset").click();
  await idle(page);
  await openDrawing(page);
  expect(await material()).toBe("petg");
  expect(errors).toEqual([]);
});

test("one filament leaves a lithophane as thin as it is", async ({ page }) => {
  const errors = await open(page);
  await go(page, "colours");
  await page.locator(".styles button", { hasText: "Lithophane" }).click();
  await go(page, "object");
  await page.getByRole("radio", { name: "Round", exact: true }).check();
  await page.locator("#frame-filament-1").check();
  await idle(page);
  const before = (await project(page)).design;
  expect([before.style, before.frameFilament]).toEqual(["lithophane", 1]);
  await page.locator("#facts").getByRole("button", { name: "One filament" }).click();
  await idle(page);
  const { style, frameFilament, base, depth } = (await project(page)).design;
  expect({ style, frameFilament }).toEqual({ style: "lithophane", frameFilament: -1 });
  expect([base, depth]).toEqual([before.base, before.depth]);
  expect(errors).toEqual([]);
});

test("the usual filaments come back when the last one goes", async ({ page }) => {
  const errors = await open(page);
  await go(page, "colours");
  const list = async () => (await project(page)).design.filaments.map((f) => f.name);
  const usual = await list();
  for (let n = usual.length; n > 1; n--)
    await page
      .getByRole("button", { name: /^Delete / })
      .first()
      .click();
  await idle(page);
  expect(await list()).toEqual(["White"]);
  // However quickly they went, each is a step of its own.
  await page.locator("#undo").click();
  await idle(page);
  expect(await list()).toEqual(["Sky blue", "White"]);
  await page.locator("#redo").click();
  await idle(page);
  await page.getByRole("button", { name: /^Delete / }).click();
  await expect(page.locator("#toast")).toContainText("The usual filaments are back");
  await idle(page);
  expect(await list()).toEqual(usual);
  await page.locator("#undo").click();
  await idle(page);
  expect(await list()).toEqual(["White"]);
  expect(errors).toEqual([]);
});

test("who comes from the United States begins in inches, and who was here before in mm", async ({
  browser,
}) => {
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  await plainly(page, "Other.plain");
  await open(page);
  await expect(page.locator("#facts")).toContainText(" in");
  await context.close();
  const again = await browser.newContext({ locale: "en-US" });
  const other = await again.newPage();
  await other.addInitScript(() => {
    localStorage.setItem("Sculptix.theme", "dark");
  });
  await open(other);
  await expect(other.locator("#facts")).toContainText(" mm");
  await again.close();
});

test("every length is shown and read in inches when somebody asks for them", async ({ page }) => {
  const errors = await open(page);
  await go(page, "object");
  await idle(page);
  await page.locator("#menu").click();
  await page.getByRole("radio", { name: "Inches" }).check();
  await page.keyboard.press("Escape");
  await expect(page.locator("#facts")).toContainText("5.91 × 4.43 × 0.35 in");
  const width = page.getByRole("textbox", { name: "Width", exact: true });
  await expect(width).toHaveValue("5.9055");
  await width.fill("6 1/2");
  await width.press("Enter");
  expect((await project(page)).design.width).toBeCloseTo(165.1, 5);
  await expect(page.locator("#stage")).toContainText("6.5 in");
  // It belongs to the user and not to the work.
  await page.reload();
  await go(page, "object");
  await expect(width).toHaveValue("6.5");
  expect(errors).toEqual([]);
});

test("a message goes when a change makes it untrue, and a file gets a name it can have", async ({
  page,
}) => {
  const errors = await open(page);
  await go(page, "object");
  await page.getByRole("radio", { name: "Heart" }).check();
  await page.locator("#reset").click();
  await expect(page.locator("#toast")).toBeVisible();
  await page.getByRole("radio", { name: "Circle" }).check();
  await expect(page.locator("#toast")).toBeHidden();
  await page.locator("#name").fill("A/B: cat?");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+s"),
  ]);
  expect(file.suggestedFilename()).toBe("A B cat.sculptix");
  await expect(page.locator("#name")).toHaveValue("A/B: cat?");
  expect(errors).toEqual([]);
});

test("text with a picture beside it can be pasted into the name", async ({ page }) => {
  const errors = await open(page);
  const paste = (text: boolean) =>
    page.locator("#name").evaluate((field, text) => {
      const clipboardData = new DataTransfer();
      if (text) clipboardData.setData("text/plain", "cell");
      clipboardData.items.add(new File(["no picture"], "image.png", { type: "image/png" }));
      const e = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
      field.dispatchEvent(e);
      return e.defaultPrevented;
    }, text);
  expect(await paste(true)).toBe(false);
  await expect(page.locator("#toast")).toBeHidden();
  // A picture alone is meant for the page: this one cannot be read, and that is said.
  expect(await paste(false)).toBe(true);
  await expect(page.locator("#toast")).toBeVisible();
  expect(errors).toEqual([]);
});

test("under a dialog no file is taken, and dragged text never is", async ({ page }) => {
  const errors = await open(page);
  const file = { name: "dropped.png", content: "no picture", type: "image/png" };
  expect(await drop(page, "word")).toEqual({ taken: false, marked: false });
  await page.keyboard.press("?");
  expect(await drop(page, file)).toEqual({ taken: true, marked: false });
  await expect(page.locator("#toast")).toBeHidden();
  await page.keyboard.press("Escape");
  expect(await drop(page, file)).toEqual({ taken: true, marked: true });
  await expect(page.locator("#toast")).toBeVisible();
  expect(errors).toEqual([]);
});

test("saving works from the name field, with the name that is in it", async ({ page }) => {
  const errors = await open(page);
  await page.locator("#name").fill("Garden");
  const file = await saved(page, () => page.keyboard.press("Control+s"));
  expect(file.name).toBe("Garden.sculptix");
  expect(errors).toEqual([]);
});

test("a full disk does not keep anybody from another language", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = function () {
      this.transaction.abort();
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await page.locator("#name").fill("Garden");
  await page.locator("#name").press("Enter");
  await expect(page.locator("#toast")).toContainText("for the next visit");
  await page.locator("#menu").click();
  await page.locator("#language").selectOption("de");
  await expect(page.locator("#toast")).toContainText("Save it as a file");
  await expect(page.locator("#language")).toHaveValue("en");
  await page.locator("#language").selectOption("de");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  expect(errors).toEqual([]);
});

test("a layer is renamed in the list", async ({ page }) => {
  const errors = await open(page);
  await go(page, "relief");
  await page.locator(".layer .name").dblclick();
  await page.locator(".layer input").fill("Meadow");
  await page.keyboard.press("Enter");
  await expect(page.locator(".layer .name")).toHaveText("Meadow");
  expect((await project(page)).design.layers[0].name).toBe("Meadow");
  expect(errors).toEqual([]);
});

test("every text goes through the translation", async ({ page }) => {
  await inLanguage(page, "Sculptix", "test");
  await open(page);
  const makers = new RegExp(`^(${Object.keys(PRINTERS).join("|")})`);
  const sources = [
    "OpenStreetMap",
    "OpenMapTiles",
    "OpenFreeMap",
    "Mapterhorn",
    "Overpass API",
    "Photon",
    "Terrain Tiles",
  ];
  for (const step of ["picture", "relief", "colours", "object", "print"]) {
    await go(page, step);
    if (step === "object") {
      await page.locator("[data-key=add-mark] .buttons button").first().click();
      await expect(page.locator(".marks button")).toHaveCount(1);
    }
    expect(
      await untranslated(page, { same: [makers, ...sources], except: "optgroup, .marks" }),
    ).toEqual([]);
  }
});

test("in a browser that keeps nothing everything works, and it is told", async ({ page }) => {
  await keepsNothing(page);
  const errors = await open(page);
  await go(page, "object");
  await page.getByRole("textbox", { name: "Width" }).fill("90");
  await page.getByRole("textbox", { name: "Width" }).press("Enter");
  await expect(page.locator("#toast")).toContainText("for the next visit");
  await idle(page);
  expect((await project(page)).design.width).toBe(90);
  expect((await saved(page, () => page.locator("#export").click())).name).toMatch(/3mf$/);
  expect(errors).toEqual([]);
});

test("brightness, contrast and colour strength show in the picture", async ({ page }) => {
  const errors = await open(page);
  await go(page, "picture");
  const view = page.locator("#view");
  let last = await view.screenshot();
  for (const name of ["Brightness", "Contrast", "Colour strength"]) {
    const field = page.getByRole("textbox", { name, exact: true });
    await field.fill("60");
    await field.press("Enter");
    await idle(page);
    const now = await view.screenshot();
    expect(now.equals(last), name).toBe(false);
    last = now;
  }
  expect(errors).toEqual([]);
});

test("the page has its icon and the about box its picture", async ({ page }) => {
  await open(page);
  expect(await page.locator("link[rel=icon]").getAttribute("href")).toMatch(/^data:image/);
  await page.locator("#menu").click();
  await page.getByRole("button", { name: "About" }).click();
  const wide = await page.locator("#about img").evaluate((i: HTMLImageElement) => i.naturalWidth);
  expect(wide).toBeGreaterThan(500);
});

test("Shift and a digit look from another side, and the height is told exactly", async ({
  page,
}) => {
  const errors = await open(page);
  await go(page, "object");
  await idle(page);
  await expect(page.getByRole("textbox", { name: "Height", exact: true })).toHaveValue("112.5");
  const seen = () => page.locator("#view").screenshot();
  // Drawn again, a pixel may be off by a few of 255.
  const same = (a: Buffer, b: Buffer) => alike(a, b, 4);
  // A new print fades in.
  let corner = await seen();
  await expect
    .poll(async () => {
      const last = corner;
      corner = await seen();
      return same(corner, last);
    })
    .toBe(true);
  for (const key of ["Digit2", "Digit3", "Digit4"]) {
    await page.keyboard.press(`Shift+${key}`);
    await expect.poll(async () => same(await seen(), corner), key).toBe(false);
  }
  // The step stays, and the first key goes back to the corner.
  await expect(page.locator("[data-step=object]")).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("Shift+Digit1");
  await expect.poll(async () => same(await seen(), corner)).toBe(true);
  expect(errors).toEqual([]);
});

test("the object is shown as it comes off the printer, or plainly", async ({ page }) => {
  const errors = await open(page);
  const plain = page.locator("#plain");
  await go(page, "relief");
  await expect(plain).toBeHidden();
  await go(page, "object");
  await expect(plain).toHaveAttribute("aria-pressed", "true");
  const view = page.locator("#view");
  const before = await seenIn(view);
  await openLooks(page);
  await plain.click();
  await expect(plain).toHaveAttribute("aria-pressed", "false");
  expect((await seenIn(view)).equals(before)).toBe(false);
  // On the plates, too, and the choice stays for the next visit.
  await go(page, "print");
  await seenIn(view);
  await page.reload();
  await go(page, "object");
  await expect(plain).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

for (const [held, width, height] of [
  ["upright", 390, 780],
  ["sideways", 840, 412],
] as const)
  test(`a phone held ${held} shows name, size and where to look from`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors = await open(page);
    await page.locator("#name").fill("Garden");
    await go(page, "object");
    await idle(page);
    await expect(page.locator("#name")).toHaveValue("Garden");
    await expect(page.locator("#facts")).toContainText("150 × 112.5 × 9 mm");
    await expect(page.locator("#facts")).not.toContainText("Parts");
    const from = page.getByRole("button", { name: "Look from" });
    if (await from.isVisible()) await from.click();
    const ways = page.locator("#looks .looks button:not(.opener):visible");
    await expect(ways).toHaveCount(8);
    const low = (await page.locator("#stage").boundingBox()) ?? { y: 0, height: 0 };
    for (const way of await ways.all()) {
      const box = (await way.boundingBox()) ?? { y: Infinity, height: 0 };
      expect(box.y + box.height).toBeLessThanOrEqual(low.y + low.height);
    }
    const cut = await page.evaluate(() => {
      const inside = (e: Element, all: DOMRect) => {
        const b = e.getBoundingClientRect();
        return (
          b.left >= all.left && b.right <= all.right && b.top >= all.top && b.bottom <= all.bottom
        );
      };
      const whole = document.documentElement.getBoundingClientRect();
      const stage = document.querySelector("#stage")?.getBoundingClientRect() ?? whole;
      return [
        ...[
          ...document.querySelectorAll(
            "#more > *, #status > *, #status .export > *, #looks button",
          ),
        ]
          .filter((e) => e.getBoundingClientRect().width > 0 && !inside(e, whole))
          .map((e) => e.outerHTML),
        // The rulers lie around the object.
        ...[...document.querySelectorAll("#rulers *")]
          .filter((e) => !inside(e, stage))
          .map((e) => e.outerHTML),
      ];
    });
    expect(cut).toEqual([]);
    expect(
      await page
        .locator("#facts span")
        .first()
        .evaluate((e) => e.scrollWidth <= (e.parentElement?.clientWidth ?? 0)),
    ).toBe(true);
    expect(errors).toEqual([]);
  });

test("a phone has room for everything", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const errors = await open(page);
  for (const step of ["relief", "colours", "object", "print"]) {
    await go(page, step);
    expect(await tooWide(page)).toBe(0);
    expect(await covered(page, "#steps button, #more > *, #looks button, .export > *")).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test("the website loads the AI from beside the page and asks nobody else", async ({ page }) => {
  const site = await serveSite("dist/site");
  try {
    const asked: string[] = [];
    page.on("request", (r) => asked.push(r.url()));
    const errors = await open(page, site.url);
    expect(asked.some((u) => u.includes("/ai/"))).toBe(false);
    await openDrawing(page);
    expect((await project(page)).depth).toBeDefined();
    expect(asked.some((u) => u.includes("/ai/depth."))).toBe(true);
    // What keeps the page for visits without a network knows the folder that never changes.
    expect(readFileSync("dist/site/sw.js", "utf8")).toContain('LASTING = "/ai/"');
    expect(asked.filter((u) => !/^(data|blob):/.test(u) && !u.startsWith(site.url))).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    site.stop();
  }
});

// Each part has to end in its time on a busy computer, too.
const PARTS = 6;
for (const [name, viewport, part] of [0, 1, 2, 3, 4, 5].flatMap(
  (nth) =>
    [
      ["phone", { width: 360, height: 740 }, nth],
      ["computer", { width: 1024, height: 768 }, nth],
    ] as const,
))
  test(`nothing moves while a print is made, in any language, on a ${name}: ${part + 1} of ${PARTS}`, async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await asUsual(page, "Sculptix");
    await page.goto(LIGHT);
    const all = await page
      .locator("#language option")
      .evaluateAll((o) => o.map((e) => (e as HTMLOptionElement).value));
    expect(all.length).toBeGreaterThan(21);
    for (const language of all.filter((_, i) => i % PARTS === part)) {
      await page.evaluate((l) => {
        localStorage.setItem("Sculptix.language", l);
      }, language);
      await page.reload();
      await expect(page.locator("#steps button").first()).toBeVisible();
      await page.locator("[data-step=object]").click();
      // Every place a control has had while it is worked on, and whether the text stays in its own.
      const said = "Building the parts…";
      const text =
        language === "en"
          ? said
          : (
              JSON.parse(readFileSync(`kit/words/${language}.json`, "utf8")) as Record<
                string,
                string
              >
            )[said];
      const seen = await page.evaluate(async (text) => {
        const places = new Map<Element, Set<string>>();
        const over: string[] = [];
        let busy = 0;
        const from = performance.now();
        while (performance.now() - from < 20_000) {
          for (const e of document.querySelectorAll("header button, #status :is(button, select)")) {
            const { x, y, width, height } = e.getBoundingClientRect();
            const was = places.get(e) ?? new Set();
            places.set(e, was.add([x, y, width, height].map(Math.round).join(" ")));
          }
          const line = document.querySelector<HTMLElement>("#working");
          const [said, clock] = line?.children ?? [];
          const next = document.querySelector("#corner");
          if (document.body.hasAttribute("data-busy") && line && clock && next) {
            busy++;
            // As long as it may ever get, and there from the beginning.
            line.hidden = false;
            said.textContent = text;
            clock.textContent = "888 s";
            const [a, b] = [line, next].map((e) => e.getBoundingClientRect());
            const beside = a.right <= b.left || b.right <= a.left || a.bottom <= b.top;
            if (!beside || a.left < 0 || a.right > innerWidth) over.push(text);
          } else if (busy > 0) break;
          await new Promise(requestAnimationFrame);
        }
        return {
          busy,
          over,
          moved: [...places.values()].filter((p) => p.size > 1).map((p) => [...p]),
        };
      }, text);
      expect(seen.busy, language).toBeGreaterThan(0);
      expect(seen.over, language).toEqual([]);
      expect(seen.moved, language).toEqual([]);
    }
    await context.close();
  });

test("on a phone the settings fold away and take the size they are dragged to", async ({
  browser,
}) => {
  const context = await browser.newContext({
    ...{ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true },
  });
  const page = await context.newPage();
  await asUsual(page, "Sculptix");
  await open(page);
  const fold = page.locator("#fold");
  const high = async () => (await page.locator("#stage").boundingBox())?.height ?? 0;
  const before = await high();
  await fold.tap();
  await expect(page.locator("#settings")).toBeHidden();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  expect(await high()).toBeGreaterThan(before * 1.5);
  // Who asks for a step wants its settings.
  await page.locator("[data-step=object]").tap();
  await expect(page.locator("#settings")).toBeVisible();
  const drag = async (by: number) => {
    const box = await fold.boundingBox();
    await dragBy(page, fold, [0, by]);
    return (box?.y ?? NaN) + (box?.height ?? NaN) / 2 + by;
  };
  const start = await high();
  const at = await drag(120);
  expect(Math.abs((await high()) - start - 120)).toBeLessThan(4);
  const now = await fold.boundingBox();
  expect(Math.abs((now?.y ?? 0) + (now?.height ?? 0) / 2 - at)).toBeLessThan(4);
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  // All the way down folds it, and a tap brings back the size it had.
  await drag(250);
  await expect(page.locator("#settings")).toBeHidden();
  await fold.tap();
  expect(Math.abs((await high()) - start - 120)).toBeLessThan(80);
  await page.setViewportSize({ width: 800, height: 360 });
  const wide = async () => (await page.locator("#stage").boundingBox())?.width ?? 0;
  const narrow = await wide();
  await fold.tap();
  expect(await wide()).toBeGreaterThan(narrow + 200);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(fold).toBeHidden();
  await expect(page.locator("#settings")).toBeVisible();
  await context.close();
});

for (const part of [0, 1, 2, 3, 4, 5])
  test(`every text has room, in any language, on any screen: ${part + 1} of ${PARTS}`, async ({
    browser,
  }) => {
    test.setTimeout(100_000);
    const context = await browser.newContext({ hasTouch: true });
    const page = await context.newPage();
    await asUsual(page, "Sculptix");
    await page.goto(LIGHT);
    const all = await page
      .locator("#language option")
      .evaluateAll((o) => o.map((e) => (e as HTMLOptionElement).value));
    const faults = await roomFaults(page, {
      languages: all.filter((_, i) => i % PARTS === part),
      show: async (language) => {
        await page.evaluate((l) => {
          localStorage.setItem("Sculptix.language", l);
        }, language);
        await page.reload();
        await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
      },
      screens: [...SCREENS, [800, 360]],
      parts: ["relief", "colours", "object", "print"].map((name) => ({
        name,
        open: () => page.locator(`[data-step=${name}]`).click(),
      })),
      ...{ texts: "#steps button", header: [100, 58], view: 210 },
    });
    expect(faults).toEqual([]);
    await context.close();
  });

test("a print under way is waited for by the next step and by the export", async ({ page }) => {
  await page.addInitScript(() => {
    const asked: string[] = [];
    Object.assign(window, { asked });
    window.Worker = class extends Worker {
      override postMessage(message: unknown, other?: StructuredSerializeOptions | Transferable[]) {
        if (JSON.stringify(message).includes('"do":"print"')) asked.push("print");
        super.postMessage(message, other as StructuredSerializeOptions);
      }
    };
  });
  await open(page);
  await page.locator("[data-step=object]").click();
  await expect(page.locator("body")).toHaveAttribute("data-busy", "");
  await page.locator("[data-step=print]").click();
  await page.locator("[data-step=relief]").click();
  await page.locator("[data-step=print]").click();
  const [download] = await Promise.all([
    // The whole print is computed first, beside those of the other tests.
    page.waitForEvent("download", { timeout: 30_000 }),
    page.locator("#export").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/3mf$/);
  expect(await page.evaluate(() => (window as unknown as { asked: string[] }).asked.length)).toBe(
    1,
  );
});

test("the page also starts as it is while somebody works on it", async ({ page }) => {
  test.setTimeout(120_000);
  const faults = await devFaults(page, {
    before: (page) => asUsual(page, "Sculptix"),
    ready: (page) => expect(page.locator("#name")).toHaveValue(/./, { timeout: 60_000 }),
  });
  expect(faults).toEqual([]);
});

test("the website opens at once from its copy, however bad the connection is", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext();
  const faults = await copyFaults(context, {
    folder: "dist/site",
    before: (page) => asUsual(page, "Sculptix"),
    ready: (page) => expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 }),
  });
  expect(faults).toEqual([]);
  await context.close();
});

test("a 3D model becomes a relief from the side that is chosen", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(LIGHT);
  await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
  const obj = "v 0 0 0\nv 40 0 0\nv 0 20 0\nv 0 0 30\nf 1 3 2\nf 1 2 4\nf 2 3 4\nf 1 4 3\n";
  await chosenBy(page, () => page.locator("#open").click(), {
    name: "wedge.obj",
    mimeType: "",
    buffer: Buffer.from(obj),
  });
  const sides = page.locator("#sides");
  await expect(sides.locator(".sides button")).toHaveCount(6);
  await sides.getByRole("button", { name: "Front" }).click();
  await expect(sides).toHaveCount(0);
  await expect(page.locator("#name")).toHaveValue("wedge");
  await expect(page.locator("body")).not.toHaveAttribute("data-busy", /.*/, { timeout: 60_000 });
  const settings = page.locator("#settings");
  await expect(settings).toContainText("Model");
  // Its depth is its own: nothing evens it out, and no AI is asked, not after a reset either.
  await expect(page.getByRole("radio", { name: "3D model" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Even out" })).toHaveValue("0");
  await page.getByRole("radio", { name: "Brightness" }).check();
  await page.locator("#reset").click();
  await expect(page.getByRole("radio", { name: "3D model" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Even out" })).toHaveValue("0");
  await expect(settings).toContainText("Model");
  // The page comes back to where one was.
  await page.locator("[data-step=object]").click();
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.locator("#name")).toHaveValue("wedge", { timeout: 30_000 });
  await expect(page.locator("[data-step=object]")).toHaveAttribute("aria-current", "step");
  await expect(page.locator("#stage > .scale")).toHaveText("1 square = 10 mm");
  expect(errors).toEqual([]);
});

test("a file that cannot be opened is told what can", async ({ page }) => {
  await page.goto(LIGHT);
  await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
  await chosenBy(page, () => page.locator("#open").click(), {
    name: "a.3mf",
    mimeType: "",
    buffer: Buffer.from("PK"),
  });
  await expect(page.locator("#toast")).toContainText("Only pictures, 3D models (STL, OBJ)");
});

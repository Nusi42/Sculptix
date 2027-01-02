// The scenes of the README's animations, played on the built page.
import { test, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { Recorder } from "../../kit/readme/recorder.ts";
import { visitedBefore } from "../../kit/testing/page.ts";

async function open(page: Page, file = "dist/site/index.html"): Promise<Recorder> {
  await visitedBefore(page, "Sculptix");
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>("#name")?.value === "Snail",
    undefined,
    { timeout: 40_000 },
  );
  return new Recorder(page, {
    ready: "body:not([data-busy]):not(:has(#map .loading.on))",
    begins: 500,
    view: 860,
  });
}
const step = (page: Page, name: string) => page.locator(`[data-step=${name}]`);
const tool = (page: Page, name: string) => page.locator(`[data-tool=${name}]`);
const named = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true }).locator("visible=true");
const slider = (page: Page, name: string) => field(page, name).and(page.locator("[type=range]"));
const style = (page: Page, name: string) =>
  page.locator(".styles button").filter({ hasText: name });
/** A place of the view, given in shares of it. */
async function at(page: Page, x: number, y: number) {
  const box = await page.locator("#view").boundingBox();
  if (!box) throw new Error("no view");
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

test("hero", async ({ page }) => {
  const r = await open(page);
  await r.start(1100);
  await r.click(step(page, "relief"), 700);
  await r.turn(-80, 40, 10, 500);
  await r.turn(80, -40, 10, 500);
  await r.click(step(page, "colours"), 1600);
  await r.click(step(page, "object"), 300);
  await r.click(page.getByRole("radio", { name: "Round", exact: true }), 900);
  await r.click(step(page, "print"), 1200);
  await r.turn(-60, -50, 10, 1800);
  r.save("hero");
});

test("pick", async ({ page }) => {
  const r = await open(page, "dist/index.html");
  await r.start(500);
  await r.click(tool(page, "pick"), 500);
  const shell = await at(page, 0.53, 0.42);
  await r.drag(shell, shell, 1, 1100);
  // Once more takes the whole snail.
  await r.drag(shell, shell, 1, 1200);
  await r.click(named(page, "New layer"), 700);
  await r.click(step(page, "relief"), 500);
  await r.slide(slider(page, "Raise"), 0.45, 900);
  await r.slide(slider(page, "Roundness"), 0.6, 900);
  await r.click(tool(page, "move"), 300);
  await r.turn(-85, 40, 12, 1700);
  r.save("pick");
});

test("select", async ({ page }) => {
  const r = await open(page);
  await r.start(500);
  await r.click(tool(page, "crop"), 400);
  const corner = await page.locator(".handles [data-sides='1,1']").boundingBox();
  if (!corner) throw new Error("no handle");
  const from = { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 };
  await r.drag(from, { x: from.x - 75, y: from.y - 85 }, 9, 500);
  await r.click(page.locator("#apply-crop"), 800);
  await r.click(tool(page, "box"), 300);
  await r.drag(await at(page, 0.3, 0.3), await at(page, 0.55, 0.75), 9, 600);
  await r.click(named(page, "Add"), 300);
  await r.click(tool(page, "ellipse"), 300);
  await r.drag(await at(page, 0.45, 0.2), await at(page, 0.75, 0.6), 9, 700);
  await r.click(named(page, "Invert"), 1100);
  await r.click(named(page, "New layer"), 1200);
  r.save("select");
});

test("sculpt", async ({ page }) => {
  const r = await open(page);
  await r.start(500);
  await r.click(step(page, "relief"), 500);
  await r.click(tool(page, "raise"), 400);
  await r.slide(page.locator("#options input[type=range]").first(), 34, 300);
  await r.drag(await at(page, 0.18, 0.22), await at(page, 0.4, 0.17), 20, 500);
  await r.click(tool(page, "smooth"), 400);
  await r.drag(await at(page, 0.16, 0.22), await at(page, 0.42, 0.17), 14, 700);
  await r.click(tool(page, "sharpen"), 400);
  await r.drag(await at(page, 0.4, 0.45), await at(page, 0.5, 0.6), 7, 700);
  await r.click(tool(page, "move"), 200);
  // The lamp.
  const lamp = await page.locator("#lamp").boundingBox();
  if (!lamp) throw new Error("no lamp");
  const [x, y] = [lamp.x + lamp.width / 2, lamp.y + lamp.height / 2];
  await r.drag({ x: x - 18, y: y - 18 }, { x: x + 22, y: y - 6 }, 10, 400);
  await r.drag({ x: x + 22, y: y - 6 }, { x: x - 18, y: y - 18 }, 10, 1200);
  r.save("sculpt");
});

test("colours", async ({ page }) => {
  const r = await open(page);
  await step(page, "colours").click();
  // It begins as coloured areas.
  await r.start(1700);
  for (const way of ["Mixed colours", "Filament painting", "Lithophane"])
    await r.click(style(page, way), 1700);
  // With the light on that it is made for.
  await r.click(page.getByRole("radio", { name: "Object", exact: true }), 2200);
  r.save("colours");
});

test("spool", async ({ page }) => {
  const r = await open(page);
  await step(page, "colours").click();
  await style(page, "One filament").click();
  await r.start(600);
  await r.click(page.getByRole("button", { name: "More about Stone" }), 700);
  await r.click(page.getByRole("button", { name: "Rainbow", exact: true }), 1500);
  await r.click(page.locator(".wish").nth(3), 1500);
  await r.click(page.locator(".wish").nth(1), 1700);
  r.save("spool");
});

test("texts", async ({ page }) => {
  const r = await open(page);
  await step(page, "object").click();
  const add = page
    .locator("[data-key=add-mark]")
    .getByRole("button", { name: "Text", exact: true });
  const write = async (text: string) => {
    for (const letter of text) {
      await page.keyboard.type(letter);
      await r.shot(90);
    }
    await r.shot(700);
  };
  const pull = async (x: number, y: number) => {
    const box = await page.locator("#mark-frames .chosen").boundingBox();
    if (!box) throw new Error("no frame");
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await r.drag(from, { x: from.x + x, y: from.y + y }, 9, 900);
  };
  await r.start(600);
  // A dedication on the back.
  await r.click(add, 600);
  await write("For Grandma");
  await r.choose(field(page, "Font"), "Handwriting (Caveat)", 700);
  await r.click(
    page.getByRole("radio", { name: "Terracotta", exact: true }).locator("visible=true"),
    900,
  );
  await pull(0, -90);
  // A name on the front, in a filament of its own.
  await r.click(add, 300);
  await r.click(page.getByRole("radio", { name: "Front", exact: true }), 600);
  await r.click(page.locator("#settings textarea").locator("visible=true"), 200);
  await write("Shelly");
  await pull(-150, 150);
  await r.turn(-70, 40, 10, 1800);
  r.save("texts");
});

test("plates", async ({ page }) => {
  const r = await open(page);
  await step(page, "object").click();
  await r.start(600);
  await r.type(field(page, "Width").and(page.locator("[type=text]")), "480", 700);
  await r.click(step(page, "print"), 1500);
  await r.click(page.getByRole("radio", { name: "Print bed", exact: true }), 1200);
  await r.turn(120, 40, 10, 1800);
  r.save("plates");
});

// These two ask the map's real services, so they need a network.
const map = (page: Page) => page.locator("#map");
async function openMap(page: Page, r: Recorder) {
  await step(page, "picture").click();
  await r.start(400);
  await r.click(named(page, "Map…"), 100);
  // A dialog lies over everything else, and so the pointer has to, too.
  await page.locator("#pointer").evaluate((e: HTMLElement) => {
    e.style.cssText += ";margin:0;padding:0;border:0;background:none;overflow:visible";
    e.popover = "manual";
    e.showPopover();
  });
  await r.shot(1500);
}

test("map", async ({ page }) => {
  const r = await open(page);
  await openMap(page, r);
  await r.type(map(page).getByRole("searchbox"), "Matterhorn", 1500);
  await r.click(map(page).locator(".places button").first(), 2500);
  await r.click(named(page, "Make a relief"), 300);
  await r.click(step(page, "object"), 900);
  await r.turn(-90, 50, 10, 500);
  await r.turn(120, -30, 10, 1800);
  r.save("map");
});

test("ball", async ({ page }) => {
  const r = await open(page);
  await openMap(page, r);
  await r.click(named(page, "How the world is laid flat"), 900);
  await r.click(map(page).locator(".ways button").last(), 2500);
  await r.click(named(page, "Sea floor"), 1200);
  await r.click(named(page, "Make a relief"), 300);
  await r.click(step(page, "object"), 700);
  await r.click(page.getByLabel("Print a stand"), 900);
  await r.turn(-200, 0, 11, 700);
  await r.click(step(page, "print"), 1800);
  r.save("ball");
});

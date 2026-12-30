// Choosing a piece of the map, with a stand-in for the services: the real ones are for people.
import { expect, test, type Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { square, tile } from "../engine/testing.ts";

const LIGHT = pathToFileURL("dist/site/index.html").href;

const TILE = tile({
  landcover: [{ kind: 3, is: { class: "wood" }, lines: [square(0, 0, 1500)] }],
  water: [{ kind: 3, is: { class: "lake" }, lines: [square(2200, 200, 1400)] }],
  transportation: [
    {
      kind: 2,
      is: { class: "primary" },
      lines: [
        [
          [0, 2000],
          [4096, 2000],
        ],
      ],
    },
  ],
  building: [{ kind: 3, is: { render_height: 40 }, lines: [square(800, 2500, 900)] }],
});
const town = (name: string, lon: number, lat: number, key = "place", state = "Upland") => ({
  geometry: { coordinates: [lon, lat] },
  properties: { name, state, country: "Nowhere", osm_key: key, osm_value: "town" },
});

/** Opens the page and the services' stand-in; gives what was asked of it. */
async function open(
  page: Page,
): Promise<{ asked: string[]; errors: string[]; down: (is: boolean) => void }> {
  const [asked, errors]: string[][] = [[], []];
  let broken = false;
  page.on("pageerror", (e) => errors.push(e.message));
  const heights = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const to = canvas.getContext("2d");
    // 100 m and up, going east.
    if (!to) throw new Error("no canvas");
    for (let x = 0; x < 256; x++) {
      to.fillStyle = `rgb(128 ${100 + (x >> 2)} 0)`;
      to.fillRect(x, 0, 1, 256);
    }
    return canvas.toDataURL().split(",")[1];
  });
  await page.route(/^https?:/, (route) => {
    const url = route.request().url();
    asked.push(url);
    const headers = { "access-control-allow-origin": "*" };
    if (broken) return route.abort();
    if (url.endsWith("/planet"))
      return route.fulfill({
        headers,
        json: { tiles: ["https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf"] },
      });
    if (url.endsWith(".pbf")) return route.fulfill({ headers, body: Buffer.from(TILE) });
    if (url.endsWith(".png"))
      return route.fulfill({
        headers,
        contentType: "image/png",
        body: Buffer.from(heights, "base64"),
      });
    const features = url.includes("nothing")
      ? []
      : [
          town("Newtown", 10, 50),
          town("Newtown", 10.01, 50.005, "boundary"),
          town("Newtown", 10.01, 50.005, "boundary"),
          town("Newtown", 40, 10, "place", "Lowland"),
        ];
    return route.fulfill({ headers, json: { features } });
  });
  await page.goto(LIGHT);
  await expect(page.locator("#name")).toHaveValue(/./, { timeout: 30_000 });
  await idle(page);
  return { asked, errors, down: (is) => (broken = is) };
}
async function idle(page: Page): Promise<void> {
  await page.waitForTimeout(550);
  await expect(page.locator("body")).not.toHaveAttribute("data-busy", /.*/, { timeout: 60_000 });
}
async function openMap(page: Page) {
  await page.locator("[data-step=picture]").click();
  await page.getByRole("button", { name: "Map…" }).click();
  const map = page.locator("#map");
  await expect(map).toBeVisible();
  return {
    map,
    field: map.getByRole("searchbox"),
    take: map.getByRole("button", { name: "Make a relief" }),
  };
}

test("a piece of the map becomes a relief with a layer for each kind of thing", async ({
  page,
}) => {
  const { asked, errors } = await open(page);
  // Nothing is loaded before somebody asks for a map.
  expect(asked).toEqual([]);
  const { map, field, take } = await openMap(page);
  await field.fill("Newtown");
  await field.press("Enter");
  const found = map.locator(".places button");
  // The same town three times is one town.
  await expect(found).toHaveText(["NewtownUpland, Nowhere", "NewtownLowland, Nowhere"]);
  await field.press("ArrowDown");
  await expect(found.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(map.locator(".places")).toBeHidden();
  await map.getByRole("button", { name: "Landscape format" }).click();
  await expect(map.locator("output")).toHaveText("3 km × 2.3 km → 180 × 135 mm");
  await take.click();
  await expect(map).toHaveCount(0);
  await idle(page);
  await expect(page.locator("#name")).toHaveValue("Newtown");
  await page.locator("[data-step=relief]").click();
  await expect(page.locator("#settings")).toContainText("Buildings");
  await expect(page.getByRole("textbox", { name: "Lean back" })).toHaveValue("0");
  await page.locator("[data-step=object]").click();
  const depth = page.getByRole("textbox", { name: "Depth of the relief" });
  const before = Number(await depth.inputValue());
  expect(before).toBeGreaterThan(8);
  // Twice as wide is twice as high.
  const width = page.getByRole("textbox", { name: "Width" });
  await width.fill("360");
  await width.press("Enter");
  expect(Number(await depth.inputValue())).toBeCloseTo(2 * before, 1);
  // A reset brings the map back as it was made.
  await page.locator("#reset").click();
  await expect(width).toHaveValue("180");
  expect(Number(await depth.inputValue())).toBeCloseTo(before, 1);
  await page.locator("[data-step=relief]").click();
  await expect(page.locator("#settings")).toContainText("Buildings");
  // The map opens where it was left.
  await openMap(page);
  await expect(map.locator("output")).toHaveText("3 km × 2.3 km → 180 × 135 mm");
  expect(errors).toEqual([]);
});

test("the map says what is wrong and goes on when it can", async ({ page }) => {
  const { asked, errors, down } = await open(page);
  down(true);
  const { map, field } = await openMap(page);
  const notice = map.locator(".notice");
  await expect(notice).toHaveText("The map cannot be loaded.");
  down(false);
  await notice.getByRole("button").click();
  await expect(notice).toBeHidden();
  await field.fill("nothing here");
  await field.press("Enter");
  await expect(notice).toHaveText("Nothing was found.");
  // Coordinates and links are nobody else's business.
  const searches = () => asked.filter((u) => u.includes("photon")).length;
  const had = searches();
  await field.fill("https://maps.app.goo.gl/abc");
  await field.press("Enter");
  await expect(notice).toContainText("no place in this link");
  await field.fill("49°24'41\"N 8°42'34\"E");
  await field.press("Enter");
  await expect(notice).toBeHidden();
  await expect(map.locator("output")).toContainText("km");
  expect(searches()).toBe(had);
  // Escape works after a place was chosen, and leaves the work as it was.
  await page.keyboard.press("Escape");
  await expect(map).toHaveCount(0);
  await expect(page.locator("#undo")).toBeDisabled();
  expect(errors).toEqual([]);
});

test("the map zooms by keys, wheel, double click and buttons", async ({ page }) => {
  await open(page);
  const { map } = await openMap(page);
  const size = map.locator("output");
  const km = async () => {
    const [, n, unit] = /^([\d.]+) (k?m)/.exec(await size.innerText()) ?? [];
    return Number(n) * (unit === "km" ? 1 : 0.001);
  };
  await expect(size).toContainText("km");
  const start = await km();
  await map.getByRole("button", { name: "Zoom out" }).click();
  await expect.poll(km).toBeCloseTo(start * 2, 0);
  const canvas = map.locator("canvas");
  await canvas.dblclick({ position: { x: 200, y: 200 } });
  await expect.poll(km).toBeCloseTo(start, 0);
  await canvas.press("-");
  await expect.poll(km).toBeGreaterThan(start * 1.2);
  await canvas.hover();
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(0, -100);
  await expect.poll(km).toBeLessThan(start * 1.2);
});

for (const [name, width, height] of [
  ["upright", 390, 780],
  ["sideways", 800, 360],
] as const)
  test(`everything of the map is in reach on a phone held ${name}`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await open(page);
    const { map, field, take } = await openMap(page);
    await field.fill("Newtown");
    await field.press("Enter");
    // Results lie over the map and move nothing.
    const before = await take.boundingBox();
    await expect(map.locator(".places")).toBeVisible();
    expect(await take.boundingBox()).toEqual(before);
    await map.locator(".places button").first().tap();
    const boxes = await map.locator("button:visible").evaluateAll((all) =>
      all.map((e) => {
        const { left, top, right, bottom } = e.getBoundingClientRect();
        return { left, top, right, bottom };
      }),
    );
    expect(boxes.length).toBeGreaterThan(6);
    boxes.forEach((a, i) => {
      expect(a.left >= 0 && a.top >= 0 && a.right <= width && a.bottom <= height).toBe(true);
      expect(Math.min(a.right - a.left, a.bottom - a.top)).toBeGreaterThanOrEqual(43.9);
      for (const b of boxes.slice(i + 1))
        expect(
          a.right <= b.left + 0.5 ||
            b.right <= a.left + 0.5 ||
            a.bottom <= b.top + 0.5 ||
            b.bottom <= a.top + 0.5,
        ).toBe(true);
    });
    await context.close();
  });

test("the scale stands clear of the buttons where one reads from the right", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, locale: "ar" });
  const page = await context.newPage();
  await open(page);
  await page.locator("[data-step=picture]").click();
  await page.getByRole("button", { name: "خريطة…" }).click();
  await expect(page.locator("#map .scale")).toHaveText(/m$/);
  const [scale, buttons] = await Promise.all(
    ["scale", "near"].map((c) => page.locator(`#map .${c}`).boundingBox()),
  );
  if (!scale || !buttons) throw new Error("not shown");
  expect(buttons.x + buttons.width).toBeLessThan(scale.x);
  await context.close();
});

// Choosing a piece of the map, with a stand-in for the services: the real ones are for people.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { projectFile } from "../engine/project.ts";
import { square, tile } from "../engine/testing.ts";
import { unzip } from "../kit/print/zip.ts";
import { asUsual, chosenBy } from "../kit/testing/page.ts";

const LIGHT = pathToFileURL("dist/site/index.html").href;

const TILE = tile({
  landcover: [{ kind: 3, is: { class: "wood" }, lines: [square(0, 0, 1500)] }],
  water: [{ kind: 3, is: { class: "ocean" }, lines: [square(2200, 200, 1400)] }],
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
/** A country, whose size the service knows. */
const COUNTRY = {
  geometry: { coordinates: [10, 50] },
  properties: {
    ...{ name: "Largeland", osm_key: "place", osm_value: "country" },
    extent: [5, 55, 15, 47],
  },
};

/** One house with a gabled roof in the middle of what is asked for; `fail` makes the service too busy. */
let fail = false;
function roofs(url: string): { status: number; json?: unknown } {
  if (fail) return { status: 429 };
  const box = /\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\)/.exec(decodeURIComponent(url));
  const [south, west, north, east] = (box ?? []).slice(1).map(Number);
  const [lat, lon] = [(south + north) / 2, (west + east) / 2];
  const [a, b] = [(north - south) / 8, (east - west) / 8];
  const geometry = [
    [-a, -b],
    [-a, b],
    [a, b],
    [a, -b],
    [-a, -b],
  ].map(([u, v]) => ({ lat: lat + u, lon: lon + v }));
  const tags = { building: "yes", height: "60", "roof:shape": "gabled", "roof:height": "30" };
  return { status: 200, json: { elements: [{ type: "way", id: 1, tags, geometry }] } };
}

/** Opens the page and the services' stand-in; gives what was asked of it. */
async function open(page: Page): Promise<{
  asked: string[];
  errors: string[];
  down: (is: boolean) => void;
  slow: (ms: number) => void;
}> {
  const [asked, errors]: string[][] = [[], []];
  let broken = false;
  let late = 0;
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
  await page.route(/^https?:/, async (route) => {
    const url = route.request().url();
    asked.push(url);
    const headers = { "access-control-allow-origin": "*" };
    if (broken) return route.abort();
    if (url.endsWith("/planet"))
      return route.fulfill({
        headers,
        json: { tiles: ["https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf"] },
      });
    if (url.endsWith(".pbf")) await page.waitForTimeout(late);
    if (url.endsWith(".pbf")) return route.fulfill({ headers, body: Buffer.from(TILE) });
    // The finer heights are not everywhere, and here they are nowhere.
    if (url.endsWith(".webp")) return route.fulfill({ headers, status: 404 });
    if (url.includes("overpass")) return route.fulfill({ headers, ...roofs(url) });
    if (url.endsWith(".png"))
      return route.fulfill({
        headers,
        contentType: "image/png",
        body: Buffer.from(heights, "base64"),
      });
    const features = url.includes("nothing")
      ? []
      : url.includes("Largeland")
        ? [COUNTRY]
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
  return { asked, errors, down: (is) => (broken = is), slow: (ms) => (late = ms) };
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

test.beforeEach(async ({ page }) => {
  await asUsual(page, "Sculptix");
});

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
  // Whoever goes on at once is not taken elsewhere.
  await page.locator("[data-step=relief]").click();
  await idle(page);
  await expect(page.locator("#name")).toHaveValue("Newtown");
  await expect(page.locator("[data-step=relief]")).toHaveAttribute("aria-current", "step");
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
    const [, n, unit] = /^([\d.]+)\s(k?m)/.exec(await size.innerText()) ?? [];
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
    await asUsual(page, "Sculptix");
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
    // All ways to lay the world flat can be reached, too.
    await map.getByRole("button", { name: "How the world is laid flat" }).tap();
    const ball = map.locator(".ways button").last();
    await ball.scrollIntoViewIfNeeded();
    const box = await ball.boundingBox();
    expect(box && box.y >= 0 && box.y + box.height <= height).toBe(true);
    await ball.tap();
    await expect(map.locator("output")).toContainText("Ø 100 mm");
    await context.close();
  });

test("the scale stands clear of the buttons where one reads from the right", async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, locale: "ar" });
  const page = await context.newPage();
  await asUsual(page, "Sculptix");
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

test("the map goes out to the whole world, and what is not there cannot be chosen", async ({
  page,
}) => {
  const { errors } = await open(page);
  const { map, take } = await openMap(page);
  const roads = map.getByRole("button", { name: "Roads" });
  await expect(roads).toHaveAttribute("aria-disabled", "false");
  await map.getByRole("button", { name: "Landscape format" }).click();
  for (let i = 0; i < 17; i++) await map.getByRole("button", { name: "Zoom out" }).click();
  await expect(map.locator("output")).toHaveText(/^40,100\skm\s×\s.*\s→\s180\s×\s88\smm$/);
  await expect(roads).toHaveAttribute("aria-disabled", "true");
  await expect(roads).toHaveAttribute("title", "Roads: There is none here.");
  await roads.click({ force: true });
  await expect(map.locator(".notice")).toHaveText("Roads: There is none here.");
  await take.click();
  await expect(map).toHaveCount(0);
  await expect(page.locator("#name")).toHaveValue("World");
  expect(errors).toEqual([]);
});

const GPX = `<gpx><trk><name>Round the lake</name><trkseg>${[
  [50, 10],
  [50.02, 10.03],
  [50.01, 10.05],
]
  .map(([lat, lon]) => `<trkpt lat="${lat}" lon="${lon}"/>`)
  .join("")}</trkseg></trk></gpx>`;

test("a route, the sea floor and what is left out are kept with the map", async ({ page }) => {
  const { errors } = await open(page);
  const { map, take } = await openMap(page);
  const pick = async (name: string, text: string) => {
    await chosenBy(
      page,
      () => map.getByRole("button", { name: "Route from a GPX or KML file…" }).click(),
      { name, mimeType: "", buffer: Buffer.from(text) },
    );
  };
  await pick("empty.gpx", "<gpx/>");
  await expect(map.locator(".notice")).toHaveText("There is no route in this file.");
  await pick("way.gpx", GPX);
  await expect(map.getByRole("button", { name: "Remove the route" })).toBeVisible();
  await map.getByRole("button", { name: "Buildings" }).click();
  await map.getByRole("button", { name: "Sea floor" }).click();
  await take.click();
  await expect(map).toHaveCount(0);
  await idle(page);
  await expect(page.locator("#name")).toHaveValue("Round the lake");
  await page.locator("[data-step=relief]").click();
  const settings = page.locator("#settings");
  await expect(settings).toContainText("Route");
  await expect(settings).not.toContainText("Buildings");
  await page.locator("#reset").click();
  await expect(settings).toContainText("Route");
  await openMap(page);
  await expect(map.getByRole("button", { name: "Remove the route" })).toBeVisible();
  await expect(map.getByRole("button", { name: "Buildings" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(map.getByRole("button", { name: "Sea floor" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await map.getByRole("button", { name: "Remove the route" }).click();
  await expect(map.getByRole("button", { name: "Route from a GPX or KML file…" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("tiles that come late leave a message where it is", async ({ page }) => {
  const { asked, slow } = await open(page);
  slow(1500);
  const { map, field } = await openMap(page);
  await expect.poll(() => asked.some((u) => u.endsWith(".pbf"))).toBe(true);
  await field.fill("nothing here");
  await field.press("Enter");
  const notice = map.locator(".notice");
  await expect(notice).toHaveText("Nothing was found.");
  await expect(map.locator(".loading")).not.toHaveClass(/on/);
  await page.waitForTimeout(2000);
  await expect(notice).toHaveText("Nothing was found.");
  await map.getByRole("button", { name: "Zoom in" }).click();
  await expect(notice).toBeHidden();
});

test("the world is laid flat in several ways, which are kept with the map", async ({ page }) => {
  const { errors } = await open(page);
  const { map, take } = await openMap(page);
  const ways = map.getByRole("button", { name: "How the world is laid flat" });
  const way = (name: string) => map.locator(".ways button").filter({ hasText: name });
  const output = map.locator("output");
  // From near by, choosing one shows all of the world.
  for (const [name, size] of [
    ["Equal Earth", "180 × 88 mm"],
    ["Plate carrée", "180 × 90 mm"],
    ["Globe", "180 × 180 mm"],
  ]) {
    await ways.click();
    await way(name).click();
    await expect(map.locator(".ways")).toBeHidden();
    await expect(output).toContainText(size);
  }
  const square = map.getByRole("button", { name: "Square" });
  await expect(square).toHaveAttribute("aria-disabled", "true");
  await square.click({ force: true });
  await expect(map.locator(".notice")).toHaveText("The whole world is in the frame.");
  // The web's map is square, whatever format was chosen before.
  await ways.click();
  await way("Mercator").click();
  await expect(output).toContainText("180 × 180 mm");
  await expect(output).toContainText("40,100 km × 40,100 km");
  await map.getByRole("button", { name: "Zoom in" }).click();
  for (const format of ["Landscape format", "Portrait format"]) {
    await map.getByRole("button", { name: format }).click();
    await expect(output).not.toContainText("180 × 180 mm");
    await map.getByRole("button", { name: "Zoom out" }).click();
    await expect(output).toContainText("40,100 km × 40,100 km");
    await map.getByRole("button", { name: "Zoom in" }).click();
  }
  await ways.click();
  await way("Globe").click();
  for (let i = 0; i < 4; i++) await map.getByRole("button", { name: "Zoom out" }).click();
  // Nearer, a part of it; near enough, all look alike.
  await map.getByRole("button", { name: "Zoom in" }).click();
  await expect(square).toHaveAttribute("aria-disabled", "false");
  await ways.click();
  await expect(way("Globe")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(map.locator(".ways")).toBeHidden();
  await expect(map).toBeVisible();
  for (let i = 0; i < 3; i++) await map.getByRole("button", { name: "Zoom in" }).click();
  await ways.click();
  await expect(way("Mercator")).toHaveAttribute("aria-pressed", "true");
  await way("Equal Earth").click();
  await expect(output).toContainText("180 × 88 mm");
  await take.click();
  await expect(map).toHaveCount(0);
  await idle(page);
  await expect(page.locator("#name")).toHaveValue("World");
  await page.locator("[data-step=object]").click();
  const shape = page.getByRole("radio", { name: "Around my layers" });
  await expect(shape).toBeChecked();
  await expect(page.getByRole("radio", { name: "Ball" })).toBeDisabled();
  await page.locator("#reset").click();
  await expect(shape).toBeChecked();
  await page.locator("[data-step=picture]").click();
  await openMap(page);
  await expect(output).toContainText("180 × 88 mm");
  expect(errors).toEqual([]);
});

test("the world becomes a ball of two halves", async ({ page }) => {
  const { errors } = await open(page);
  const { map, take } = await openMap(page);
  await map.getByRole("button", { name: "How the world is laid flat" }).click();
  await map.locator(".ways button").filter({ hasText: "Ball" }).click();
  await expect(map.locator("output")).toHaveText(/→\sØ\s100\smm$/);
  await expect(map.getByRole("button", { name: "Zoom in" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await take.click();
  await expect(map).toHaveCount(0);
  await page.locator("[data-step=object]").click();
  const across = page.getByRole("textbox", { name: "Diameter" });
  await expect(across).toHaveValue("100");
  await expect(page.getByRole("textbox", { name: "Width" })).toBeHidden();
  await expect(page.getByRole("radio", { name: "Heart" })).toBeHidden();
  await across.fill("40");
  await across.press("Enter");
  await page.locator("[data-step=print]").click();
  await expect(page.locator("#facts")).toContainText("Parts: 5", {
    timeout: 40_000,
  });
  // Printed pins, holes for bits of filament, or nothing.
  await expect(page.getByRole("radio", { name: "Printed pins" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Clearance" })).toBeEnabled();
  await page.getByRole("radio", { name: "Holes for bits of filament" }).check();
  await expect(page.getByRole("textbox", { name: "Clearance" })).toBeHidden();
  await expect(page.locator("#facts")).toContainText("Parts: 2", {
    timeout: 40_000,
  });
  await page.locator("#reset").click();
  await page.locator("[data-step=object]").click();
  await expect(across).toHaveValue("100");
  await expect(page.getByRole("radio", { name: "Ball" })).toBeChecked();
  // The whole world can be flat, too, and a ball again.
  await page.getByRole("radio", { name: "Flat" }).check();
  await expect(page.getByRole("textbox", { name: "Width" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Ball" })).toBeEnabled();
  await page.getByRole("radio", { name: "Ball" }).check();
  // A picture opened afterwards has nothing of the map.
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [80, 40];
    canvas.getContext("2d")?.fillRect(20, 10, 30, 20);
    return canvas.toDataURL().split(",")[1];
  });
  await chosenBy(page, () => page.locator("#open").click(), {
    name: "box.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(page.locator("#name")).toHaveValue("box");
  await page.locator("[data-step=object]").click();
  const form = page.getByRole("radiogroup", { name: "Form" });
  await expect(form.getByRole("radio", { name: "Flat" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Width" })).toHaveValue("150");
  await expect(page.getByRole("textbox", { name: "Depth of the relief" })).toHaveValue("7");
  expect(errors).toEqual([]);
});

test("a reset asks no AI for the heights of a map", async ({ page }) => {
  const { errors } = await open(page);
  const { map, take } = await openMap(page);
  await take.click();
  await expect(map).toHaveCount(0);
  await idle(page);
  const png = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 80, height: 80 });
    canvas.getContext("2d")?.fillRect(20, 10, 30, 20);
    return canvas.toDataURL().split(",")[1];
  });
  const save = async () => {
    const download = page.waitForEvent("download");
    await page.locator("#store").click();
    return readFileSync(await (await download).path());
  };
  const depth = async () => (await projectFile("test").read(new Uint8Array(await save()))).depth;
  await page.locator("[data-step=relief]").click();
  const measured = await depth();
  await chosenBy(page, () => page.getByRole("button", { name: "Use a depth map…" }).click(), {
    ...{ name: "own.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") },
  });
  await idle(page);
  const own = await depth();
  expect(own).not.toEqual(measured);
  const file = await save();
  await page.locator("#reset").click();
  await idle(page);
  expect(await depth()).toEqual(measured);
  // A file knows only the heights that are in it.
  await chosenBy(page, () => page.locator("#open").click(), {
    ...{ name: "own.sculptix", mimeType: "", buffer: file },
  });
  await idle(page);
  await page.locator("#reset").click();
  await idle(page);
  expect(await depth()).toEqual(own);
  // A lithophane takes its heights from the colours, and the row says so.
  const row = page.getByRole("radiogroup", { name: "Depth from" });
  await expect(row.getByRole("radio", { name: "Map" })).toBeEnabled();
  await page.locator("[data-step=colours]").click();
  await page.locator(".styles button", { hasText: "Lithophane" }).click();
  await page.locator("[data-step=relief]").click();
  await expect(row.getByRole("radio", { name: "Map" })).toBeDisabled();
  expect(errors).toEqual([]);
});

test("after a map that is a lithophane, the next picture is as thick as its kind", async ({
  page,
}) => {
  const { errors } = await open(page);
  const { map, take } = await openMap(page);
  await take.click();
  await expect(map).toHaveCount(0);
  await idle(page);
  const openFile = async (name: string, buffer: Buffer) => {
    await chosenBy(page, () => page.locator("#open").click(), { name, mimeType: "", buffer });
    await expect(page.locator("#name")).toHaveValue(name.replace(/\..*/, ""));
    await idle(page);
  };
  const png = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 80, height: 40 });
    canvas.getContext("2d")?.fillRect(20, 10, 30, 20);
    return canvas.toDataURL().split(",")[1];
  });
  const thick = async () => {
    await page.locator("[data-step=object]").click();
    const field = (name: string) => page.getByRole("textbox", { name }).inputValue();
    return [await field("Thickness of the base"), await field("Depth of the relief")];
  };
  await page.locator("[data-step=colours]").click();
  await page.locator(".styles button", { hasText: "Lithophane" }).click();
  await idle(page);
  // Larger, it is no thicker: light has to come through.
  await page.locator("[data-step=object]").click();
  await page.getByRole("textbox", { name: "Width" }).fill("720");
  await page.getByRole("textbox", { name: "Width" }).press("Enter");
  await idle(page);
  await page.locator("#name").fill("sea");
  const download = page.waitForEvent("download");
  await page.locator("#store").click();
  const path = await (await download).path();
  await openFile("box.png", Buffer.from(png, "base64"));
  expect(await thick()).toEqual(["0.8", "2.4"]);
  // Nobody has chosen it for the next one: that is as usual again.
  await page.locator("#reset").click();
  await openFile("sea.sculptix", readFileSync(path));
  await openFile("box.png", Buffer.from(png, "base64"));
  expect(await thick()).toEqual(["2", "7"]);
  expect(errors).toEqual([]);
});

test("a country is shown as large as it is", async ({ page }) => {
  await open(page);
  const { map, field } = await openMap(page);
  await field.fill("Largeland");
  await field.press("Enter");
  await map.locator(".places button").first().click();
  // 8° from north to south are 890 km.
  await expect(map.locator("output")).toContainText(/^9[78]\d\skm/);
});

/** The heights of a saved project say nothing of its houses, so this reads them. */
async function savedDesign(page: Page): Promise<{
  houses: { roof: string }[];
  marks: { side: string; text: string }[];
  map: { show: { roofs: boolean } } | null;
}> {
  const download = page.waitForEvent("download");
  await page.locator("#store").click();
  const files = await unzip(new Uint8Array(readFileSync(await (await download).path())));
  for (const [name, bytes] of files) {
    if (!name.endsWith(".json")) continue;
    const said = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    if (said.design) return said.design as never;
  }
  throw new Error(`no design in ${[...files.keys()].join()}`);
}

test("roofs come from a service of their own, and only if they are wanted", async ({ page }) => {
  const { asked, errors } = await open(page);
  const { map, take } = await openMap(page);
  const button = map.getByRole("button", { name: "Roof shapes" });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await take.click();
  await expect(map).toHaveCount(0);
  await idle(page);
  const plain = await savedDesign(page);
  expect(plain.houses.length).toBeGreaterThan(0);
  expect(plain.houses.every((one) => one.roof === "flat")).toBe(true);
  expect(asked.some((u) => u.includes("overpass"))).toBe(false);
  // The finer heights were asked for first, and the others stood in.
  expect(asked.some((u) => u.endsWith(".webp"))).toBe(true);
  await openMap(page);
  // Without houses there are no roofs, and the button says why.
  const buildings = map.getByRole("button", { name: "Buildings" });
  await buildings.click();
  await expect(button).toHaveAttribute("title", "Roof shapes: Switch on “Buildings” first.");
  await buildings.click();
  await button.click();
  await take.click();
  await expect(map).toHaveCount(0);
  await idle(page);
  const { houses, map: kept } = await savedDesign(page);
  expect(houses.map((one) => one.roof)).toEqual(["gabled"]);
  expect(kept?.show.roofs).toBe(true);
  // Farther away they would be too many.
  await openMap(page);
  for (let i = 0; i < 2; i++) await map.getByRole("button", { name: "Zoom out" }).click();
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toHaveAttribute("title", /^Roof shapes: Only for a piece of up to 4\skm\.$/);
  expect(errors).toEqual([]);
});

test("without the roofs the houses are as before, and the page says so", async ({ page }) => {
  await open(page);
  const { map, take } = await openMap(page);
  const toast = page.locator("#toast");
  await map.getByRole("button", { name: "Roof shapes" }).click();
  fail = true;
  try {
    await take.click();
    await expect(map).toHaveCount(0);
    await expect(toast).toContainText("The roof shapes could not be loaded");
    await idle(page);
    expect((await savedDesign(page)).houses.length).toBeGreaterThan(0);
    // From so near it is not to scale, which is said as well and not instead.
    await openMap(page);
    for (let i = 0; i < 3; i++) await map.getByRole("button", { name: "Zoom in" }).click();
    await take.click();
    await expect(map).toHaveCount(0);
    await expect(toast).toHaveText(/The roof shapes could not .* The heights are .* to scale/);
  } finally {
    fail = false;
  }
});

test("a route can have its facts written on the map", async ({ page }) => {
  const { errors } = await open(page);
  const { map, take } = await openMap(page);
  const title = map.getByRole("button", { name: "Title with the facts of the route" });
  await expect(title).toBeHidden();
  const kml = `<kml><Placemark><name>Old road</name><LineString><coordinates>
    10,50,100 10.03,50.02,300 10.05,50.01,200</coordinates></LineString></Placemark></kml>`;
  await chosenBy(
    page,
    () => map.getByRole("button", { name: "Route from a GPX or KML file…" }).click(),
    { name: "way.kml", mimeType: "", buffer: Buffer.from(kml) },
  );
  await expect(title).toHaveAttribute("aria-disabled", "false");
  await title.click();
  await expect(title).toHaveAttribute("aria-pressed", "true");
  await take.click();
  await expect(map).toHaveCount(0);
  await idle(page);
  const { marks } = await savedDesign(page);
  expect(marks.map((m) => m.side)).toEqual(["front"]);
  // It belongs to the map as it was made: a reset leaves it, and brings it back.
  const reset = page.locator("#reset");
  await reset.click();
  expect((await savedDesign(page)).marks).toEqual(marks);
  await page.locator("[data-step=object]").click();
  await page.locator(".marks button").first().click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  expect((await savedDesign(page)).marks).toEqual([]);
  await reset.click();
  expect((await savedDesign(page)).marks).toEqual(marks);
  // Opened again, the map still knows it; a ball has no place for it.
  await openMap(page);
  await expect(title).toHaveAttribute("aria-pressed", "true");
  await map.getByRole("button", { name: "How the world is laid flat" }).click();
  await map.locator(".ways button").filter({ hasText: "Ball" }).click();
  await expect(title).toHaveAttribute("aria-disabled", "true");
  await expect(title).toHaveAttribute("title", /no flat side/);
  expect(marks[0].text).toMatch(/^Old road\n\d\.\d (km|mi) {2}\+\d+ (m|ft)$/);
  expect(errors).toEqual([]);
});

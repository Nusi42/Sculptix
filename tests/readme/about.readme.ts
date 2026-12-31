// The picture in the about box: the snail in colours and a frame, as the page's own 3D view shows it.
import { test } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { visitedBefore } from "../visit.ts";

test("about", async ({ page }) => {
  await page.setViewportSize({ width: 1372, height: 747 });
  await visitedBefore(page);
  await page.goto(pathToFileURL("dist/site/index.html").href);
  await page.locator("[data-step=print]").click();
  await page.locator("#grams tr").waitFor();
  await page.locator("[data-step=colours]").click();
  await page.locator(".styles button").filter({ hasText: "Coloured areas" }).click();
  await page.locator("[data-step=object]").click();
  await page.getByRole("radio", { name: "Round", exact: true }).click();
  await page.locator("[data-step=print]").click();
  await page.locator("#grams").getByText("Terracotta").waitFor();
  await page.waitForTimeout(4000);
  await page.getByRole("button", { name: "Object", exact: true }).click();
  await page.waitForTimeout(1500);
  await page.addStyleTag({
    content: "#stage > :not(#view), #stage > :not(#view) * { visibility: hidden }",
  });
  const box = await page.locator("#view").boundingBox();
  if (!box) throw new Error("no view");
  const height = Math.min(box.height, box.width * 0.7);
  const clip = { x: box.x, y: box.y + (box.height - height) / 2, width: box.width, height };
  await page.screenshot({ path: "docs/media/about.png", clip });
});

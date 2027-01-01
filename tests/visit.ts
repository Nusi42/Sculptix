// How most tests find the page: used before, and with solids shown plainly.
import type { Page } from "@playwright/test";
import { plainly } from "../kit/testing/graphics.ts";

/** Without the hint of a first visit, and in mm wherever the test runs. */
export const visitedBefore = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    localStorage.setItem("Sculptix.welcome", "seen");
    if (localStorage.getItem("Sculptix.unit") === null) localStorage.setItem("Sculptix.unit", "mm");
  });

export async function asUsual(page: Page): Promise<void> {
  await visitedBefore(page);
  await plainly(page, "Sculptix.plain");
}

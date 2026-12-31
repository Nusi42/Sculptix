// How most tests find the page: used before, and with solids shown plainly.
import type { Page } from "@playwright/test";
import { plainly } from "../kit/testing/graphics.ts";

/** Without the hint of a first visit. */
export const visitedBefore = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    localStorage.setItem("Sculptix.welcome", "seen");
  });

export async function asUsual(page: Page): Promise<void> {
  await visitedBefore(page);
  await plainly(page, "Sculptix.plain");
}

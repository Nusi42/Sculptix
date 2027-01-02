// For a program's page tests.
import type { Locator, Page } from "@playwright/test";

/** Takes the graphics card away from a canvas and gives it back. */
export const loseGraphics = (view: Locator): Promise<void> =>
  view.evaluate(async (canvas) => {
    const card =
      canvas instanceof HTMLCanvasElement &&
      canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!card) throw new Error("no canvas with WebGL 2");
    const back = new Promise((done) => {
      canvas.addEventListener("webglcontextrestored", done, { once: true });
    });
    card.loseContext();
    await new Promise((done) => {
      setTimeout(done, 50);
    });
    card.restoreContext();
    await back;
  });

/**
 * Shows solids plainly from the start, unless the page is told otherwise. Tests run many
 * pages at once without a graphics card: there the look of a print takes seconds.
 * `storedAs` is the name `lookButtons` keeps the choice under.
 */
export const plainly = (page: Page, storedAs: string): Promise<void> =>
  unlessChosen(page, storedAs, "true");

/** Has no light on from the start, unless the page is told otherwise, for the same reason. */
export const unlit = (page: Page, storedAs: string): Promise<void> =>
  unlessChosen(page, storedAs, "false");

const unlessChosen = async (page: Page, storedAs: string, value: string): Promise<void> => {
  await page.addInitScript(
    ([name, value]) => {
      if (localStorage.getItem(name) === null) localStorage.setItem(name, value);
    },
    [storedAs, value] as const,
  );
};

/** What a view of solids shows, once it is as good as it gets, without the buttons over it. */
export async function seenIn(view: Locator): Promise<Buffer> {
  await view.and(view.page().locator('[data-drawn="true"]')).waitFor({ timeout: 30_000 });
  return view.screenshot({ style: ".looks { visibility: hidden }" });
}

/** Fails the test when the graphics card refuses to draw something: nothing else says so. */
export function drawsAll(page: Page): void {
  page.on("console", (m) => {
    if (/GL_INVALID|WebGL: INVALID/.test(m.text())) throw new Error(m.text());
  });
}

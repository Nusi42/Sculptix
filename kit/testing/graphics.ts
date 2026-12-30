// For a program's page tests.
import type { Page } from "@playwright/test";

/** Takes the graphics card away from the first canvas of the page and gives it back. */
export const loseGraphics = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    const canvas = document.querySelector("canvas");
    const card = canvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!canvas || !card) throw new Error("no canvas with WebGL 2");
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

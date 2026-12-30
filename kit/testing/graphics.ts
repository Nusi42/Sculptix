// For a program's page tests.
import type { Locator } from "@playwright/test";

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

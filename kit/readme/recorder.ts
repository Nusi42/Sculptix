// Records the page as an animation, with a drawn mouse pointer that glides to what it uses next.
// The pointer belongs to the recording, never to the page.
import { mkdirSync, writeFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { decodePng, encodeGif, wipe, type Frame } from "./gif.ts";

const HOLD = 900;
interface Point {
  x: number;
  y: number;
}
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

interface Look {
  /** A selector that finds something once the page has computed and drawn everything. */
  ready: string;
  /** How long the page may take to begin after it was asked; then only longer shots wait for it. */
  begins?: number;
  /** The middle of the 3D view, from the left. */
  view: number;
}

export class Recorder {
  private readonly frames: Frame[] = [];
  private at: Point = { x: 860, y: 560 };

  private readonly page: Page;
  private readonly look: Look;

  constructor(page: Page, look: Look) {
    this.page = page;
    this.look = look;
  }

  async start(hold = HOLD): Promise<void> {
    await this.page.evaluate(() => {
      const box = document.createElement("div");
      box.id = "pointer";
      box.style.cssText = "position:fixed;z-index:9999;pointer-events:none;left:0;top:0";
      box.innerHTML =
        '<svg width="60" height="60" viewBox="-30 -30 60 60" style="position:absolute;left:-30px;top:-30px">' +
        '<circle r="16" fill="#ffaa0066" stroke="#ff8c00" stroke-width="2" visibility="hidden"/>' +
        '<path d="M0 0V19L5 14.5 8.5 22 12 20.5 8.5 13H15Z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>' +
        '<b style="position:absolute;left:22px;top:-14px;padding:3px 10px;border-radius:6px;white-space:nowrap;background:#17191d;color:#fff" hidden></b>';
      document.body.append(box);
    });
    await this.place(this.at, false);
    await this.shot(hold);
  }

  private async place(to: Point, pressed: boolean): Promise<void> {
    this.at = to;
    await this.page.evaluate(
      ({ to, pressed }) => {
        const box = document.getElementById("pointer");
        if (!box) return;
        box.style.transform = `translate(${to.x}px,${to.y}px)`;
        box.querySelector("circle")?.setAttribute("visibility", pressed ? "visible" : "hidden");
      },
      { to, pressed },
    );
  }

  /** Waits until the page has drawn, and with `work` until it has computed what it was asked for. */
  private async settle(work: boolean): Promise<void> {
    const { ready, begins } = this.look;
    if (work || begins === undefined) {
      if (begins !== undefined) await this.page.waitForTimeout(begins);
      await this.page.locator(ready).first().waitFor({ state: "attached", timeout: 60_000 });
    }
    const frames = () =>
      this.page.evaluate(
        () =>
          new Promise<void>((done) => {
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                done();
              });
            });
          }),
      );
    await frames();
    // Every shot of a 3D view is as good as it gets, or its shadows would flicker.
    await this.page.waitForFunction(
      () =>
        ![...document.querySelectorAll('canvas[data-drawn="false"]')].some((c) =>
          c.checkVisibility(),
        ),
      undefined,
      { timeout: 60_000 },
    );
    await frames();
  }

  /** The page as it is now. */
  async shot(delay = HOLD): Promise<void> {
    await this.settle(delay >= 300);
    this.frames.push({ image: decodePng(await this.page.screenshot()), delay });
  }

  private async glide(to: Point, steps: number, pressed = false): Promise<void> {
    const from = this.at;
    for (let i = 1; i <= steps; i++) {
      const t = ease(i / steps);
      const point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      await this.place(point, pressed);
      await this.page.mouse.move(point.x, point.y);
      await this.shot(pressed ? 60 : 30);
    }
  }

  async moveTo(target: Locator): Promise<void> {
    // The settings scroll in one step, with room around what is used; its groups open first.
    await target.evaluate((e) => {
      for (let up = e.closest("details"); up; up = up.parentElement?.closest("details") ?? null)
        up.open = true;
      const { top, bottom } = e.getBoundingClientRect();
      if (top < 60 || bottom > innerHeight - 40) e.scrollIntoView({ block: "center" });
    });
    const box = await target.boundingBox();
    if (!box) throw new Error("the target is not visible");
    await this.glide({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, 7);
  }

  async click(target: Locator, hold = HOLD): Promise<void> {
    await this.moveTo(target);
    await this.place(this.at, true);
    await this.shot(120);
    await this.page.mouse.down();
    await this.page.mouse.up();
    await this.place(this.at, false);
    await this.shot(hold);
  }

  /** Chooses by its words, from a list or from a few side by side. */
  async choose(target: Locator, label: string, hold = HOLD): Promise<void> {
    if ((await target.getAttribute("role")) === "radiogroup") {
      await this.click(target.getByRole("radio", { name: label, exact: true }), hold);
      return;
    }
    await this.moveTo(target);
    await this.place(this.at, true);
    await this.shot(120);
    await target.selectOption({ label });
    // The choice may add rows above: the pointer stays on the list.
    const box = await target.boundingBox();
    const on = box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : this.at;
    await this.place(on, false);
    // Some lists go back to "Choose…" at once: the choice is written beside the pointer.
    await this.say(label);
    await this.shot(hold);
    await this.say("");
  }

  private async say(text: string): Promise<void> {
    await this.page.evaluate((text) => {
      const note = document.querySelector<HTMLElement>("#pointer b");
      if (!note) return;
      note.textContent = text;
      note.hidden = text === "";
    }, text);
  }

  /** Types into a field, one character per frame, and presses Enter. */
  async type(target: Locator, text: string, hold = HOLD): Promise<void> {
    // A field that a button has just opened is ready, with its old value selected.
    if (!(await target.evaluate((e) => e === document.activeElement)))
      await this.click(target, 200);
    await target.selectText();
    for (const letter of text) {
      await this.page.keyboard.type(letter);
      await this.shot(70);
    }
    await this.page.keyboard.press("Enter");
    await this.shot(hold);
  }

  /** Drags the handle of a slider to a value. */
  async slide(target: Locator, to: number, hold = HOLD): Promise<void> {
    await this.moveTo(target);
    const box = await target.boundingBox();
    if (!box) throw new Error("the slider is not visible");
    const [low, high, now] = await target.evaluate((e: HTMLInputElement) => [
      Number(e.min),
      Number(e.max),
      Number(e.value),
    ]);
    // The middle of the handle stays half of it away from the ends.
    const at = (v: number) => ({
      x: box.x + 7 + ((v - low) / (high - low)) * (box.width - 14),
      y: box.y + box.height / 2,
    });
    await this.drag(at(now), at(to), 6, hold);
  }

  /** Drags from one point to another. */
  async drag(from: Point, to: Point, steps: number, hold = HOLD): Promise<void> {
    await this.glide(from, 6);
    await this.place(from, true);
    await this.page.mouse.down();
    await this.glide(to, steps, true);
    await this.page.mouse.up();
    await this.place(to, false);
    await this.shot(hold);
  }

  /** Turns the 3D view by dragging across it. */
  async turn(dx: number, dy = 0, steps = 12, hold = HOLD): Promise<void> {
    const from = { x: this.look.view - dx / 2, y: 380 - dy / 2 };
    await this.drag(from, { x: from.x + dx, y: from.y + dy }, steps, hold);
  }

  /** Ends the animation with a wipe back to its first frame, so that it loops without a jump. */
  save(name: string): void {
    const first = this.frames[0];
    const last = this.frames.at(-1);
    if (!first || !last) throw new Error("nothing was recorded");
    for (const p of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9])
      this.frames.push({ image: wipe(last.image, first.image, p), delay: 40 });
    const gif = encodeGif(this.frames);
    mkdirSync("docs/media", { recursive: true });
    writeFileSync(`docs/media/${name}.gif`, gif);
    console.log(`docs/media/${name}.gif: ${this.frames.length} frames, ${gif.length >> 10} KiB`);
  }
}

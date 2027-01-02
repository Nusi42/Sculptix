// Drives a `Studio`: draws a picture at once, and better ones for as long as the view rests.
import { fitted } from "./meshes.ts";
import { Studio, type Scene } from "./studio.ts";

export class Pictures {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly scene: (width: number, height: number) => Scene;
  private studio: Studio;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Counts what was begun, so a picture of an older view is given up. */
  private begun = 0;

  /**
   * `scene` says what is shown, for each picture anew. The canvas has `data-drawn="true"`
   * once its picture is as good as it gets, see `seenIn` for page tests.
   */
  constructor(
    canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    scene: (width: number, height: number) => Scene,
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.scene = scene;
    this.studio = new Studio(gl);
  }

  /** See `Studio`. */
  get lightFault(): string | undefined {
    return this.studio.lightFault;
  }

  /** Makes all anew after the graphics card was away, see `survivesLoss`. */
  renew(): void {
    this.stop();
    this.studio = new Studio(this.gl);
  }

  /** Draws at once: call it in a frame. `quiet` is for a small change, such as another colour. */
  begin(quiet: boolean): void {
    this.stop();
    this.canvas.dataset.drawn = "false";
    this.studio.begin(quiet);
    this.next(this.begun);
  }

  /** Gives up what is being drawn, before the canvas is used in another way. */
  stop(): void {
    clearTimeout(this.timer);
    this.begun++;
  }

  private next(begun: number): void {
    const size = fitted(this.canvas);
    if (!size || this.gl.isContextLost()) return;
    const from = performance.now();
    this.studio.draw(this.scene(...size), ...size);
    requestAnimationFrame(() => {
      if (begun !== this.begun) return;
      this.studio.took(performance.now() - from);
      const { wait } = this.studio;
      if (wait === undefined) this.canvas.dataset.drawn = "true";
      else if (wait === 0) this.next(begun);
      else
        this.timer = setTimeout(() => {
          this.next(begun);
        }, wait);
    });
  }
}

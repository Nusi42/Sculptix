// The tools that work on the relief in the 3D view: selecting, sculpting, turning.
import { gestures, type Stroke as Held } from "../kit/view/gestures.ts";
import {
  boxMask,
  combined,
  dabMask,
  grown,
  lassoMask,
  nearer,
  sharpMask,
  tidied,
  wand,
  type How,
} from "../engine/select.ts";
import { BRUSHES, dab, ramp, type Brush, type Stroke } from "../engine/sculpt.ts";
import { MOST } from "../engine/relief.ts";
import { brightness, clamp, grid, type Grid, type Pixels } from "../engine/raster.ts";
import { lookAt, selectAt } from "./ai.ts";
import { h, svg } from "../kit/ui/dom.ts";
import { does, type IconName } from "./icons.ts";
import { t } from "./lang.ts";
import { fromColoursSays } from "./phrases.ts";
import { change, design, isOpen, work, type Work } from "./state.ts";
import type { View } from "./view.ts";
import { covered } from "../kit/ui/page.ts";
import { oneStop } from "../kit/ui/onestop.ts";
import { sizes, unit } from "./units.ts";

type Selecting = "box" | "ellipse" | "lasso" | "pick" | "wand" | "near" | "select";
export type Tool = "move" | "crop" | Selecting | Brush | "ramp";
const SELECTING: readonly Tool[] = ["box", "ellipse", "lasso", "pick", "wand", "near", "select"];
const selects = (tool: Tool): tool is Selecting => SELECTING.includes(tool);
type Place = { x: number; y: number };

const isBrush = (tool: Tool): tool is Brush => (BRUSHES as readonly string[]).includes(tool);

interface Info {
  tool: Tool;
  /** Which key takes it; with Shift when it is a capital. */
  key: string;
  name: string;
  help: string;
  /** What the keys do meanwhile. */
  keys?: string;
  /** Said to a finger in place of `help`. */
  touch?: string;
}
/** What is said of those that are drawn from corner to corner. */
const DRAGGED = () => ({
  help: t("Drag from corner to corner."),
  keys: t(
    "Shift adds, Alt takes away, both keep the overlap; Shift during the drag makes all sides alike.",
  ),
});
const TOOLS = (): Info[][] => [
  [
    {
      tool: "move",
      key: "v",
      name: t("Turn the view"),
      help: t(
        "Drag to turn, right-drag to move, scroll to zoom. With any other tool, Ctrl with a drag turns.",
      ),
      touch: t("Drag to turn; two fingers move and zoom."),
    },
    {
      tool: "crop",
      key: "c",
      name: t("Crop"),
      help: t("Drag the frame or its handles."),
      keys: t("Enter crops, Escape leaves it as it was."),
    },
  ],
  [
    {
      tool: "box",
      key: "m",
      name: t("Rectangle"),
      ...DRAGGED(),
    },
    {
      tool: "ellipse",
      key: "M",
      name: t("Oval"),
      ...DRAGGED(),
    },
    {
      tool: "lasso",
      key: "l",
      name: t("Lasso"),
      help: t("Draw around it, or click corner after corner: Enter or a double click closes it."),
    },
    {
      tool: "pick",
      key: "p",
      name: t("Pick a thing"),
      help: t("Click a thing: the AI finds its outline. Click there again for more of it."),
      keys: t("Shift adds, Alt takes away."),
    },
    {
      tool: "wand",
      key: "w",
      name: t("Pick a colour"),
      help: t("Click a colour: what hangs together with it is selected."),
      keys: t("Shift adds, Alt takes away."),
    },
    {
      tool: "near",
      key: "n",
      name: t("Pick by depth"),
      help: t("Click something: all of it that is as near or nearer is selected."),
      keys: t("Shift adds, Alt takes away."),
    },
    {
      tool: "select",
      key: "s",
      name: t("Paint a selection"),
      help: t("Paint over what you want to select."),
      keys: t("Alt takes away."),
    },
  ],
  [
    {
      tool: "raise",
      key: "b",
      name: t("Raise"),
      help: t("Paint to raise the relief."),
      keys: t("Alt lowers it, Shift smooths."),
    },
    {
      tool: "lower",
      key: "d",
      name: t("Lower"),
      help: t("Paint to lower the relief."),
      keys: t("Alt raises it, Shift smooths."),
    },
    { tool: "smooth", key: "k", name: t("Smooth"), help: t("Paint to smooth the relief.") },
    {
      tool: "flatten",
      key: "f",
      name: t("Flatten"),
      help: t("Paint to bring all to the height where you begin."),
    },
    { tool: "sharpen", key: "j", name: t("Sharpen"), help: t("Paint to bring out what is there.") },
    {
      tool: "restore",
      key: "e",
      name: t("Restore"),
      help: t("Paint to take back what you sculpted."),
    },
    {
      tool: "ramp",
      key: "t",
      name: t("Tilt"),
      help: t("Drag a line: the relief rises along it."),
      keys: t("Alt lets it fall. It works on the selection."),
    },
  ],
];
export const shownKey = (key: string) => (/[A-Z]/.test(key) ? `Shift+${key}` : key.toUpperCase());

/** Whether somebody writes there, so that letters are no shortcuts. */
export const isWriting = (at: EventTarget | null): boolean =>
  at instanceof HTMLElement &&
  at.closest(
    "textarea,select,dialog,input:not([type=range],[type=checkbox],[type=radio],[type=color])",
  ) !== null;

export interface Host {
  view: View;
  /** The relief below the sculpting, 0 to 1; undefined until it is known. */
  shape: () => Grid | undefined;
  /** The base in mm, as it is printed. */
  ground: () => number;
  /** Whether the relief can be sculpted in this way of printing. */
  sculpts: () => boolean;
  selected: () => void;
  /** The hand is no longer at work. */
  rests: () => void;
  /** Shows the heights as they were before a stroke that is dropped. */
  restore: () => void;
  busy: (text: string) => () => void;
  toast: (text: string) => void;
  /** Says for a moment what was chosen, where a finger has no tooltip to read. */
  explain: (name: string, help: string) => void;
  toLayer: (which: "new" | "current") => void;
  /** Goes to where the picture can be cropped, with this tool in hand. */
  toCrop: () => void;
  /** The settings of the layer at a point of the picture are shown. */
  chooseLayerAt: (index: number) => void;
  /** The frame is put over the picture or taken away. */
  cropping: (on: boolean) => HTMLElement[];
}

/** What is being drawn before it is selected. */
type Draft =
  | {
      kind: "box" | "ellipse";
      from: Place;
      to: Place;
      how: How;
      /** Shift and Alt mean something else once they were let go. */
      free: { shift: boolean; alt: boolean };
      even: boolean;
      middle: boolean;
    }
  | { kind: "lasso"; points: Place[]; next: Place | undefined; how: How; far: number };

const HOWS = (): [How, IconName, string][] => [
  ["new", "selNew", t("New")],
  ["add", "selAdd", t("Add")],
  ["remove", "selCut", t("Take away")],
  ["cross", "selCross", t("Overlap")],
];

export class Tools {
  tool: Tool = "move";
  selection: Uint8Array | undefined;
  /** 1 to 100. */
  size = 18;
  strength = 0.5;
  tolerance = 0.3;
  how: How = "new";
  touching = true;
  symmetric = false;
  private atWork = false;
  /** The work that the hand began with. */
  private began: Work | undefined;
  private readonly host: Host;
  private readonly buttons = new Map<Tool, HTMLButtonElement>();
  private readonly sets = TOOLS();
  readonly infos = this.sets.flat();
  private draft: Draft | undefined;
  /** The last click of a picking tool, to do it again in another way. */
  private clicked:
    { tool: Tool; at: Place; before: Uint8Array | undefined; how: How; times: number } | undefined;
  /** What the AI was asked last, as long as nothing else was selected since. */
  private asked: Tools["clicked"];
  /** Shown for a moment in place of the selection. */
  private flashed: Uint8Array | undefined;
  private flashing: ReturnType<typeof setTimeout> | undefined;
  private offered: "picture" | "relief" | "colours" | "none" = "picture";
  private space = false;
  private moving = false;
  private turning = false;
  private press = 1;
  readonly bar = h("div", { id: "tools", role: "toolbar", "aria-label": t("Tools") });
  readonly options = h("div", { id: "options" });
  readonly hint = h("p", { id: "hint" });
  private readonly lines = [svg("path"), svg("path", { class: "ants" })];
  private readonly measure = svg("text");
  readonly sketch = svg("svg", { id: "sketch" }, ...this.lines, this.measure);
  private live: { edit: Float32Array; heights: Grid; stroke: Stroke; mirror: Stroke } | undefined;
  private line: [number, number, number, number] | undefined;
  private lastAt: { x: number; y: number } | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;

  /** Whether the hand is at work: then nothing else changes the heights. */
  get working(): boolean {
    return this.atWork;
  }
  private set working(is: boolean) {
    const rests = this.atWork && !is;
    this.atWork = is;
    this.began = is ? work() : undefined;
    if (rests) this.host.rests();
  }

  /** Something changed: what was begun on another picture, or on other sculpting, is dropped. */
  follow(): void {
    const now = work();
    const { began } = this;
    if (now.picture !== this.seen) {
      this.seen = now.picture;
      this.clicked = undefined;
      this.unpainted = undefined;
      if (this.draft || this.working) this.drop();
    } else if (began && now.edit !== began.edit) this.drop();
  }
  private seen: Pixels | undefined;

  constructor(host: Host) {
    this.host = host;
    for (const set of this.sets)
      this.bar.append(
        h(
          "div",
          {},
          ...set.map((info) => {
            const b = does(
              info.tool satisfies IconName,
              info.name,
              () => {
                this.choose(info.tool);
                this.explain();
              },
              { "data-tool": info.tool },
              shownKey(info.key),
            );
            this.buttons.set(info.tool, b);
            return b;
          }),
        ),
      );
    oneStop(this.bar, "button");
    // After a click, Space moves the view and does not press the button again.
    for (const box of [this.bar, this.options])
      box.addEventListener("click", (e) => {
        if (e.detail > 0 && e.target instanceof Element && e.target.closest("button"))
          this.takeFocus();
      });
    this.listen();
    this.choose("move");
  }

  choose(tool: Tool): void {
    if (this.tool === "crop" && tool !== "crop") this.host.cropping(false);
    // The AI needs a while to look at the picture: it may begin.
    if (tool === "pick") lookAt(work().picture);
    this.drop();
    this.clicked = undefined;
    this.tool = tool;
    for (const [one, b] of this.buttons) b.setAttribute("aria-pressed", String(one === tool));
    this.showHint();
    this.host.view.canvas.dataset.hand = tool;
    this.host.view.brush = [0, 0, 0];
    this.host.view.draw();
    this.showOptions();
    // So that Enter crops, whatever was pressed before.
    if (tool === "crop") this.takeFocus();
  }

  /** With several layers, those of the relief are chosen by a click on them, too. */
  private get choosesLayers(): boolean {
    return (
      this.offered === "relief" &&
      this.tool === "move" &&
      isOpen() &&
      design().layers.length > 1 &&
      this.host.view.mode === "relief"
    );
  }
  /** What the tool in hand is for; also after the layers or the step changed. */
  showHint(): void {
    const info = this.infos.find((i) => i.tool === this.tool);
    const click = this.choosesLayers && t("Click a part of the relief to choose its layer.");
    this.hint.textContent = this.hint.title = [click, info?.help, info?.keys]
      .filter(Boolean)
      .join(" ");
  }
  /** On a phone, where there is no tooltip, the name of the tool in hand and what it does. */
  private explain(): void {
    const info = this.infos.find((i) => i.tool === this.tool);
    if (!info) return;
    const click = this.choosesLayers ? t("Click a part of the relief to choose its layer.") : "";
    this.host.explain(info.name, [info.touch ?? info.help, click].filter(Boolean).join(" "));
  }

  /** The view gets the keys, without a ring around it. */
  private takeFocus(): void {
    const { canvas } = this.host.view;
    canvas.classList.add("quiet");
    canvas.focus({ preventScroll: true });
  }

  /** Only what is of use in this step of the work. */
  offer(tools: "picture" | "relief" | "colours" | "none"): void {
    this.offered = tools;
    const has = (tool: Tool) =>
      tool === "move" ||
      (tool === "crop" ? tools === "picture" : selects(tool) || tools === "relief");
    for (const [tool, b] of this.buttons) b.hidden = tools === "none" || !has(tool);
    for (const set of this.bar.children)
      (set as HTMLElement).hidden = [...set.children].every((b) => (b as HTMLElement).hidden);
    if (!has(this.tool) || tools === "none") this.choose("move");
  }

  /** What the tool in hand can be set to, and what can be done with the selection. */
  showOptions(): void {
    const { tool } = this;
    if (tool === "crop") {
      this.options.replaceChildren(...this.host.cropping(true));
      return;
    }
    const slider = (label: string, get: number, put: (v: number) => void) => {
      const input = h("input", { type: "range", min: 1, max: 100, value: Math.round(get) });
      const value = h("output", {}, input.value);
      input.addEventListener("input", () => {
        value.textContent = input.value;
        put(Number(input.value));
      });
      return h("label", { title: label }, h("span", {}, label), input, value);
    };
    const toggle = (glyph: IconName, name: string, on: boolean, put: (on: boolean) => void) =>
      does(
        glyph,
        name,
        () => {
          put(!on);
          this.showOptions();
        },
        { "aria-pressed": String(on) },
      );
    const parts: HTMLElement[] = [];
    if (selects(tool))
      parts.push(
        h(
          "span",
          { class: "choice", role: "group", "aria-label": t("The selection") },
          ...HOWS().map(([how, glyph, name]) =>
            does(
              glyph,
              name,
              () => {
                this.how = how;
                this.showOptions();
              },
              { "aria-pressed": String(this.how === how) },
            ),
          ),
        ),
      );
    if (isBrush(tool) || tool === "select")
      parts.push(
        slider(t("Size"), this.size, (v) => {
          this.size = v;
          this.showSize();
        }),
      );
    if (isBrush(tool) || tool === "ramp")
      parts.push(
        slider(t("Strength"), this.strength * 100, (v) => {
          this.strength = v / 100;
        }),
      );
    if (tool === "wand" || tool === "near")
      parts.push(
        slider(t("Tolerance"), this.tolerance * 100, (v) => {
          this.tolerance = v / 100;
          this.again();
        }),
      );
    if (tool === "wand")
      parts.push(
        toggle("touching", t("Only what hangs together"), this.touching, (on) => {
          this.touching = on;
          this.again();
        }),
      );
    if (isBrush(tool))
      parts.push(
        toggle("symmetry", t("Both sides alike"), this.symmetric, (on) => {
          this.symmetric = on;
        }),
      );
    if (selects(tool) || this.selection) parts.push(...this.withSelection());
    this.options.replaceChildren(...parts);
    for (const group of this.options.querySelectorAll<HTMLElement>(".choice, .bar"))
      oneStop(group, "button");
  }

  private withSelection(): HTMLElement[] {
    const off = { disabled: this.selection === undefined, "data-needs": "selection" };
    const change = (f: (mask: Uint8Array, width: number) => Uint8Array) => () => {
      // The tolerance may have changed it since.
      if (this.selection) this.select(f(this.selection, work().picture.width));
    };
    const layerNew = does(
      "layerNew",
      t("New layer"),
      () => {
        this.host.toLayer("new");
      },
      { class: "square main stays", id: "to-layer", ...off },
      "Ctrl+J",
    );
    layerNew.append(h("span", {}, t("New layer")));
    return [
      h(
        "span",
        { class: "bar" },
        does("all", t("Select everything"), this.all, {}, "Ctrl+A"),
        does("none", t("Select nothing"), this.none, off, "Ctrl+D"),
        does(
          "invert",
          t("Invert"),
          change((m) => m.map((v) => 1 - v)),
          off,
          "I",
        ),
        does(
          "smaller",
          t("Smaller"),
          change((m, w) => grown(m, w, -this.reach())),
          off,
          "{",
        ),
        does(
          "larger",
          t("Larger"),
          change((m, w) => grown(m, w, this.reach())),
          off,
          "}",
        ),
        does("tidy", t("Fill holes, drop specks"), change(tidied), off),
      ),
      h("span", { class: "gap" }),
      h(
        "span",
        { class: "bar" },
        does("crop", t("Crop to the selection"), this.host.toCrop, off, "C"),
        does(
          "layerInto",
          t("Add it to this layer"),
          () => {
            this.host.toLayer("current");
          },
          off,
        ),
      ),
      layerNew,
    ];
  }

  private reach(): number {
    const { width, height } = work().picture;
    return Math.max(1, Math.max(width, height) / 350);
  }
  readonly none = (): void => {
    this.select(undefined);
  };
  readonly all = (): void => {
    const { width, height } = work().picture;
    this.select(new Uint8Array(width * height).fill(1));
  };

  /** What is to be marked in the view. */
  get marked(): Uint8Array | undefined {
    return this.flashed ?? this.selection;
  }
  /** Marks something for a moment, or as long as `false` does not follow. */
  flash(mask: Uint8Array | undefined, long = false): void {
    clearTimeout(this.flashing);
    this.flashed = mask;
    this.host.selected();
    if (mask && !long)
      this.flashing = setTimeout(() => {
        this.flash(undefined);
      }, 1600);
  }

  /** The ring in the middle of the view while the size changes. */
  private showSize(): void {
    const { view } = this.host;
    const { left, top, width, height } = view.canvas.getBoundingClientRect();
    const at = view.place(left + width / 2, top + height / 2);
    this.ring(at);
  }

  select(mask: Uint8Array | undefined): void {
    this.clicked = this.asked = undefined;
    this.selection = mask?.some((v) => v > 0) ? mask : undefined;
    clearTimeout(this.flashing);
    this.flashed = undefined;
    this.host.selected();
    this.showOptions();
  }

  /** Shows how large the brush is at a place of the picture, or nowhere. */
  private ring(at: { x: number; y: number } | undefined): void {
    const { view } = this.host;
    view.brush = at ? [at.x, at.y, this.radius()] : [0, 0, 0];
    view.draw();
  }

  private radius(): number {
    const { width, height } = work().picture;
    return Math.max(1, (this.size / 100) ** 1.5 * Math.max(width, height) * 0.3);
  }

  private readonly canUse = (): boolean => isOpen() && this.host.view.mode === "relief";

  private listen(): void {
    const { canvas } = this.host.view;
    const { view } = this.host;
    gestures(canvas, {
      take: (e) => {
        this.takeFocus();
        const looks = this.tool === "move" || this.tool === "crop";
        // On a Mac, Ctrl with a click counts as the right button.
        this.turning = e.ctrlKey || e.metaKey;
        this.moving = this.space || (looks && view.flat);
        if (e.button !== 0 || this.moving || this.turning || looks || !this.canUse())
          return undefined;
        if (this.tool === "pick" || this.tool === "wand" || this.tool === "near")
          return this.tap(e);
        this.begin(e);
        if (!this.working) return undefined;
        return {
          move: (one) => {
            this.hover(one);
            // Escape may have ended it.
            if (!this.working) return;
            // The browser bundles moves; a fast stroke needs them all.
            const all = one.getCoalescedEvents();
            for (const each of all.length > 0 ? all : [one]) this.go(each);
          },
          end: (letGo) => {
            if (this.working) this.end(letGo);
          },
        };
      },
      drag: (e) => {
        const moves = this.moving || e.shiftKey || (e.buttons & 6) !== 0;
        if (view.mode === "relief" && view.flat) return moves || this.turning ? "move" : "nothing";
        if (this.turning) return "turn";
        if (moves) return "move";
        return this.tool === "move" || view.mode !== "relief" ? "turn" : "nothing";
      },
      turn: (dx, dy) => {
        view.orbit(dx, dy);
      },
      move: (dx, dy) => {
        view.pan(dx, dy);
      },
      closer: (times, at) => {
        view.zoom(1 / times, at?.x, at?.y);
      },
      click: (at) => {
        if (!this.choosesLayers || this.moving || this.turning) return;
        const point = view.pick(at.x, at.y);
        if (!point) return;
        const { labels, picture } = work();
        this.host.chooseLayerAt(labels[Math.round(point.y) * picture.width + Math.round(point.x)]);
      },
      hover: (e) => {
        if (e) {
          this.hover(e);
          return;
        }
        view.brush = [0, 0, 0];
        view.draw();
      },
      twice: () => {
        if (this.draft?.kind === "lasso") this.close();
        else if (view.mode !== "relief") view.aim("home");
        else if (this.tool === "move") view.aim("front");
      },
    });
    canvas.addEventListener("blur", () => {
      canvas.classList.remove("quiet");
    });
    this.host.view.drawn = () => {
      this.showDraft();
    };
    addEventListener("keydown", (e) => {
      // An open dialog has its own keys, Escape above all.
      if (isWriting(e.target) || !this.canUse() || covered() || e.defaultPrevented) return;
      // Some keyboards need the third level for brackets.
      const third = e.getModifierState("AltGraph");
      if (!third && (e.ctrlKey || e.metaKey || e.altKey)) return;
      const info = this.infos.find((i) => i.key === e.key);
      if (e.key === " ") {
        if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) return;
        this.space = true;
        canvas.toggleAttribute("data-moving", true);
      } else if (info?.tool === "crop") this.host.toCrop();
      else if (info && !this.buttons.get(info.tool)?.hidden) this.choose(info.tool);
      else if (e.key === "[" || e.key === "]") {
        this.size = clamp(this.size * (e.key === "]" ? 1.15 : 0.87), 1, 100);
        this.showOptions();
        this.showSize();
      } else if (e.key === "{" || e.key === "}") {
        const { selection } = this;
        const by = e.key === "}" ? 1 : -1;
        if (selection) this.select(grown(selection, work().picture.width, by * this.reach()));
      } else if (e.key === "i" && this.selection) this.select(this.selection.map((v) => 1 - v));
      else if (e.key === "Escape") {
        // The frame of the crop goes first, see crop.ts.
        if (this.tool === "crop") return;
        // First what is being done, then the selection.
        if (this.working || this.draft) this.drop();
        else this.select(undefined);
      } else if (e.key === "Enter" && this.draft?.kind === "lasso") this.close();
      else if (e.key === "Backspace" && this.draft?.kind === "lasso") {
        this.draft.points.pop();
        if (this.draft.points.length === 0) this.drop();
        this.host.view.draw();
      } else return;
      e.preventDefault();
    });
    addEventListener("keyup", (e) => {
      if (e.key !== " ") return;
      this.space = false;
      canvas.toggleAttribute("data-moving", false);
    });
  }

  /** Leaves off what was begun, as if it had not been. */
  private drop(): void {
    this.draft = undefined;
    if (this.working) this.end(false);
    this.host.view.draw();
  }

  /** The corners of a box that is being drawn. */
  private corners(d: Exclude<Draft, { kind: "lasso" }>): [[number, number], [number, number]] {
    let [dx, dy] = [d.to.x - d.from.x, d.to.y - d.from.y];
    if (d.even) {
      const long = Math.max(Math.abs(dx), Math.abs(dy));
      [dx, dy] = [long * (dx < 0 ? -1 : 1), long * (dy < 0 ? -1 : 1)];
    }
    const { x, y } = d.from;
    return [d.middle ? [x - dx, y - dy] : [x, y], [x + dx, y + dy]];
  }

  private showDraft(): void {
    const { draft: d } = this;
    const { view } = this.host;
    this.sketch.toggleAttribute("hidden", !d);
    if (!d) return;
    let line: [number, number][];
    let text = "";
    if (d.kind === "lasso")
      line = [...d.points, ...(d.next ? [d.next] : [])].map((p) => [p.x, p.y]);
    else {
      const [[x0, y0], [x1, y1]] = this.corners(d);
      const n = 64;
      line = Array.from({ length: n }, (_, i): [number, number] => {
        if (d.kind === "ellipse") {
          const a = (i / n) * 2 * Math.PI;
          return [(x0 + x1 + (x1 - x0) * Math.cos(a)) / 2, (y0 + y1 + (y1 - y0) * Math.sin(a)) / 2];
        }
        const s = (i % (n / 4)) / (n / 4);
        const side = Math.floor(i / (n / 4));
        return side === 0
          ? [x0 + (x1 - x0) * s, y0]
          : side === 1
            ? [x1, y0 + (y1 - y0) * s]
            : side === 2
              ? [x1 + (x0 - x1) * s, y1]
              : [x0, y1 + (y0 - y1) * s];
      });
      const mm = design().width / work().picture.width;
      const round = (v: number) => (unit() === "mm" ? Math.round(v) : v);
      text = sizes([round(Math.abs(x1 - x0) * mm), round(Math.abs(y1 - y0) * mm)]);
      const [px, py] = view.placeOf(d.to.x, d.to.y);
      this.measure.setAttribute("x", String(px + 14));
      this.measure.setAttribute("y", String(py + 22));
    }
    this.measure.textContent = text;
    const at = line.map(([x, y]) =>
      view
        .placeOf(x, y)
        .map((v) => v.toFixed(1))
        .join(" "),
    );
    const path = `M${at.join("L")}${d.kind === "lasso" ? "" : "Z"}`;
    for (const one of this.lines) one.setAttribute("d", path);
  }

  /** The lasso is closed, and what it goes around is selected. */
  private close(): void {
    const { draft } = this;
    this.draft = undefined;
    this.working = false;
    this.host.view.draw();
    if (draft?.kind !== "lasso" || draft.points.length < 3) return;
    const { width, height } = work().picture;
    const line = draft.points.map((p): [number, number] => [p.x, p.y]);
    this.select(combined(this.selection, lassoMask(width, height, line), draft.how));
  }

  /** Does the last click again, after the tolerance has changed. */
  private again(): void {
    const { clicked } = this;
    if (clicked && clicked.tool === this.tool) this.pickBy(clicked);
  }
  private pickBy(c: NonNullable<Tools["clicked"]>): void {
    const { picture } = work();
    const [x, y] = [Math.round(c.at.x), Math.round(c.at.y)];
    const shape = this.host.shape();
    if (c.tool === "near" && (shape?.width !== picture.width || shape.height !== picture.height))
      return;
    const found =
      c.tool === "near" && shape
        ? nearer(shape, x, y, this.tolerance)
        : wand(picture, x, y, this.tolerance, this.touching);
    this.clicked = c;
    this.asked = undefined;
    this.selection = combined(c.before, found, c.how);
    if (!this.selection.some((v) => v > 0)) this.selection = undefined;
    for (const b of this.options.querySelectorAll<HTMLButtonElement>("[data-needs]"))
      b.disabled = this.selection === undefined;
    this.host.selected();
  }

  private hover(e: PointerEvent): void {
    const { view } = this.host;
    if (this.canUse() && this.draft?.kind === "lasso") {
      this.draft.next = view.place(e.clientX, e.clientY);
      view.draw();
      return;
    }
    if (!this.canUse() || !(isBrush(this.tool) || this.tool === "select")) return;
    const at = view.pick(e.clientX, e.clientY);
    this.ring(at);
  }

  /** A click counts when it is let go: a second finger means the view, and undo does not know it. */
  private tap(from: PointerEvent): Held {
    const { tool } = this;
    let still = true;
    return {
      move: (e) => {
        if (Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > 8) still = false;
      },
      end: (letGo) => {
        if (letGo && still && this.tool === tool && this.canUse()) this.begin(from);
      },
    };
  }

  private begin(e: PointerEvent): void {
    const { host, tool } = this;
    const how: How =
      e.altKey && e.shiftKey ? "cross" : e.altKey ? "remove" : e.shiftKey ? "add" : this.how;
    if (tool === "box" || tool === "ellipse" || tool === "lasso") {
      const from = host.view.place(e.clientX, e.clientY);
      if (!from) return;
      this.working = true;
      if (tool !== "lasso") {
        const free = { shift: !e.shiftKey, alt: !e.altKey };
        this.draft = { kind: tool, from, to: from, how, free, even: false, middle: false };
      } else if (this.draft?.kind === "lasso") {
        const { points, far } = this.draft;
        this.had = { count: points.length, far };
        const [fx, fy] = host.view.placeOf(this.draft.points[0].x, this.draft.points[0].y);
        const [px, py] = host.view.placeOf(from.x, from.y);
        if (this.draft.points.length > 2 && Math.hypot(fx - px, fy - py) < 10) this.closing = true;
        else this.draft.points.push(from);
      } else {
        this.had = { count: 0, far: 0 };
        this.draft = { kind: "lasso", points: [from], next: undefined, how, far: 0 };
      }
      host.view.draw();
      return;
    }
    const at = host.view.pick(e.clientX, e.clientY);
    if (!at) return;
    const [x, y] = [Math.round(at.x), Math.round(at.y)];
    const w = work();
    const { width, height } = w.picture;
    if (tool === "pick") {
      const last = this.clicked;
      // The same place again: the next larger thing there.
      const same = last?.tool === tool && Math.hypot(last.at.x - x, last.at.y - y) < width / 60;
      this.clicked = same
        ? { ...last, times: last.times + 1 }
        : { tool, at: { x, y }, before: this.selection, how, times: 0 };
      this.asked = this.clicked;
      void this.pickAt(this.clicked);
      return;
    }
    if (tool === "wand" || tool === "near") {
      this.pickBy({ tool, at: { x, y }, before: this.selection, how, times: 0 });
      this.showOptions();
      return;
    }
    const shape = host.shape();
    if (!shape || shape.width !== width || shape.height !== height) return;
    if (tool === "select") {
      this.asked = undefined;
      const start = how === "new" ? undefined : this.selection;
      this.unpainted = this.selection;
      this.selection = start ? start.slice() : new Uint8Array(width * height);
      this.working = true;
      this.painting = how !== "remove";
      this.lastAt = undefined;
      this.go(e);
      return;
    }
    if (!host.sculpts()) {
      host.toast(fromColoursSays());
      return;
    }
    this.working = true;
    this.lastAt = undefined;
    if (tool === "ramp") {
      this.line = [at.x, at.y, at.x, at.y];
      this.falling = e.altKey;
      return;
    }
    if (!isBrush(tool)) return;
    const flipped = e.altKey && (tool === "raise" || tool === "lower");
    const edit = w.edit.slice();
    const i = y * width + x;
    const stroke: Stroke = {
      brush: e.shiftKey ? "smooth" : flipped ? (tool === "raise" ? "lower" : "raise") : tool,
      radius: this.radius(),
      strength: this.strength,
      level: clamp(shape.at[i] + edit[i], 0, MOST),
      ...(this.selection && { only: this.selection }),
    };
    const ground = host.ground();
    const { depth } = design();
    const heights = grid(
      width,
      height,
      shape.at.map((v, k) => ground + clamp(v + edit[k], 0, MOST) * depth),
    );
    const j = y * width + (width - 1 - x);
    const mirror = { ...stroke, level: clamp(shape.at[j] + edit[j], 0, MOST) };
    this.live = { edit, heights, stroke, mirror };
    host.view.setHeights(heights);
    this.go(e);
    // Held in one place, a brush goes on.
    this.timer = setInterval(() => {
      if (this.lastAt) this.dabAt(this.lastAt.x, this.lastAt.y);
    }, 60);
  }
  private painting = true;
  /** The corners of the lasso before this touch, and whether the touch closes it. */
  private had = { count: 0, far: 0 };
  private closing = false;
  private unpainted: Uint8Array | undefined;
  private falling = false;

  private go(e: PointerEvent): void {
    this.press = e.pointerType === "pen" && e.pressure > 0 ? e.pressure * 1.6 : 1;
    const { draft } = this;
    if (draft) {
      const to = this.host.view.place(e.clientX, e.clientY);
      if (!to) return;
      if (this.closing) return;
      if (draft.kind === "lasso") {
        const last = draft.points[draft.points.length - 1];
        const far = Math.hypot(to.x - last.x, to.y - last.y);
        if (far < 1.5) return;
        draft.far += far;
        draft.points.push(to);
      } else {
        if (this.space) {
          const [dx, dy] = [to.x - draft.to.x, to.y - draft.to.y];
          draft.from = { x: draft.from.x + dx, y: draft.from.y + dy };
        }
        draft.free.shift ||= !e.shiftKey;
        draft.free.alt ||= !e.altKey;
        draft.even = e.shiftKey && draft.free.shift;
        draft.middle = e.altKey && draft.free.alt;
        draft.to = to;
      }
      this.host.view.draw();
      return;
    }
    const at = this.host.view.pick(e.clientX, e.clientY);
    if (!at) return;
    if (this.line) {
      this.line = [this.line[0], this.line[1], at.x, at.y];
      this.host.view.line = this.line;
      this.host.view.draw();
      return;
    }
    const from = this.lastAt ?? at;
    const far = Math.hypot(at.x - from.x, at.y - from.y);
    const step = Math.max(1, this.radius() / 5);
    if (this.lastAt && far < step) return;
    const count = this.lastAt ? Math.floor(far / step) : 1;
    for (let i = 1; i <= count; i++) {
      const s = this.lastAt ? (i * step) / far : 1;
      this.dabAt(from.x + (at.x - from.x) * s, from.y + (at.y - from.y) * s);
    }
    const s = this.lastAt ? (count * step) / far : 1;
    this.lastAt = { x: from.x + (at.x - from.x) * s, y: from.y + (at.y - from.y) * s };
    if (this.tool === "select") this.host.selected();
  }

  private dabAt(x: number, y: number): void {
    const { width } = work().picture;
    if (this.tool === "select") {
      if (this.selection) dabMask(this.selection, width, x, y, this.radius(), this.painting);
      return;
    }
    const shape = this.host.shape();
    if (!this.live || !shape) return;
    const { edit, heights, stroke, mirror } = this.live;
    const ground = this.host.ground();
    const { depth } = design();
    const places: [number, Stroke][] = this.symmetric
      ? [
          [x, stroke],
          [width - 1 - x, mirror],
        ]
      : [[x, stroke]];
    for (const [u, s] of places) {
      const box = dab(shape, edit, u, y, { ...s, strength: s.strength * this.press });
      if (box.x1 < box.x0 || box.y1 < box.y0) continue;
      for (let v = box.y0; v <= box.y1; v++)
        for (let k = v * width + box.x0; k <= v * width + box.x1; k++)
          heights.at[k] = ground + clamp(shape.at[k] + edit[k], 0, MOST) * depth;
      this.host.view.setHeights(heights, box);
    }
  }

  /** The stroke is over; `keep` is false when it was not meant. */
  private end(keep: boolean): void {
    clearInterval(this.timer);
    const { live, line, began } = this;
    const was = this.working;
    this.working = false;
    this.live = undefined;
    this.line = undefined;
    this.host.view.line = undefined;
    if (!was) return;
    if (this.tool === "select") {
      this.select(keep ? this.selection : this.unpainted);
      return;
    }
    const { draft } = this;
    if (draft?.kind === "lasso") {
      const { width } = work().picture;
      // Drawn in one go it closes by itself; a click was only a corner.
      const { closing } = this;
      this.closing = false;
      if (!keep) {
        // Two fingers move the view; the corners before stay.
        draft.points.length = Math.min(draft.points.length, this.had.count);
        draft.far = this.had.far;
        if (draft.points.length === 0) this.draft = undefined;
        this.host.view.draw();
      } else if (closing || draft.far > width / 40) this.close();
      return;
    }
    if (draft) {
      this.draft = undefined;
      this.host.view.draw();
      if (!keep) return;
      const { width, height } = work().picture;
      const [from, to] = this.corners(draft);
      const [a, b] = [this.host.view.placeOf(...from), this.host.view.placeOf(...to)];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 4) {
        if (draft.how === "new") this.select(undefined);
        return;
      }
      const mask = boxMask(width, height, from, to, draft.kind === "ellipse");
      this.select(combined(this.selection, mask, draft.how));
      return;
    }
    const shape = this.host.shape();
    if (line && shape && keep && Math.hypot(line[2] - line[0], line[3] - line[1]) > 3) {
      const edit = work().edit.slice();
      const mask = this.selection;
      const by = this.strength * (this.falling ? -1 : 1);
      ramp(shape, edit, [line[0], line[1]], [line[2], line[3]], by, (i) => !mask || mask[i] > 0);
      change({ edit });
      return;
    }
    if (!live) return;
    if (keep && began?.edit === work().edit) change({ edit: live.edit });
    else this.host.restore();
  }

  private async pickAt(c: NonNullable<Tools["clicked"]>): Promise<void> {
    const { picture } = work();
    const done = this.host.busy(t("The AI looks at the picture…"));
    try {
      const soft = await selectAt(picture, [{ ...c.at, on: true }], c.times);
      // Something else may have been selected meanwhile.
      if (work().picture !== picture || this.asked !== c) return;
      const inHand = this.clicked === c;
      this.select(combined(c.before, sharpMask(soft, brightness(picture)), c.how));
      if (inHand) this.clicked = c;
    } catch (e) {
      this.host.toast(t(e instanceof Error ? e.message : String(e)));
    } finally {
      done();
    }
  }
}

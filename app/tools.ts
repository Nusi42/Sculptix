// The tools that work on the relief in the 3D view: selecting, sculpting, turning.
import { combined, dabMask, grown, nearer, sharpMask, wand, type How } from "../engine/select.ts";
import { BRUSHES, dab, ramp, type Brush, type Stroke } from "../engine/sculpt.ts";
import { MOST } from "../engine/relief.ts";
import { brightness, clamp, grid, type Grid } from "../engine/raster.ts";
import { selectAt } from "./ai.ts";
import { button, h } from "./dom.ts";
import { icon, type IconName } from "./icons.ts";
import { t } from "./lang.ts";
import { change, design, isOpen, work } from "./state.ts";
import type { View } from "./view.ts";

export type Tool = "move" | "pick" | "wand" | "near" | "select" | Brush | "ramp";

const isBrush = (tool: Tool): tool is Brush => (BRUSHES as readonly string[]).includes(tool);

interface Info {
  tool: Tool;
  key: string;
  name: string;
  help: string;
}
const TOOLS = (): (Info | undefined)[] => [
  {
    tool: "move",
    key: "v",
    name: t("Turn the view"),
    help: t(
      "Drag to turn. With any tool the right button turns, the wheel zooms, and Shift with the right button moves.",
    ),
  },
  undefined,
  {
    tool: "pick",
    key: "p",
    name: t("Pick a thing"),
    help: t("Click a thing: the AI finds its outline. Shift adds, Alt takes away."),
  },
  {
    tool: "wand",
    key: "w",
    name: t("Pick a colour"),
    help: t("Click a colour: what hangs together with it is selected. Shift adds, Alt takes away."),
  },
  {
    tool: "near",
    key: "n",
    name: t("Pick by depth"),
    help: t(
      "Click something: all of it that is as near or nearer is selected. Shift adds, Alt takes away.",
    ),
  },
  {
    tool: "select",
    key: "s",
    name: t("Paint a selection"),
    help: t("Paint over what you want to select. Alt takes away."),
  },
  undefined,
  {
    tool: "raise",
    key: "1",
    name: t("Raise"),
    help: t("Paint to raise the relief. Alt lowers it."),
  },
  {
    tool: "lower",
    key: "2",
    name: t("Lower"),
    help: t("Paint to lower the relief. Alt raises it."),
  },
  { tool: "smooth", key: "3", name: t("Smooth"), help: t("Paint to smooth the relief.") },
  {
    tool: "flatten",
    key: "4",
    name: t("Flatten"),
    help: t("Paint to bring all to the height where you begin."),
  },
  { tool: "sharpen", key: "5", name: t("Sharpen"), help: t("Paint to bring out what is there.") },
  {
    tool: "restore",
    key: "6",
    name: t("Restore"),
    help: t("Paint to take back what you sculpted."),
  },
  {
    tool: "ramp",
    key: "7",
    name: t("Tilt"),
    help: t("Drag a line: the relief rises along it. Alt lets it fall. It works on the selection."),
  },
];

export interface Host {
  view: View;
  /** The relief below the sculpting, 0 to 1; undefined until it is known. */
  shape: () => Grid | undefined;
  /** The base in mm, as it is printed. */
  ground: () => number;
  /** Whether the relief can be sculpted in this way of printing. */
  sculpts: () => boolean;
  selected: () => void;
  busy: (text: string) => () => void;
  toast: (text: string) => void;
  toLayer: () => void;
}

export class Tools {
  tool: Tool = "move";
  selection: Uint8Array | undefined;
  /** 1 to 100. */
  size = 18;
  strength = 0.5;
  tolerance = 0.3;
  how: How = "new";
  symmetric = false;
  /** Whether the hand is at work: then nothing else changes the heights. */
  working = false;
  private readonly host: Host;
  private readonly buttons = new Map<Tool, HTMLButtonElement>();
  private readonly infos = TOOLS();
  readonly bar = h("div", { id: "tools", role: "toolbar", "aria-label": t("Tools") });
  readonly options = h("div", { id: "options" });
  readonly hint = h("p", { id: "hint" });
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private live: { edit: Float32Array; heights: Grid; stroke: Stroke; mirror: Stroke } | undefined;
  private line: [number, number, number, number] | undefined;
  private lastAt: { x: number; y: number } | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(host: Host) {
    this.host = host;
    for (const info of this.infos) {
      if (!info) {
        this.bar.append(h("hr"));
        continue;
      }
      const b = button(
        icon(info.tool satisfies IconName),
        () => {
          this.choose(info.tool);
        },
        {
          class: "icon",
          "aria-label": info.name,
          title: `${info.name} (${info.key.toUpperCase()})`,
          "data-tool": info.tool,
        },
      );
      this.buttons.set(info.tool, b);
      this.bar.append(b);
    }
    this.listen();
    this.choose("move");
  }

  choose(tool: Tool): void {
    this.tool = tool;
    for (const [one, b] of this.buttons) b.setAttribute("aria-pressed", String(one === tool));
    this.hint.textContent = this.infos.find((i) => i?.tool === tool)?.help ?? "";
    this.host.view.canvas.dataset.tool = tool;
    this.host.view.brush = [0, 0, 0];
    this.host.view.draw();
    this.showOptions();
  }

  /** What the tool in hand can be set to, and what can be done with the selection. */
  showOptions(): void {
    const { tool } = this;
    const slider = (label: string, get: number, put: (v: number) => void, max = 100) => {
      const input = h("input", { type: "range", min: 1, max, value: Math.round(get) });
      input.addEventListener("input", () => {
        put(Number(input.value));
      });
      return h("label", {}, h("span", {}, label), input);
    };
    const parts: HTMLElement[] = [];
    if (isBrush(tool) || tool === "select")
      parts.push(
        slider(t("Size"), this.size, (v) => {
          this.size = v;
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
        }),
      );
    if (isBrush(tool)) {
      const both = h("input", { type: "checkbox" });
      both.checked = this.symmetric;
      both.addEventListener("change", () => {
        this.symmetric = both.checked;
      });
      parts.push(h("label", {}, both, h("span", {}, t("Both sides alike"))));
    }
    if (["pick", "wand", "near", "select"].includes(tool)) {
      const ways: [How, string][] = [
        ["new", t("New")],
        ["add", t("Add")],
        ["remove", t("Take away")],
      ];
      const box = h("span", { class: "choice", role: "group", "aria-label": t("The selection") });
      for (const [how, name] of ways)
        box.append(
          button(
            name,
            () => {
              this.how = how;
              this.showOptions();
            },
            { "aria-pressed": String(this.how === how) },
          ),
        );
      parts.push(box);
    }
    if (this.selection) {
      const mask = this.selection;
      const { width, height } = work().picture;
      const reach = Math.max(1, Math.max(width, height) / 350);
      parts.push(
        h(
          "span",
          { class: "buttons" },
          button(t("To a new layer"), this.host.toLayer, { class: "main" }),
          button(t("Larger"), () => {
            this.select(grown(mask, width, reach));
          }),
          button(t("Smaller"), () => {
            this.select(grown(mask, width, -reach));
          }),
          button(t("The rest instead"), () => {
            this.select(mask.map((v) => 1 - v));
          }),
          button(t("Select nothing"), () => {
            this.select(undefined);
          }),
        ),
      );
    }
    this.options.replaceChildren(...parts);
    this.options.hidden = parts.length === 0;
  }

  select(mask: Uint8Array | undefined): void {
    this.selection = mask?.some((v) => v > 0) ? mask : undefined;
    this.host.selected();
    this.showOptions();
  }

  private radius(): number {
    const { width, height } = work().picture;
    return Math.max(1, (this.size / 100) ** 1.5 * Math.max(width, height) * 0.3);
  }

  private readonly canUse = (): boolean => isOpen() && this.host.view.mode === "relief";

  private listen(): void {
    const { canvas } = this.host.view;
    canvas.addEventListener("contextmenu", (e) => {
      e.preventDefault();
    });
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size > 1) {
        // A second finger: it was meant to be a view, not a stroke.
        this.end(false);
        return;
      }
      if (e.button === 0 && this.tool !== "move" && this.canUse()) this.begin(e);
    });
    canvas.addEventListener("pointermove", (e) => {
      const before = this.pointers.get(e.pointerId);
      if (!before) {
        this.hover(e);
        return;
      }
      const now = { x: e.clientX, y: e.clientY };
      const [dx, dy] = [now.x - before.x, now.y - before.y];
      this.pointers.set(e.pointerId, now);
      const { view } = this.host;
      if (this.pointers.size > 1) {
        const other = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1];
        if (!other) return;
        const was = Math.hypot(before.x - other.x, before.y - other.y);
        const is = Math.hypot(now.x - other.x, now.y - other.y);
        view.zoom(clamp(was / Math.max(1, is), 0.5, 2));
        view.pan(dx / 2, dy / 2);
        return;
      }
      if (this.working) {
        this.hover(e);
        // The browser bundles moves; a fast stroke needs them all.
        const all = e.getCoalescedEvents();
        for (const one of all.length > 0 ? all : [e]) this.go(one);
      } else if (e.buttons & 4 || e.shiftKey) view.pan(dx, dy);
      else if (this.tool === "move" || e.buttons & 2 || view.mode === "pieces") view.orbit(dx, dy);
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.working) this.end(e.type === "pointerup");
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", () => {
      this.host.view.brush = [0, 0, 0];
      this.host.view.draw();
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.host.view.zoom(Math.exp(clamp(e.deltaY, -200, 200) * 0.0012));
      },
      { passive: false },
    );
    canvas.addEventListener("keydown", (e) => {
      const { view } = this.host;
      const step = 14;
      const way: Record<string, () => void> = {
        ArrowLeft: () => {
          view.orbit(-step, 0);
        },
        ArrowRight: () => {
          view.orbit(step, 0);
        },
        ArrowUp: () => {
          view.orbit(0, -step);
        },
        ArrowDown: () => {
          view.orbit(0, step);
        },
        "+": () => {
          view.zoom(0.9);
        },
        "-": () => {
          view.zoom(1.1);
        },
      };
      const run = way[e.key];
      if (!run || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      run();
    });
    addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !this.canUse()) return;
      const at = e.target;
      if (at instanceof HTMLElement && at.closest("input,select,textarea,dialog")) return;
      const info = this.infos.find((i) => i?.key === e.key.toLowerCase());
      if (info) this.choose(info.tool);
      else if (e.key === "[" || e.key === "]") {
        this.size = clamp(this.size * (e.key === "]" ? 1.15 : 0.87), 1, 100);
        this.showOptions();
      } else if (e.key === "Escape") this.select(undefined);
      else return;
      e.preventDefault();
    });
  }

  private hover(e: PointerEvent): void {
    const { view } = this.host;
    if (!this.canUse() || !(isBrush(this.tool) || this.tool === "select")) return;
    const at = view.pick(e.clientX, e.clientY);
    view.brush = at ? [at.x, at.y, this.radius()] : [0, 0, 0];
    view.draw();
  }

  private begin(e: PointerEvent): void {
    const { host, tool } = this;
    const at = host.view.pick(e.clientX, e.clientY);
    if (!at) return;
    const how: How = e.altKey ? "remove" : e.shiftKey ? "add" : this.how;
    const [x, y] = [Math.round(at.x), Math.round(at.y)];
    const w = work();
    const { width, height } = w.picture;
    if (tool === "pick") {
      void this.pickAt(x, y, how);
      return;
    }
    if (tool === "wand") {
      this.select(combined(this.selection, wand(w.picture, x, y, this.tolerance), how));
      return;
    }
    const shape = host.shape();
    if (!shape || shape.width !== width || shape.height !== height) return;
    if (tool === "near") {
      this.select(combined(this.selection, nearer(shape, x, y, this.tolerance), how));
      return;
    }
    if (tool === "select") {
      const start = how === "new" ? undefined : this.selection;
      this.selection = start ? start.slice() : new Uint8Array(width * height);
      this.working = true;
      this.painting = how !== "remove";
      this.lastAt = undefined;
      this.go(e);
      return;
    }
    if (!host.sculpts()) {
      host.toast(
        t(
          "In this way of printing the heights come from the picture's colours, not from the relief.",
        ),
      );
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
      brush: flipped ? (tool === "raise" ? "lower" : "raise") : tool,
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
  private falling = false;

  private go(e: PointerEvent): void {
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
      const box = dab(shape, edit, u, y, s);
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
    const { live, line } = this;
    const was = this.working;
    this.working = false;
    this.live = undefined;
    this.line = undefined;
    this.host.view.line = undefined;
    if (!was) return;
    if (this.tool === "select") {
      this.select(this.selection);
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
    // Without anything new this shows again what was there.
    if (live) change({ edit: keep ? live.edit : work().edit });
  }

  private async pickAt(x: number, y: number, how: How): Promise<void> {
    const { picture } = work();
    const done = this.host.busy(t("The AI looks at the picture…"));
    try {
      const soft = await selectAt(picture, [{ x, y, on: true }]);
      if (work().picture === picture)
        this.select(combined(this.selection, sharpMask(soft, brightness(picture)), how));
    } catch (e) {
      this.host.toast(t(e instanceof Error ? e.message : String(e)));
    } finally {
      done();
    }
  }
}

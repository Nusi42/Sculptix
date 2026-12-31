// A 3D view of solids: turned, moved and brought closer, with their sizes beside them,
// the ground they stand on, and what is under the pointer. Drawn only when something changed.
import { rgbOf } from "../print/colour.ts";
import type { Triangles } from "../print/stl.ts";
import { h } from "../ui/dom.ts";
import { gestures, usualDrag, type Place } from "./gestures.ts";
import { cleared, discard, upload, type Mesh } from "./meshes.ts";
import { firstHit, regionAt, type Region, type Solid } from "./pick.ts";
import { program, survivesLoss, webgl } from "./program.ts";
import { lens, multiply, onCanvas, type Matrix } from "./space.ts";

const VERTEX = `#version 300 es
uniform mat4 view; uniform float nearer;
in vec3 at; out vec3 place;
void main() { place = at; gl_Position = view * vec4(at, 1.0); gl_Position.z -= nearer; }`;
// The face's direction comes from its slope on the screen: no normals to send.
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 colour; uniform vec3 eye; uniform bool lit;
// What the pointer is on: how much of the other colour, and the box it is within.
uniform float glow; uniform vec3 glowing; uniform bool boxed; uniform vec3 middle; uniform mat3 box;
in vec3 place; out vec4 pixel;
void main() {
  if (!lit) { pixel = vec4(colour, 1.0); return; }
  vec3 n = normalize(cross(dFdx(place), dFdy(place)));
  vec3 v = normalize(eye - place);
  float key = max(dot(n, normalize(vec3(-0.35, -0.55, 0.9))), 0.0);
  float head = max(dot(n, v), 0.0);
  vec3 q = abs((place - middle) * box);
  bool on = !boxed || max(q.x, max(q.y, q.z)) <= 1.0;
  vec3 own = mix(colour, glowing, on ? glow : 0.0);
  pixel = vec4(own * (0.34 + 0.46 * key + 0.28 * head), 1.0);
}`;

type V3 = [number, number, number];

const FIELD_OF_VIEW = 32 * (Math.PI / 180);

export interface Look {
  /** Around the upright axis, in radians: 0 from the front, below 0 from the right. */
  turn: number;
  /** From the front at 0 to from above at a quarter. */
  tilt: number;
}
export type Direction = "home" | "front" | "top" | "below";

export interface Shown extends Triangles {
  /** `#rrggbb`, or the name of a colour of the page, such as `--part`. */
  colour: string;
  /** The lines drawn over it, see `sharpEdges`: best made where the solid is, off the page's thread. */
  edges: Float32Array;
  /** What a place on it can belong to. */
  regions?: readonly Region[];
}
export interface Ground {
  /** How wide its squares are, in mm. */
  square: number;
  /** A print bed around 0, 0, wide and deep, in mm; undefined is a grid a little larger than the solids. */
  bed: readonly [number, number] | undefined;
  /** The sizes beside are those of all solids together, or of the first one. */
  measured: "all" | "first";
}

interface Drawn {
  faces: Mesh;
  lines: Mesh;
  colour: string;
}

/** A place on a solid, and what it belongs to there. */
export interface Hit {
  part: number;
  region?: Region;
}
/** What is highlighted: whole parts, or what of them lies in a region. */
export interface Aim {
  parts: readonly number[];
  region?: Region;
  title: string;
}

export class SolidsView {
  /** What the pointer would choose at a place, and what happens when it does. */
  aimAt: (hit: Hit) => Aim | undefined = () => undefined;
  choose: (hit: Hit, by: { touch: boolean }) => void = () => undefined;
  /** Writes a length in mm the way the user reads it; without it no sizes are shown. Draw again when that changed. */
  measure: ((mm: number) => string) | undefined;
  /** Parts that are chosen already. */
  private chosen: readonly number[] = [];
  private aim: Aim | undefined;
  private pointer: Place | undefined;
  private parts: (Shown & Solid)[] = [];
  private low: V3 = [0, 0, 0];
  private high: V3 = [0, 0, 0];
  private sizes: Mesh | undefined;
  /** Width, depth and height, written beside their lines. */
  private readonly labels = [0, 1, 2].map(() =>
    h("span", { class: "size", "aria-hidden": "true" }),
  );
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  /** What is shown, to make it again when the graphics card was away. */
  private shown: { solids: readonly Shown[]; ground: Ground } | undefined;
  private drawn: Drawn[] = [];
  private floor: Mesh | undefined;
  private readonly home: Look;
  private turn: number;
  private tilt: number;
  private zoom = 1;
  private pan: V3 = [0, 0, 0];
  private middle: V3 = [0, 0, 0];
  private radius = 50;
  private queued = false;

  /** `home` is how they are looked at first, and after a double click. */
  constructor(canvas: HTMLCanvasElement, home: Look) {
    this.home = home;
    ({ turn: this.turn, tilt: this.tilt } = home);
    this.canvas = canvas;
    const gl = webgl(canvas);
    this.gl = gl;
    const make = () => program(gl, VERTEX, FRAGMENT, ["at"]);
    this.program = make();
    survivesLoss(canvas, () => {
      this.program = make();
      this.drawn = [];
      this.floor = this.sizes = undefined;
      if (this.shown) this.show(this.shown.solids, this.shown.ground);
    });
    canvas.after(...this.labels);
    this.listen();
    new ResizeObserver(() => {
      this.draw();
    }).observe(canvas);
  }

  /** Shows these instead, looked at as before. */
  show(solids: readonly Shown[], ground: Ground): void {
    const { gl } = this;
    this.shown = { solids, ground };
    for (const d of this.drawn) {
      discard(gl, d.faces);
      discard(gl, d.lines);
    }
    this.drawn = solids.map(({ positions, triangles, edges, colour }) => ({
      faces: upload(gl, positions, triangles),
      lines: upload(gl, edges),
      colour,
    }));
    const parts = solids.map((s) => ({ ...s, ...boundsOf(s.positions) }));
    this.parts = parts;
    this.chosen = this.chosen.filter((i) => i < parts.length);
    this.aim = undefined;
    const least = (a: number) => Math.min(...parts.map((p) => p.min[a] ?? 0));
    const most = (a: number) => Math.max(...parts.map((p) => p.max[a] ?? 0));
    const all = parts.length === 0 ? [] : [0, 1, 2];
    const [low, high] = [all.map(least), all.map(most)].map(
      ([x = 0, y = 0, z = 0]) => [x, y, z] as V3,
    ) as [V3, V3];
    const first = ground.measured === "first" ? parts[0] : undefined;
    this.low = first?.min ?? low;
    this.high = first?.max ?? high;
    this.middle = low.map((v, a) => (v + (high[a] ?? 0)) / 2) as V3;
    const [wide, deep, tall] = high.map((v, a) => v - (low[a] ?? 0)) as V3;
    this.radius = Math.max(20, Math.hypot(wide, deep, tall) / 2);
    if (this.floor) discard(gl, this.floor);
    this.floor = upload(
      gl,
      ground.bed ? bed(ground.bed, ground.square) : grid(Math.max(wide, deep) / 2, ground.square),
    );
    this.draw();
  }

  /** Highlights parts for as long as they are chosen. */
  mark(parts: readonly number[]): void {
    if (parts.join() === this.chosen.join()) return;
    this.chosen = parts;
    this.draw();
  }

  /** What lies under a point of the screen. */
  private under(p: Place): Hit | undefined {
    const { canvas } = this;
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const reach = Math.tan(FIELD_OF_VIEW / 2);
    const u = (((p.x - left) / width) * 2 - 1) * reach * (width / height);
    const v = (1 - ((p.y - top) / height) * 2) * reach;
    const [right, up, back] = this.axes();
    const way = back.map((b, i) => (right[i] ?? 0) * u + (up[i] ?? 0) * v - b) as V3;
    const hit = firstHit(this.parts, this.eye(), way);
    if (!hit) return undefined;
    const region = regionAt(this.parts[hit.part]?.regions ?? [], hit.place);
    return { part: hit.part, ...(region && { region }) };
  }

  /** Highlights what the pointer is on, once before the next frame. */
  private follow(): void {
    const { pointer, canvas } = this;
    this.pointer = undefined;
    if (!pointer) return;
    const hit = this.under(pointer);
    this.aim = hit && this.aimAt(hit);
    canvas.title = this.aim?.title ?? "";
    canvas.classList.toggle("aimed", this.aim !== undefined);
  }

  look(direction: Direction): void {
    const looks: Record<Direction, Look> = {
      home: this.home,
      front: { turn: 0, tilt: 0 },
      top: { turn: 0, tilt: Math.PI / 2 },
      below: { turn: 0, tilt: -Math.PI / 2 },
    };
    ({ turn: this.turn, tilt: this.tilt } = looks[direction]);
    this.zoom = 1;
    this.pan = [0, 0, 0];
    this.draw();
  }

  /** Draws once before the next frame, however often it is asked. */
  draw(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.follow();
      this.paint();
    });
  }

  private get distance(): number {
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    return (this.radius * 1.12) / Math.sin(FIELD_OF_VIEW / 2) / Math.min(1, aspect) / this.zoom;
  }

  private get target(): V3 {
    return this.middle.map((m, i) => m + (this.pan[i] ?? 0)) as V3;
  }

  private eye(): V3 {
    const [, , back] = this.axes();
    const far = this.distance;
    return this.target.map((t, i) => t + (back[i] ?? 0) * far) as V3;
  }

  /** The lines beside the parts that say how large they are, on the sides nearest to the eye. */
  private rulers(eye: V3): [V3, V3][] {
    const { low, high } = this;
    const [x, y] = [0, 1].map((a) =>
      (eye[a] ?? 0) < (this.middle[a] ?? 0)
        ? { at: low[a] ?? 0, way: -1 }
        : { at: high[a] ?? 0, way: 1 },
    ) as [{ at: number; way: number }, { at: number; way: number }];
    const off = this.radius * 0.09;
    const other = x.way < 0 ? high[0] + off : low[0] - off;
    const front = y.at + y.way * off;
    const side = x.at + x.way * off;
    return [
      [
        [low[0], front, low[2]],
        [high[0], front, low[2]],
      ],
      [
        [side, low[1], low[2]],
        [side, high[1], low[2]],
      ],
      [
        [other, y.at, low[2]],
        [other, y.at, high[2]],
      ],
    ];
  }

  /** Draws them, each with a stroke at its ends, and puts their labels beside them. */
  private paintSizes(eye: V3, seen: Matrix, measure: (mm: number) => string): void {
    const { gl, canvas } = this;
    const tick = this.radius * 0.025;
    const lines = this.rulers(eye);
    const points = lines.flatMap(([from, to], i) => {
      const across: V3 = i === 0 ? [0, tick, 0] : [tick, 0, 0];
      const ends = [from, to].flatMap((p) =>
        [-1, 1].flatMap((s) => p.map((n, a) => n + s * (across[a] ?? 0))),
      );
      return [...from, ...to, ...ends];
    });
    if (this.sizes) discard(gl, this.sizes);
    this.sizes = upload(gl, new Float32Array(points));
    gl.bindVertexArray(this.sizes.array);
    gl.drawArrays(gl.LINES, 0, this.sizes.count);
    lines.forEach(([from, to], i) => {
      const label = this.labels[i];
      if (!label) return;
      const [a, b] = [onCanvas(seen, from, canvas), onCanvas(seen, to, canvas)];
      // Seen from its end a line has no room for what it says.
      label.hidden = this.parts.length === 0 || Math.hypot(a[0] - b[0], a[1] - b[1]) < 26;
      label.textContent = measure((this.high[i] ?? 0) - (this.low[i] ?? 0));
      label.style.left = `${(a[0] + b[0]) / 2}px`;
      label.style.top = `${(a[1] + b[1]) / 2}px`;
    });
  }

  /** Right, up and back of the camera in the world. */
  private axes(): [V3, V3, V3] {
    const [st, ct] = [Math.sin(this.turn), Math.cos(this.turn)];
    const [sl, cl] = [Math.sin(this.tilt), Math.cos(this.tilt)];
    return [
      [ct, st, 0],
      [-st * sl, ct * sl, cl],
      [st * cl, -ct * cl, sl],
    ];
  }

  private paint(): void {
    const { gl, canvas } = this;
    if (!cleared(gl, canvas)) return;

    const [right, up, back] = this.axes();
    const far = this.distance;
    const eye = this.eye();
    const away = (axis: V3) => -axis.reduce((sum, a, i) => sum + a * (eye[i] ?? 0), 0);
    const camera = [right, up, back];
    const view: number[] = [0, 1, 2].flatMap((c) => [...camera.map((a) => a[c] ?? 0), 0]);
    view.push(...camera.map(away), 1);
    const near = Math.max(1, far - this.radius * 4);
    const end = far + this.radius * 6;
    gl.useProgram(this.program);
    const at = (name: string) => gl.getUniformLocation(this.program, name);
    const seen = multiply(lens(FIELD_OF_VIEW, canvas.width / canvas.height, near, end), view);
    gl.uniformMatrix4fv(at("view"), false, seen);
    gl.uniform3fv(at("eye"), eye);
    const style = getComputedStyle(canvas);
    const colour = (name: string) => {
      gl.uniform3fv(at("colour"), rgb(style.getPropertyValue(name)));
    };
    // Lines are drawn nearer by about the size of a pixel where they are: enough
    // to lie on their faces, too little to show through a thin wall.
    const nearer = (0.0009 * 2 * end * near) / (end - near);
    const lit = (on: boolean) => {
      gl.uniform1i(at("lit"), on ? 1 : 0);
      gl.uniform1f(at("nearer"), on ? 0 : nearer);
    };
    lit(true);
    gl.uniform3fv(at("glowing"), rgb(style.getPropertyValue("--part-glow")));
    const { aim } = this;
    if (aim?.region) {
      const { middle, half } = aim.region;
      gl.uniform3fv(at("middle"), [...middle]);
      // Its sides become 1: each half divided by its length twice.
      gl.uniformMatrix3fv(
        at("box"),
        false,
        half.flatMap((side) => {
          const long = side.reduce((sum, n) => sum + n * n, 0);
          return side.map((n) => n / long);
        }),
      );
    }
    for (const [i, d] of this.drawn.entries()) {
      const aimed = aim?.parts.includes(i) === true;
      gl.uniform1i(at("boxed"), aimed && aim.region ? 1 : 0);
      gl.uniform1f(at("glow"), aimed ? 0.7 : this.chosen.includes(i) ? 0.45 : 0);
      if (d.colour.startsWith("--")) colour(d.colour);
      else gl.uniform3fv(at("colour"), rgb(d.colour));
      gl.bindVertexArray(d.faces.array);
      gl.drawElements(gl.TRIANGLES, d.faces.count, gl.UNSIGNED_INT, 0);
    }
    lit(false);
    colour("--part-edge");
    for (const d of this.drawn) {
      gl.bindVertexArray(d.lines.array);
      gl.drawArrays(gl.LINES, 0, d.lines.count);
    }
    // From below, the grid would lie in front of the feet.
    if (this.floor && this.tilt >= 0) {
      gl.uniform1f(at("nearer"), 0);
      colour("--bed-line");
      gl.bindVertexArray(this.floor.array);
      gl.drawArrays(gl.LINES, 0, this.floor.count);
    }
    if (this.measure) {
      colour("--soft");
      this.paintSizes(eye, seen, this.measure);
    }
    gl.bindVertexArray(null);
  }

  private listen(): void {
    const { canvas } = this;
    const move = (dx: number, dy: number) => {
      const step = (2 * this.distance * Math.tan(FIELD_OF_VIEW / 2)) / canvas.clientHeight;
      const [right, up] = this.axes();
      this.pan = this.pan.map(
        (p, i) => p - (right[i] ?? 0) * dx * step + (up[i] ?? 0) * dy * step,
      ) as V3;
    };
    gestures(canvas, {
      turn: (dx, dy) => {
        this.aim = undefined;
        this.turn -= dx * 0.008;
        this.tilt = Math.min(Math.PI / 2, Math.max(-Math.PI / 2, this.tilt + dy * 0.008));
        this.draw();
      },
      move: (dx, dy) => {
        this.aim = undefined;
        move(dx, dy);
        this.draw();
      },
      closer: (times, at) => {
        const zoom = Math.min(20, Math.max(0.2, this.zoom * times));
        if (at) {
          const { left, top, width, height } = canvas.getBoundingClientRect();
          const share = this.zoom / zoom - 1;
          move((at.x - left - width / 2) * share, (at.y - top - height / 2) * share);
        }
        this.zoom = zoom;
        this.draw();
      },
      take: () => undefined,
      drag: usualDrag,
      click: (at, touch) => {
        const hit = this.under(at);
        if (hit) this.choose(hit, { touch });
      },
      hover: (e) => {
        this.pointer = e && { x: e.clientX, y: e.clientY };
        if (!e) {
          this.aim = undefined;
          canvas.title = "";
        }
        this.draw();
      },
      twice: () => {
        this.look("home");
      },
    });
  }
}

/** How far a solid reaches each way. */
function boundsOf(positions: Float32Array): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (const a of [0, 1, 2] as const) {
      const v = positions[i + a] ?? 0;
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  return { min, max };
}

/** The lines of a print bed, from its middle on, with its rim. */
function bed([wide, deep]: readonly [number, number], square: number): Float32Array {
  const [x, y] = [wide / 2, deep / 2];
  const lines = (half: number) => {
    const n = Math.floor(half / square - 1e-6);
    return [-half, ...Array.from({ length: 2 * n + 1 }, (_, i) => (i - n) * square), half];
  };
  return new Float32Array([
    ...lines(x).flatMap((v) => [v, -y, -0.05, v, y, -0.05]),
    ...lines(y).flatMap((v) => [-x, v, -0.05, x, v, -0.05]),
  ]);
}

/** The lines of the grid the solids stand on, one square wider than they are. */
function grid(half: number, pitch: number): Float32Array {
  const n = Math.min(60, Math.ceil(half / pitch) + 1);
  const end = n * pitch;
  const out: number[] = [];
  for (let i = -n; i <= n; i++) {
    out.push(
      i * pitch,
      -end,
      -0.05,
      i * pitch,
      end,
      -0.05,
      -end,
      i * pitch,
      -0.05,
      end,
      i * pitch,
      -0.05,
    );
  }
  return new Float32Array(out);
}

/** A colour of the style sheet, written `#rrggbb`, for the graphics card. */
function rgb(text: string): V3 {
  const [r, g, b] = rgbOf(text.trim());
  return [r / 255, g / 255, b / 255];
}

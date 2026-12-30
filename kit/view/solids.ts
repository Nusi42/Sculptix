// A simple 3D view: solids in their colours, turned, moved and brought closer. A program
// that shows more, or lets one choose parts, draws its own with the other files here.
import { rgbOf } from "../print/colour.ts";
import { normalOf, type Triangles } from "../print/stl.ts";
import { gestures, usualDrag } from "./gestures.ts";
import { cleared } from "./meshes.ts";
import { program, survivesLoss, webgl } from "./program.ts";

const VERTEX = `#version 300 es
in vec3 at;
in vec3 up;
in vec3 tint;
uniform vec4 look; // turn, tilt, scale, width of the view by its height
uniform vec2 pan;
uniform vec3 middle;
uniform float reach; // no corner is farther from the middle
out float light;
out vec3 paint;
vec3 turned(vec3 p) {
  float c = cos(look.x), s = sin(look.x), d = cos(look.y), t = sin(look.y);
  p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
  return vec3(p.x, p.y * t + p.z * d, p.z * t - p.y * d);
}
void main() {
  vec3 p = turned(at - middle);
  paint = tint;
  light = 0.35 + 0.65 * max(0.0, dot(turned(up), normalize(vec3(-0.4, 0.6, 0.8))));
  gl_Position = vec4((p.x * look.z + pan.x) / look.w, p.y * look.z + pan.y, -p.z / reach, 1);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in float light;
in vec3 paint;
uniform vec3 colour;
out vec4 shown;
void main() { shown = vec4((paint.r < 0.0 ? colour : paint) * light, 1); }`;

/** For each corner: a place, a direction and a colour. */
const FLOATS = 9;
const share = (colour: string) => rgbOf(colour).map((v) => v / 255);
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

export interface Shown extends Triangles {
  /** As `#rrggbb`; undefined is the page's own, `--part`. */
  colour: string | undefined;
  /** So far to the right of where it belongs, in mm. */
  right: number;
}

export interface Look {
  /** Around the upright axis, in radians. */
  turn: number;
  /** From the front at 0 to from above at a quarter. */
  tilt: number;
}

export class SolidsView {
  private readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private made: WebGLProgram;
  /** Corner by corner: a place, the way its face looks, and a colour, below 0 for the page's. */
  private corners = new Float32Array();
  private buffer: WebGLBuffer | null = null;
  private low = [0, 0, 0];
  private high = [0, 0, 0];
  private look: Look;
  private zoom = 1;
  private pan = { x: 0, y: 0 };

  /** `home` is how it is looked at first, and after a double click. */
  constructor(canvas: HTMLCanvasElement, home: Look) {
    const gl = webgl(canvas);
    this.gl = gl;
    this.canvas = canvas;
    this.look = { ...home };
    const make = () => program(gl, VERTEX, FRAGMENT, ["at", "up", "tint"]);
    this.made = make();
    survivesLoss(canvas, () => {
      this.made = make();
      this.fill();
      this.draw();
    });
    new ResizeObserver(() => {
      this.draw();
    }).observe(canvas);
    gestures(canvas, {
      turn: (dx, dy) => {
        this.look.turn += dx * 0.008;
        this.look.tilt = clamp(this.look.tilt + dy * 0.008, -Math.PI / 2, Math.PI / 2);
        this.draw();
      },
      move: (dx, dy) => {
        this.pan.x += (2 * dx) / canvas.clientHeight;
        this.pan.y -= (2 * dy) / canvas.clientHeight;
        this.draw();
      },
      closer: (times, at) => {
        const zoom = clamp(this.zoom * times, 0.2, 20);
        const { left, top, width, height } = canvas.getBoundingClientRect();
        const by = zoom / this.zoom;
        const x = at ? (2 * (at.x - left) - width) / height : 0;
        const y = at ? 1 - (2 * (at.y - top)) / height : 0;
        this.pan = { x: x + (this.pan.x - x) * by, y: y + (this.pan.y - y) * by };
        this.zoom = zoom;
        this.draw();
      },
      take: () => undefined,
      drag: usualDrag,
      click: () => undefined,
      hover: () => undefined,
      twice: () => {
        this.look = { ...home };
        this.zoom = 1;
        this.pan = { x: 0, y: 0 };
        this.draw();
      },
    });
  }

  /** Shows these instead, looked at as before. */
  show(solids: readonly Shown[]): void {
    const all = new Float32Array(solids.reduce((n, s) => n + s.triangles.length * FLOATS, 0));
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    let at = 0;
    for (const solid of solids) {
      const tint = solid.colour === undefined ? [-1, -1, -1] : share(solid.colour);
      const { positions, triangles, right } = solid;
      for (let i = 0; i < triangles.length; i += 3) {
        const normal = normalOf(solid, i);
        for (let k = 0; k < 3; k++) {
          for (let a = 0; a < 3; a++) {
            const v = (positions[3 * (triangles[i + k] ?? 0) + a] ?? 0) + (a === 0 ? right : 0);
            low[a] = Math.min(low[a] ?? v, v);
            high[a] = Math.max(high[a] ?? v, v);
            all[at++] = v;
          }
          for (const n of normal) all[at++] = n;
          for (const c of tint) all[at++] = c;
        }
      }
    }
    this.low = low;
    this.high = high;
    this.corners = all;
    this.fill();
    this.draw();
  }

  private fill(): void {
    const { gl } = this;
    gl.deleteBuffer(this.buffer);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.corners, gl.STATIC_DRAW);
  }

  /** Draws at once: also needed when the page's colours changed. */
  draw(): void {
    const { gl, canvas, made, look, low, high, corners } = this;
    if (gl.isContextLost() || !cleared(gl, canvas) || corners.length === 0) return;
    gl.useProgram(made);
    const at = (name: string) => gl.getUniformLocation(made, name);
    const size = high.map((v, a) => v - (low[a] ?? 0));
    const [wide = 0, deep = 0, tall = 0] = size;
    const aspect = canvas.width / canvas.height;
    const fits = Math.min(1.7 / Math.hypot(deep, tall), (1.8 * aspect) / Math.hypot(wide, deep));
    gl.uniform4f(at("look"), look.turn, look.tilt, fits * this.zoom, aspect);
    gl.uniform2f(at("pan"), this.pan.x, this.pan.y);
    gl.uniform1f(at("reach"), Math.hypot(...size));
    gl.uniform3fv(
      at("middle"),
      size.map((v, a) => (low[a] ?? 0) + v / 2),
    );
    gl.uniform3fv(at("colour"), share(getComputedStyle(canvas).getPropertyValue("--part").trim()));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const i of [0, 1, 2]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 4 * FLOATS, i * 12);
    }
    gl.drawArrays(gl.TRIANGLES, 0, corners.length / FLOATS);
  }
}

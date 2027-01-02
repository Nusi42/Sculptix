// The 3D view: the relief as it is worked on, and the pieces as they are printed. WebGL 2.
import type { Cuts } from "../engine/cuts.ts";
import type { Direction } from "../kit/view/solids.ts";
import { CORNER } from "../kit/view/solids.ts";
import { cleared, discard, upload, type Mesh } from "../kit/view/meshes.ts";
import { program, survivesLoss, webgl } from "../kit/view/program.ts";
import { lens, multiply, onCanvas } from "../kit/view/space.ts";
import type { Light } from "../kit/view/passing.ts";
import { Pictures } from "../kit/view/pictures.ts";
import { bandsOf, type Bands, type Body, type Scene as Drawing } from "../kit/view/studio.ts";
import { sharesOf, type Finish } from "../kit/print/colour.ts";
import { highOf } from "../engine/design.ts";
import { clamp, radians, sampleAt, type Grid, type Pixels } from "../engine/raster.ts";
import { stand, type bedsOf, type Placed } from "../kit/print/plates.ts";
import { isHalf, reachOf, standOf, type Piece } from "../engine/build.ts";

type V3 = [number, number, number];
type Colour = readonly [number, number, number];
export type Look = "clay" | "picture" | "print";

const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; precision highp int;
`;
const SHADE = `
uniform vec3 lamp; uniform vec3 eye;
vec3 shaded(vec3 own, vec3 n, vec3 v, float open, float gloss) {
  float key = max(dot(n, lamp), 0.0);
  float sky = 0.5 + 0.5 * n.z;
  float back = max(dot(n, normalize(vec3(-lamp.xy, 0.5))), 0.0);
  vec3 half_ = normalize(lamp + v);
  float shine = pow(max(dot(n, half_), 0.0), 34.0) * gloss;
  return own * open * (0.1 + 0.17 * sky + 0.95 * key + 0.1 * back) + shine * open;
}`;

/** The lines a large print is cut along, dark with a light rim. `at` is in mm from the lower left. */
const SEAMS = `
uniform vec4 seams[32]; uniform ivec2 seamCount;
float seamAt(int i) { return seams[i / 4][i % 4]; }
vec3 seamed(vec3 c, vec2 at) {
  vec2 off = vec2(1e6);
  for (int i = 0; i < seamCount.x; i++) off.x = min(off.x, abs(at.x - seamAt(i)));
  for (int i = 0; i < seamCount.y; i++) off.y = min(off.y, abs(at.y - seamAt(64 + i)));
  vec2 w = off / max(fwidth(at), vec2(1e-5));
  float d = min(w.x, w.y);
  c = mix(c, vec3(1.0), 0.55 * (1.0 - smoothstep(1.4, 2.6, d)));
  return mix(c, vec3(0.08), 1.0 - smoothstep(0.5, 1.4, d));
}`;

const RELIEF_VERTEX = `${HEAD}
uniform sampler2D heights; uniform ivec2 net; uniform vec2 size; uniform mat4 view; uniform bool flat_;
out vec2 uv; out vec3 place; flat out int side;
void main() {
  // One more row and column all around, on the ground: the sides.
  ivec2 at = ivec2(gl_VertexID % (net.x + 2), gl_VertexID / (net.x + 2)) - 1;
  ivec2 on = clamp(at, ivec2(0), net - 1);
  uv = vec2(on) / vec2(net - 1);
  ivec2 points = textureSize(heights, 0);
  float z = texelFetch(heights, ivec2(uv * vec2(points - 1) + 0.5), 0).r;
  if (flat_) z = 0.0;
  side = at == on ? 0 : 1;
  place = vec3((uv.x - 0.5) * size.x, (0.5 - uv.y) * size.y, at == on ? z : 0.0);
  gl_Position = view * vec4(place, 1.0);
}`;
const RELIEF_FRAGMENT = `${HEAD}${SHADE}${SEAMS}
uniform sampler2D heights; uniform sampler2D paint; uniform sampler2D marks;
uniform vec2 size; uniform int look; uniform vec3 clay;
uniform vec3 brush; uniform float time; uniform vec4 line; uniform bool flat_;
in vec2 uv; in vec3 place; flat in int side; out vec4 pixel;
float height(vec2 p) {
  vec2 points = vec2(textureSize(heights, 0));
  vec2 q = clamp(p, vec2(0.0), points - 1.0);
  ivec2 a = ivec2(floor(q)); ivec2 b = min(a + 1, ivec2(points) - 1); vec2 t = fract(q);
  return mix(mix(texelFetch(heights, a, 0).r, texelFetch(heights, ivec2(b.x, a.y), 0).r, t.x),
             mix(texelFetch(heights, ivec2(a.x, b.y), 0).r, texelFetch(heights, b, 0).r, t.x), t.y);
}
void main() {
  vec2 points = vec2(textureSize(heights, 0));
  float mm = size.x / points.x;
  vec2 p = uv * (points - 1.0);
  vec3 n = normalize(cross(dFdx(place), dFdy(place)));
  float open = 1.0;
  bool front = side == 0 && (flat_ || place.z > 0.0);
  if (front && !flat_) {
    float dx = height(p + vec2(1, 0)) - height(p - vec2(1, 0));
    float dy = height(p - vec2(0, 1)) - height(p + vec2(0, 1));
    n = normalize(vec3(-dx, -dy, 2.0 * mm));
    // How much of the sky the hollows see.
    float z = height(p); float shut = 0.0;
    for (int i = 0; i < 10; i++) {
      float a = float(i) * 2.399963; float r = (1.0 + float(i)) * points.x / 420.0;
      shut += clamp((height(p + vec2(cos(a), sin(a)) * r) - z) / (r * mm) - 0.12, 0.0, 1.2);
    }
    open = 1.0 / (1.0 + shut * 0.16);
  }
  vec3 own = look == 0 ? clay : texture(paint, uv).rgb;
  vec3 v = normalize(eye - place);
  vec3 c = shaded(pow(own, vec3(2.2)), n, v, open, look == 1 ? 0.03 : 0.1);
  c = pow(c * 1.12, vec3(1.0 / 2.2));
  // A picture has its own light; the lamp only hints at the shape, least of all on steep edges.
  if (look == 1 && front) c = mix(own, min(c, own * 1.25), 0.45 * n.z);
  if (flat_) c = own;
  if (!flat_) c = seamed(c, place.xy + size * 0.5);
  if (front) {
    vec2 px = 1.0 / points;
    float inside = texture(marks, uv).r; float shape = texture(marks, uv).g;
    // What is not printed.
    c = mix(c * 0.28, c, smoothstep(0.35, 0.65, shape));
    if (texture(marks, vec2(0.5)).a > 0.5) {
      float edge = 0.0;
      vec2 w = px * max(1.0, points.x * fwidth(uv.x) * 1.2);
      for (int i = 0; i < 4; i++) {
        vec2 d = i == 0 ? vec2(w.x, 0) : i == 1 ? vec2(-w.x, 0) : i == 2 ? vec2(0, w.y) : vec2(0, -w.y);
        edge = max(edge, abs(texture(marks, uv + d).r - inside));
      }
      float ants = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 10.0 - time));
      c = mix(c, vec3(0.25, 0.6, 1.0), inside * 0.22);
      c = mix(c, vec3(ants), smoothstep(0.3, 0.6, edge));
    }
    if (brush.z > 0.0) {
      float d = length(p - brush.xy); float w = max(1.0, fwidth(d)) * 1.3;
      c = mix(c, vec3(1.0, 0.62, 0.25), 1.0 - smoothstep(0.0, w, abs(d - brush.z)));
    }
    if (line.x >= 0.0) {
      vec2 a = line.xy; vec2 b = line.zw; vec2 ab = b - a;
      float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
      float d = length(p - a - ab * t); float w = max(1.0, fwidth(d)) * 1.5;
      c = mix(c, vec3(1.0, 0.62, 0.25), 1.0 - smoothstep(0.0, w, d - (t > 0.99 ? 4.0 * w : 0.0)));
    }
  }
  pixel = vec4(c, 1.0);
}`;

const MESH_VERTEX = `${HEAD}
uniform mat4 view; uniform mat4 stand;
in vec3 at; out vec3 place; out float level;
void main() {
  level = at.z;
  place = (stand * vec4(at, 1.0)).xyz;
  gl_Position = view * vec4(place, 1.0);
}`;
const MESH_FRAGMENT = `${HEAD}${SHADE}${SEAMS}
uniform vec3 colour; uniform bool lit; uniform float cut; uniform bool along; uniform sampler2D bands;
uniform vec2 layers; uniform float alpha;
in vec3 place; in float level; out vec4 pixel;
void main() {
  if (level > cut) discard;
  if (!lit) { pixel = vec4(colour, alpha); return; }
  vec3 n = normalize(cross(dFdx(place), dFdy(place)));
  vec3 own = colour;
  if (along) {
    float l = floor((level - layers.x) / layers.y + 1.0 - 0.001);
    float count = float(textureSize(bands, 0).x);
    own = texelFetch(bands, ivec2(clamp(l, 0.0, count - 1.0), 0), 0).rgb;
  }
  vec3 v = normalize(eye - place);
  // Cut open, the inside shows its own colour, brighter than the outside.
  vec3 c = gl_FrontFacing ? shaded(pow(own, vec3(2.2)), n, v, 0.88, 0.1) : pow(own, vec3(2.2)) * 0.9;
  pixel = vec4(seamed(pow(c * 1.12, vec3(1.0 / 2.2)), place.xy), 1.0);
}`;

const FIELD_OF_VIEW = radians(30);
/** How one looks at the pieces at first, */
const START = CORNER;
/** Where a piece stays that is not moved. */
const STAYS = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** and the room around them for the rulers, in pixels. */
const RULER_ROOM = 24;
/** What stands has that much above and below it, for the buttons. */
const BUTTON_ROOM = 56;

/** Meshes in the order they are drawn. */
interface Batch extends Mesh {
  colour: Colour;
  finish?: Finish | undefined;
  distance?: number | undefined;
  stand: number[];
  piece: number;
}

export interface Scene {
  pieces: readonly Piece[];
  items: readonly Placed[];
  beds: ReturnType<typeof bedsOf>;
  colours: readonly Colour[];
  finishes: readonly (Finish | undefined)[];
  /** The heights of the first layer and the others, in mm. */
  first: number;
  layer: number;
  /** The colours of a changing filament by layer. */
  along?: readonly Colour[];
  /** Where they belong instead of on the plates. */
  together: boolean;
  /** Through how many mm of each filament a tenth of the light gets. */
  distances: readonly (number | undefined)[];
  /** How far around it is bent, in degrees: 360 is a whole turn. */
  bend: number;
  /** Put together it stands, as what is bent does: its height counts for the view. */
  stands: boolean;
  cuts: Cuts;
}

/** A sheet that lies level, this high above the ground. */
export const level = (z: number): number[] => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1];

/** How wide the squares are that a print lies on, in mm. */
export const SQUARE = 10;

export class View {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private reliefProgram!: WebGLProgram;
  private meshProgram!: WebGLProgram;
  private readonly places = new Map<string, WebGLUniformLocation | null>();
  private textures!: Record<"heights" | "paint" | "marks", WebGLTexture>;
  private empty!: WebGLVertexArrayObject;
  private indices!: WebGLBuffer;
  private net = { cols: 0, rows: 0, count: 0 };
  private batches: Batch[] = [];
  private lines: Batch | undefined;
  private bands: Bands | undefined;
  /** Draws the pieces as they come off the printer. */
  private readonly pictures: Pictures;
  private isPlain = false;
  private isLit = false;
  private scene: Scene | undefined;
  private asked = false;

  /** What is shown: each is looked at in its own way, which it keeps. */
  mode: "relief" | "object" | "plates" = "relief";
  /** The picture itself, straight from the front and without any light. */
  flat = false;
  /** Runs after each time the view was drawn. */
  drawn: () => void = () => undefined;
  /** Runs when the graphics card came back empty: the colours, marks and pieces are needed again. */
  lost: () => void = () => undefined;
  look: Look = "clay";
  clay: Colour = [0.81, 0.78, 0.73];
  heights: Grid | undefined;
  /** Where a large print is cut, in mm from the left and from the bottom. */
  cuts: Cuts = { x: [], y: [] };
  /** mm of the relief's width. */
  width = 150;
  brush: V3 = [0, 0, 0];
  line: readonly [number, number, number, number] | undefined;
  lamp = { turn: 2.35, tilt: 0.55 };
  /** Nothing above this height, in mm, is shown. */
  cut = Infinity;
  selecting = false;
  private cameras = {
    relief: { turn: 0, tilt: 0, away: 1, x: 0, y: 0, fit: 0 },
    flat: { turn: 0, tilt: 0, away: 1, x: 0, y: 0, fit: 0 },
    object: { ...START, away: 1, x: 0, y: 0, fit: 0 },
    plates: { ...START, away: 1, x: 0, y: 0, fit: 0 },
  };
  private get cam() {
    return this.cameras[this.mode === "relief" && this.flat ? "flat" : this.mode];
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = webgl(canvas);
    this.pictures = new Pictures(canvas, this.gl, () => this.drawing());
    this.make();
    survivesLoss(canvas, () => {
      this.places.clear();
      this.net = { cols: 0, rows: 0, count: 0 };
      this.batches = [];
      this.lines = this.scene = this.bands = undefined;
      this.make();
      this.pictures.renew();
      const { heights } = this;
      if (heights) this.setHeights(heights);
      this.lost();
    });
    new ResizeObserver(() => {
      this.draw();
    }).observe(canvas);
    const ants = () => {
      if (this.selecting && this.mode === "relief") this.draw();
    };
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setInterval(ants, 160);
  }

  /** Everything that lies on the graphics card. */
  private make(): void {
    const { gl } = this;
    this.reliefProgram = program(gl, RELIEF_VERTEX, RELIEF_FRAGMENT);
    this.meshProgram = program(gl, MESH_VERTEX, MESH_FRAGMENT, ["at"]);
    const texture = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      const all = [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER];
      for (const p of all) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.textures = {
      heights: texture(),
      paint: texture(),
      marks: texture(),
    };
    for (const name of ["paint", "marks"] as const) {
      gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    }
    this.empty = gl.createVertexArray();
    this.indices = gl.createBuffer();
  }

  private at(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    const key = `${program === this.meshProgram ? "m" : "r"} ${name}`;
    let found = this.places.get(key);
    if (found === undefined) {
      found = this.gl.getUniformLocation(program, name);
      this.places.set(key, found);
    }
    return found;
  }

  /** New heights in mm; `box` when only a part of the same grid changed. */
  setHeights(g: Grid, box?: { x0: number; y0: number; x1: number; y1: number }): void {
    const { gl } = this;
    const same = this.heights?.width === g.width && this.heights.height === g.height;
    this.heights = g;
    gl.bindTexture(gl.TEXTURE_2D, this.textures.heights);
    if (box && same) {
      const [w, h] = [box.x1 - box.x0 + 1, box.y1 - box.y0 + 1];
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, g.width);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, box.x0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, box.y0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, box.x0, box.y0, w, h, gl.RED, gl.FLOAT, g.at);
      for (const p of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS])
        gl.pixelStorei(p, 0);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, g.width, g.height, 0, gl.RED, gl.FLOAT, g.at);
      const by = Math.min(1, 620 / Math.max(g.width, g.height));
      const [cols, rows] = [Math.round(g.width * by), Math.round(g.height * by)];
      if (cols !== this.net.cols || rows !== this.net.rows) this.makeNet(cols, rows);
    }
    this.draw();
  }

  private makeNet(cols: number, rows: number): void {
    const { gl } = this;
    const [w, h] = [cols + 2, rows + 2];
    const out = new Uint32Array((w - 1) * (h - 1) * 6);
    let n = 0;
    for (let y = 0; y < h - 1; y++)
      for (let x = 0; x < w - 1; x++) {
        const a = y * w + x;
        for (const i of [a, a + w, a + 1, a + 1, a + w, a + w + 1]) out[n++] = i;
      }
    gl.bindVertexArray(this.empty);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, out, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.net = { cols, rows, count: out.length };
  }

  setPaint(p: Pixels): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.textures.paint);
    const data = new Uint8Array(p.data.buffer);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, p.width, p.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this.draw();
  }

  /** What is selected, and what is within the outline of the object. */
  setMarks(selected: Uint8Array | undefined, shape: Uint8Array, width: number, height: number) {
    const { gl } = this;
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      data[i * 4] = selected?.[i] ? 255 : 0;
      data[i * 4 + 1] = shape[i] ? 255 : 0;
      data[i * 4 + 3] = selected ? 255 : 0;
    }
    this.selecting = selected !== undefined;
    gl.bindTexture(gl.TEXTURE_2D, this.textures.marks);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this.draw();
  }

  setScene(scene: Scene): void {
    const { gl } = this;
    const same = this.scene?.pieces === scene.pieces;
    this.scene = scene;
    if (!same) {
      this.batches.forEach((b) => {
        discard(gl, b);
      });
      this.batches = scene.pieces.flatMap((p, piece) =>
        p.parts.map((part) => ({
          ...upload(gl, part.positions, part.triangles),
          colour: scene.colours[part.slot] ?? [1, 1, 1],
          finish: scene.finishes[part.slot],
          distance: scene.distances[part.slot],
          stand: [],
          piece,
        })),
      );
    }
    if (this.lines) discard(gl, this.lines);
    const lines: number[] = [];
    if (!scene.together)
      for (const { middle, size } of scene.beds) {
        const [w, d] = size;
        const [x, y] = [middle[0] - w / 2, middle[1] - d / 2];
        for (let i = 0; i <= w + 0.01; i += w / Math.round(w / 20))
          lines.push(x + i, y, 0, x + i, y + d, 0);
        for (let i = 0; i <= d + 0.01; i += d / Math.round(d / 20))
          lines.push(x, y + i, 0, x + w, y + i, 0);
      }
    const made = upload(
      gl,
      Float32Array.from(lines),
      Uint32Array.from({ length: lines.length / 3 }, (_, i) => i),
    );
    this.lines = { ...made, colour: [0.5, 0.5, 0.5], stand: [], piece: -1 };
    if (this.bands) gl.deleteTexture(this.bands.picture);
    this.bands = scene.along && bandsOf(gl, scene.along);
    this.draw();
  }

  get showsBall(): boolean {
    const s = this.scene;
    return this.mode !== "relief" && s?.together === true && s.pieces.some(isHalf);
  }

  private bounds(): { middle: V3; wide: number; high: number; tall?: number } {
    const s = this.scene;
    if (this.mode === "relief" || !s) {
      const h = this.heights;
      const high = h ? highOf(this, h) : this.width;
      return { middle: [0, 0, 0], wide: this.width, high };
    }
    if (s.together) {
      const halves = s.pieces.filter(isHalf);
      if (halves.length > 0) {
        // A ball around the middle.
        const wide = Math.max(...halves.map((p) => p.size[0]));
        return { middle: [0, 0, wide / 2], wide, high: wide };
      }
      const { low, high: top } = reachOf(s.pieces);
      const [wide, high, up] = [0, 1, 2].map((a) => top[a] - low[a]);
      // The middle of what stands is in the middle of the view.
      const tall = s.stands ? up : 0;
      return { middle: [low[0] + wide / 2, low[1] + high / 2, tall / 2], wide, high, tall };
    }
    // The beds lie around 0, 0.
    const [wide, high] = [0, 1].map(
      (a) => 2 * Math.max(...s.beds.map((b) => b.middle[a] + b.size[a] / 2)),
    );
    return { middle: [0, 0, 0], wide, high };
  }

  /** What the object covers, in mm, unless its pieces lie on the plates. */
  get extent(): { x0: number; y0: number; x1: number; y1: number } | undefined {
    if (this.mode !== "relief" ? !this.scene?.together : this.flat || !this.heights)
      return undefined;
    const { middle, wide, high } = this.bounds();
    const [x, y] = [middle[0] - wide / 2, middle[1] - high / 2];
    return { x0: x, y0: y, x1: x + wide, y1: y + high };
  }

  /** Turns places on the ground of the object into places on the page, from the corner of the view. */
  onPage(z = 0): (x: number, y: number) => [number, number] {
    return this.onSheet(level(z));
  }

  /** Where the place x, y of a flat sheet is on the canvas; `m` is where the sheet is, by columns. */
  onSheet(m: readonly number[]): (x: number, y: number) => [number, number] {
    const { view } = this.camera();
    const at = (x: number, y: number, a: number) => m[a] * x + m[4 + a] * y + m[12 + a];
    return (x, y) => onCanvas(view, [at(x, y, 0), at(x, y, 1), at(x, y, 2)], this.canvas);
  }

  /** Whether one looks at the front of a sheet. */
  faces(m: readonly number[]): boolean {
    const { eye } = this.camera();
    return [0, 1, 2].reduce((sum, a) => sum + (eye[a] - m[12 + a]) * m[8 + a], 0) > 0;
  }

  /** Which place of a sheet is under a place on the screen. */
  underPointer(
    clientX: number,
    clientY: number,
    m: readonly number[],
  ): { x: number; y: number } | undefined {
    const { eye, ray } = this.rayAt(clientX, clientY);
    /** How far it reaches along a column of the sheet. */
    const along = (v: readonly number[], column: number) =>
      v[0] * m[column * 4] + v[1] * m[column * 4 + 1] + v[2] * m[column * 4 + 2];
    const from = [0, 1, 2].map((a) => eye[a] - m[12 + a]);
    const towards = along(ray, 2);
    if (Math.abs(towards) < 1e-6) return undefined;
    const d = -along(from, 2) / towards;
    return d > 0
      ? { x: along(from, 0) + along(ray, 0) * d, y: along(from, 1) + along(ray, 1) * d }
      : undefined;
  }

  /** Whether one looks at the back of the object. */
  get fromBelow(): boolean {
    return this.cam.tilt < 0;
  }

  /** From the eye through a place on the screen. */
  private rayAt(clientX: number, clientY: number): { eye: V3; ray: V3 } {
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    const { eye, turn } = this.camera();
    const t = Math.tan(FIELD_OF_VIEW / 2);
    const from = [
      (((clientX - left) / width) * 2 - 1) * t * (width / height),
      (1 - ((clientY - top) / height) * 2) * t,
      -1,
    ];
    const ray = [0, 1, 2].map(
      (a) => turn[a * 4] * from[0] + turn[a * 4 + 1] * from[1] + turn[a * 4 + 2] * from[2],
    ) as V3;
    return { eye, ray };
  }

  /** How far away all corners are seen as one looks at first, with room for the rulers. */
  private wholeFrom(wide: number, high: number, tall: number, f: number): number {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const room = Math.max(1, h - 2 * (tall > 0 ? BUTTON_ROOM : RULER_ROOM));
    const [fx, fy] = [(f * h) / Math.max(1, w - 2 * RULER_ROOM), (f * h) / room];
    const [ct, st] = [Math.cos(START.turn), Math.sin(START.turn)];
    const [ck, sk] = [Math.cos(START.tilt), Math.sin(START.tilt)];
    const corners = [-1, 1].flatMap((a) =>
      [-1, 1].flatMap((b) =>
        (tall > 0 ? [-1, 1] : [0]).map((c) => [(a * wide) / 2, (b * high) / 2, (c * tall) / 2]),
      ),
    );
    return Math.max(
      ...corners.map(([x, y, z]) => {
        const back = x * st + y * ct;
        const up = back * sk + z * ck;
        return Math.max(Math.abs(x * ct - y * st) * fx, Math.abs(up) * fy) - back * ck + z * sk;
      }),
    );
  }

  private camera(): { view: number[]; eye: V3; turn: number[]; seen: number[]; before: number[] } {
    const c = this.cam;
    const { middle, wide, high, tall = 0 } = this.bounds();
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    const f = 1 / Math.tan(FIELD_OF_VIEW / 2);
    // What is seen from the side comes nearer at its edges.
    const across = this.mode === "relief" ? wide : Math.hypot(wide, high);
    const fit = Math.max(
      Math.max(high, across / aspect) * (this.mode === "relief" ? 0.6 : 0.66) * f,
      this.mode === "relief" ? 0 : this.wholeFrom(wide, high, tall, f),
    );
    c.fit = fit;
    const away = fit * c.away;
    let turn: number[];
    if (this.mode === "relief") {
      // Like a picture on the wall: around its upright axis, then up and down.
      const [ct, st, cu, su] = [
        Math.cos(c.turn),
        Math.sin(c.turn),
        Math.cos(c.tilt),
        Math.sin(c.tilt),
      ];
      turn = [ct, su * st, -cu * st, 0, 0, cu, su, 0, st, -su * ct, cu * ct, 0, 0, 0, 0, 1];
    } else {
      const [ct, st] = [Math.cos(c.turn), Math.sin(c.turn)];
      const [cu, su] = [Math.cos(c.tilt - Math.PI / 2), Math.sin(c.tilt - Math.PI / 2)];
      turn = [ct, cu * st, su * st, 0, -st, cu * ct, su * ct, 0, 0, -su, cu, 0, 0, 0, 0, 1];
    }
    const move = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -middle[0], -middle[1], -middle[2], 1];
    const back = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, c.x * fit, c.y * fit, -away, 1];
    const [near, far] = [Math.max(away * 0.02, 0.5), away + (wide + high + tall) * 2];
    const seen = lens(FIELD_OF_VIEW, aspect, near, far);
    // The eye is where the turned space has its 0.
    const e = [-c.x * fit, -c.y * fit, away];
    const eye = [0, 1, 2].map(
      (a) => turn[a * 4] * e[0] + turn[a * 4 + 1] * e[1] + turn[a * 4 + 2] * e[2] + middle[a],
    ) as V3;
    const before = multiply(back, multiply(turn, move));
    return { view: multiply(seen, before), eye, turn, seen, before };
  }

  /** Shows the pieces in plain colours, instead of as they come off the printer. */
  get plain(): boolean {
    return this.isPlain;
  }
  set plain(to: boolean) {
    this.isPlain = to;
    this.draw();
  }

  /** Why no light can be shown here; undefined where it can. */
  get lightFault(): string | undefined {
    return this.pictures.lightFault;
  }
  /** Whether a lamp shines through what is put together: look at `lightFault` first. */
  set lit(to: boolean) {
    this.isLit = to;
    this.draw();
  }

  /** The lamp in or behind the object, which reaches from `low` to `high`. */
  private lightIn({ bend }: Scene, low: V3, high: V3): Light {
    const middle = [0, 1, 2].map((a) => (low[a] + high[a]) / 2) as V3;
    const { wide, middle: round } = this.bounds();
    if (this.showsBall) return { from: round, usual: wide / 2 };
    // Flat it lies on its back, with a bright surface below it.
    if (bend === 0) return { way: [0, 0, 1] };
    // Around the axis that it is bent around: its front is towards us.
    const usual = (high[0] - low[0]) / 2 / (bend < 180 ? Math.sin(radians(bend / 2)) : 1);
    return { from: [middle[0], low[1] + usual, middle[2]], usual };
  }

  draw(): void {
    this.canvas.dataset.drawn = "false";
    if (this.asked) return;
    this.asked = true;
    requestAnimationFrame(() => {
      this.asked = false;
      if (this.mode !== "relief" && this.scene && !this.isPlain) {
        this.pictures.begin(false);
      } else {
        this.pictures.stop();
        this.paint();
        this.canvas.dataset.drawn = "true";
      }
      this.drawn();
    });
  }

  /** Where the lamp is; it stays there while the object turns. */
  private lampFor(turn: readonly number[]): V3 {
    const { turn: a, tilt: b } = this.lamp;
    const l = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
    return [0, 1, 2].map(
      (i) => turn[i * 4] * l[0] + turn[i * 4 + 1] * l[1] + turn[i * 4 + 2] * l[2],
    ) as V3;
  }

  /** The pieces as they come off the printer. */
  private drawing(): Drawing {
    const { scene: s, canvas } = this;
    if (!s) throw new Error("nothing is made yet");
    const { eye, turn, seen, before } = this.camera();
    const lamp = this.lampFor(turn);
    const shown = this.bodies(s);
    return {
      ...shown,
      light: this.isLit && s.together ? this.lightIn(s, shown.low, shown.high) : undefined,
      beds: s.together ? [] : s.beds,
      square: SQUARE,
      table: sharesOf(getComputedStyle(canvas).getPropertyValue("--table").trim()),
      glowing: [0, 0, 0],
      lens: seen,
      camera: before,
      eye,
      turn: this.cam.turn,
      tilt: this.cam.tilt,
      lamp: { around: Math.atan2(lamp[1], lamp[0]), up: Math.asin(clamp(lamp[2], -1, 1)) },
      lines: () => undefined,
    };
  }

  /** The pieces where they stand, and how far they reach. */
  private bodies(s: Scene): { bodies: Body[]; low: V3; high: V3 } {
    const low: V3 = [Infinity, Infinity, Infinity];
    const high: V3 = [-Infinity, -Infinity, -Infinity];
    const bodies: Body[] = [];
    for (const { piece, stand } of this.standing(s)) {
      const { size, at, pose } = s.pieces[piece];
      for (let corner = 0; corner < 8; corner++) {
        const p = size.map((v, a) => ((corner >> a) & 1 ? v : 0));
        for (const a of [0, 1, 2]) {
          const v = stand[a] * p[0] + stand[a + 4] * p[1] + stand[a + 8] * p[2] + stand[a + 12];
          low[a] = Math.min(low[a], v);
          high[a] = Math.max(high[a], v);
        }
      }
      // Of all the lines only those that cross this piece.
      const across = (all: readonly number[], a: 0 | 1, long = size[a]) =>
        all.map((v) => v - (at?.[a] ?? 0)).filter((v) => v > -0.5 && v < long + 0.5);
      const up = across(s.cuts.y, 1, size[pose ? 2 : 1]);
      for (const b of this.batches)
        if (b.piece === piece)
          bodies.push({
            faces: b,
            stand,
            colour: this.bands ?? b.colour,
            finish: b.finish,
            distance: b.distance,
            layers: { grew: [0, 0, 1], from: 0, first: s.first, height: s.layer },
            cut: Number.isFinite(this.cut) ? [0, 0, 1, this.cut] : undefined,
            seams:
              s.together && at
                ? // What was printed upright was as high as the picture.
                  { x: across(s.cuts.x, 0), ...(pose ? { y: [], z: up } : { y: up }) }
                : undefined,
            glow: 0,
            box: undefined,
          });
    }
    return bodies.length > 0 ? { bodies, low, high } : { bodies, low: [0, 0, 0], high: [1, 1, 0] };
  }

  /** Which piece stands where: together as one object, or on the plates. */
  private standing(s: Scene): { piece: number; stand: number[] }[] {
    return s.together
      ? s.pieces.flatMap((p, piece) => {
          const stand = standOf(p);
          return stand ? [{ piece, stand }] : [];
        })
      : s.items.map((i) => ({ piece: i.thing, stand: [...stand(i, s.beds[i.plate])] }));
  }

  private paint(): void {
    const { gl, canvas } = this;
    if (!cleared(gl, canvas)) return;
    const { view, eye, turn } = this.camera();
    const lamp = this.lampFor(turn);
    const program = this.mode === "relief" ? this.reliefProgram : this.meshProgram;
    const u = (name: string) => this.at(program, name);
    gl.useProgram(program);
    gl.uniformMatrix4fv(u("view"), false, view);
    gl.uniform3fv(u("eye"), eye);
    gl.uniform3fv(u("lamp"), lamp);
    // On the plates the tiles lie apart anyway.
    const none: Cuts = { x: [], y: [] };
    const { x: across, y: up } =
      this.mode === "relief" ? this.cuts : this.scene?.together ? this.scene.cuts : none;
    const seams = new Float32Array(128);
    seams.set(across.slice(0, 64));
    seams.set(up.slice(0, 64), 64);
    gl.uniform4fv(u("seams"), seams);
    gl.uniform2i(u("seamCount"), Math.min(64, across.length), Math.min(64, up.length));
    if (this.mode === "relief") {
      if (!this.heights) return;
      const names = ["heights", "paint", "marks"] as const;
      names.forEach((name, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, this.textures[name]);
        gl.uniform1i(u(name), i);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform2i(u("net"), this.net.cols, this.net.rows);
      gl.uniform1i(u("flat_"), this.flat ? 1 : 0);
      gl.uniform2f(u("size"), this.width, highOf(this, this.heights));
      gl.uniform1i(u("look"), this.look === "clay" ? 0 : this.look === "picture" ? 1 : 2);
      gl.uniform3fv(u("clay"), this.clay);
      gl.uniform3fv(u("brush"), this.brush);
      gl.uniform4fv(u("line"), this.line ?? [-1, 0, 0, 0]);
      gl.uniform1f(u("time"), (performance.now() / 1000) % 1000);
      gl.bindVertexArray(this.empty);
      gl.drawElements(gl.TRIANGLES, this.net.count, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
      return;
    }
    const s = this.scene;
    if (!s) return;
    const mesh = (b: Batch, stand: number[]) => {
      gl.uniformMatrix4fv(u("stand"), false, stand);
      gl.uniform3fv(u("colour"), b.colour);
      gl.bindVertexArray(b.array);
      const kind = b === this.lines ? gl.LINES : gl.TRIANGLES;
      gl.drawElements(kind, b.count, gl.UNSIGNED_INT, 0);
    };
    gl.uniform1f(u("alpha"), 1);
    gl.uniform1f(u("cut"), 1e9);
    gl.uniform1i(u("lit"), 0);
    gl.uniform1i(u("along"), 0);
    if (this.lines && !s.together) mesh(this.lines, [...STAYS.slice(0, 14), -0.05, 1]);
    gl.uniform1i(u("lit"), 1);
    gl.uniform1f(u("cut"), Math.min(1e9, this.cut));
    if (this.bands) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.bands.picture);
      gl.uniform1i(u("bands"), 0);
      gl.uniform1i(u("along"), 1);
      gl.uniform2f(u("layers"), s.first, s.layer);
    }
    for (const { piece, stand } of this.standing(s)) {
      // What is used with the object, a stand say, is not cut with it.
      if (!s.pieces[piece].at) gl.uniform2i(u("seamCount"), 0, 0);
      for (const b of this.batches) if (b.piece === piece) mesh(b, stand);
    }
    gl.bindVertexArray(null);
  }

  private highAt(x: number, y: number): number {
    return this.heights && !this.flat ? sampleAt(this.heights, x, y) : 0;
  }

  /** Where a point of the picture is on the screen, in pixels from the view's corner. */
  placeOf(x: number, y: number): [number, number] {
    const g = this.heights;
    if (!g) return [0, 0];
    const scale = this.width / g.width;
    const [px, py] = [(x + 0.5 - g.width / 2) * scale, (g.height / 2 - y - 0.5) * scale];
    return onCanvas(this.camera().view, [px, py, this.highAt(x, y)], this.canvas);
  }

  /** Like `pick`, but beside the relief it goes on at the relief's middle height. */
  place(clientX: number, clientY: number): { x: number; y: number } | undefined {
    return this.pick(clientX, clientY) ?? this.pick(clientX, clientY, true);
  }

  /** Which point of the picture is under a place on the screen; undefined beside the relief. */
  pick(clientX: number, clientY: number, beside = false): { x: number; y: number } | undefined {
    const g = this.heights;
    if (!g || this.mode !== "relief") return undefined;
    const { eye, ray } = this.rayAt(clientX, clientY);
    const scale = this.width / g.width;
    const at = (d: number) => {
      const [px, py, pz] = [0, 1, 2].map((a) => eye[a] + ray[a] * d);
      return { x: px / scale + g.width / 2 - 0.5, y: g.height / 2 - py / scale - 0.5, z: pz };
    };
    if (Math.abs(ray[2]) < 1e-6) return undefined;
    let [highest, sum, n] = [0, 0, 0];
    if (!this.flat)
      for (let i = 0; i < g.at.length; i += 7) {
        highest = Math.max(highest, g.at[i]);
        sum += g.at[i];
        n++;
      }
    if (beside || this.flat) {
      const p = at(((n > 0 ? sum / n : 0) - eye[2]) / ray[2]);
      const over = p.x < -0.5 || p.y < -0.5 || p.x > g.width - 0.5 || p.y > g.height - 0.5;
      return over && !beside ? undefined : { x: p.x, y: p.y };
    }
    // From just above the relief down to the ground.
    const enter = Math.max(0, (highest + 0.5 - eye[2]) / ray[2]);
    const leave = -eye[2] / ray[2];
    if (leave <= enter) return undefined;
    let before = enter;
    const STEPS = 300;
    for (let i = 0; i <= STEPS; i++) {
      const d = enter + ((leave - enter) * i) / STEPS;
      const p = at(d);
      const over = p.x < -0.5 || p.y < -0.5 || p.x > g.width - 0.5 || p.y > g.height - 0.5;
      if (!over && p.z <= sampleAt(g, p.x, p.y)) {
        let [a, b] = [before, d];
        for (let k = 0; k < 12; k++) {
          const m = (a + b) / 2;
          const q = at(m);
          if (q.z <= sampleAt(g, q.x, q.y)) b = m;
          else a = m;
        }
        const { x, y } = at(b);
        return { x: clamp(x, 0, g.width - 1), y: clamp(y, 0, g.height - 1) };
      }
      before = d;
    }
    return undefined;
  }

  orbit(dx: number, dy: number): void {
    const c = this.cam;
    if (this.mode === "relief") {
      c.turn = clamp(c.turn + dx * 0.008, -1.45, 1.45);
      c.tilt = clamp(c.tilt + dy * 0.008, -1.45, 1.45);
    } else {
      c.turn += dx * 0.008;
      c.tilt = clamp(c.tilt + dy * 0.008, -Math.PI / 2, Math.PI / 2);
    }
    this.draw();
  }

  pan(dx: number, dy: number): void {
    const c = this.cam;
    const by = (2 * Math.tan(FIELD_OF_VIEW / 2) * c.away) / this.canvas.clientHeight;
    c.x += dx * by;
    c.y -= dy * by;
    this.draw();
  }

  /** Nearer or farther; what is under the given place of the screen stays there. */
  zoom(by: number, clientX?: number, clientY?: number): void {
    const c = this.cam;
    const was = c.away;
    c.away = clamp(c.away * by, 0.06, 6);
    if (clientX !== undefined && clientY !== undefined) {
      const { left, top, width, height } = this.canvas.getBoundingClientRect();
      const t = Math.tan(FIELD_OF_VIEW / 2) * (c.away - was);
      c.x += (((clientX - left) / width) * 2 - 1) * t * (width / height);
      c.y += (1 - ((clientY - top) / height) * 2) * t;
    }
    this.draw();
  }

  /** How large it is shown: 1 fills the view. */
  get nearness(): number {
    return 1 / this.cam.away;
  }

  /** All of it, from where one looks already. */
  fit(): void {
    Object.assign(this.cam, { away: 1, x: 0, y: 0 });
    this.draw();
  }

  /** All of everything, also of what is not shown now. */
  fitAll(): void {
    for (const c of Object.values(this.cameras)) Object.assign(c, { away: 1, x: 0, y: 0 });
    this.draw();
  }

  /** How the object is looked at, to go back to. */
  get stance(): object {
    return { ...this.cam };
  }
  set stance(to: object) {
    Object.assign(this.cam, to);
    this.draw();
  }

  aim(from: Direction): void {
    const relief = this.mode === "relief";
    const looks: Record<Direction, { turn: number; tilt: number }> = {
      home: relief ? { turn: CORNER.turn, tilt: 0.38 } : START,
      front: { turn: 0, tilt: 0 },
      top: { turn: 0, tilt: Math.PI / 2 },
      // With what is above still above.
      below: { turn: Math.PI, tilt: -Math.PI / 2 },
    };
    Object.assign(this.cam, looks[from], { away: 1, x: 0, y: 0 });
    this.draw();
  }
}

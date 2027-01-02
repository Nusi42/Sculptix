// A 3D view of solids: turned, moved and brought closer, with their sizes beside them,
// the ground they stand on, and what is under the pointer: as they come off the printer, or
// plainly. Drawn only when something changed.
import { sharesOf, type Finish } from "../print/colour.ts";
import type { Runs } from "../print/spool.ts";
import { h } from "../ui/dom.ts";
import { gestures, usualDrag, type Place } from "./gestures.ts";
import { cleared, discard, upload, type Mesh } from "./meshes.ts";
import { firstHit, regionAt, type Region, type Solid } from "./pick.ts";
import { program, survivesLoss, webgl } from "./program.ts";
import type { Ready } from "./ready.ts";
import { inSight, lens, multiply, onCanvas, type Matrix } from "./space.ts";
import type { Light } from "./passing.ts";
import { Pictures } from "./pictures.ts";
import { runsOf, RUNS, type Bands, type Bed, type Plane, type Scene } from "./studio.ts";

const VERTEX = `#version 300 es
uniform mat4 view; uniform float nearer;
in vec3 at; out vec3 place;
void main() { place = at; gl_Position = view * vec4(at, 1.0); gl_Position.z -= nearer; }`;
// The face's direction comes from its slope on the screen: no normals to send.
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 colour; uniform vec3 eye; uniform bool lit; uniform vec4 cut;
// Colours for the layers: which way they grew, where they begin that way, how high they are.
uniform bool banded; uniform vec3 grew; uniform vec2 layers;
${RUNS}
// What the pointer is on: how much of the other colour, and the box it is within.
uniform float glow; uniform vec3 glowing; uniform bool boxed; uniform vec3 middle; uniform mat3 box;
in vec3 place; out vec4 pixel;
void main() {
  gl_FragDepth = gl_FragCoord.z;
  if (dot(place, cut.xyz) > cut.w) discard;
  if (!lit) { pixel = vec4(colour, 1.0); return; }
  vec3 n = normalize(cross(dFdx(place), dFdy(place)));
  // The inside of a face is only seen first through the cut: there the cut itself is
  // shown. A bit nearer, as another solid may begin just where this one ends.
  if (!gl_FrontFacing && cut.xyz != vec3(0)) {
    gl_FragDepth -= 1e-5;
    n = cut.xyz;
  }
  vec3 v = normalize(eye - place);
  float key = max(dot(n, normalize(vec3(-0.35, -0.55, 0.9))), 0.0);
  float head = max(dot(n, v), 0.0);
  vec3 q = abs((place - middle) * box);
  bool on = !boxed || max(q.x, max(q.y, q.z)) <= 1.0;
  vec3 paint = colour;
  if (banded) {
    // What faces up belongs to the layer below it.
    int layer = int(floor((dot(place, grew) - layers.x - 0.02 * dot(n, grew)) / layers.y));
    paint = painted(place, grew, layer, smoothstep(0.02, 0.35, 1.0 - abs(dot(n, grew))));
  }
  vec3 own = mix(paint, glowing, on ? glow : 0.0);
  pixel = vec4(own * (0.34 + 0.46 * key + 0.28 * head), 1.0);
}`;

type V3 = [number, number, number];

/** Which of the places for pictures holds the colours of the layers, in the plain view. */
const BANDS_AT = 3;
const FIELD_OF_VIEW = 32 * (Math.PI / 180);

export interface Look {
  /** Around the upright axis, in radians: 0 from the front, below 0 from the right. */
  turn: number;
  /** From the front at 0 to from above at a quarter. */
  tilt: number;
}
/** From a corner at the front, from above: how solids are looked at first, in every program. */
export const CORNER: Look = { turn: -0.55, tilt: 0.62 };
export type Direction = "home" | "front" | "top" | "below";

/** Made by `readyForView`, best where the solid is, off the page's thread. */
export interface Shown extends Ready {
  /**
   * `#rrggbb`, or the name of a colour of the page, such as `--part`; or the colours of a
   * filament that changes, in the layers of this solid, see `layerColours`.
   */
  colour: string | Runs;
  /** What its surface is like; matt unless it says so. */
  finish?: Finish;
  /** Through how many mm a tenth of the light gets; guessed from its colour unless it is said. */
  distance?: number;
  /** The way its layers grew; upwards, unless it was printed lying. */
  grew?: Readonly<V3>;
  /** What a place on it can belong to. */
  regions?: readonly Region[];
}
export interface Ground {
  /** How wide its squares are, in mm. */
  square: number;
  /** The print beds they lie on, see `bedsOf`; none is a grid a little larger than the solids. */
  beds: readonly Bed[];
  /** How high the layers of the print are, in mm. */
  layer: number;
  /**
   * The sizes beside are those of all solids together, of the first one, or of so many of the
   * first together: a part in several filaments is several solids.
   */
  measured: "all" | "first" | number;
}

interface Drawn {
  faces: Mesh;
  lines: Mesh;
  colour: string | Bands;
  finish: Finish | undefined;
  distance: number | undefined;
  grew: Readonly<V3>;
  /** Where its own layers begin that way. */
  from: number;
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
  /** Shows plain colours and lines, instead of what comes off the printer. */
  private isPlain = false;
  private cutAt: Plane | undefined;
  private lightAt: Light | undefined;
  /** Parts that are chosen already. */
  private chosen: readonly number[] = [];
  private aim: Aim | undefined;
  private pointer: Place | undefined;
  private parts: (Shown & Solid)[] = [];
  /** Of what is measured, and of all. */
  private low: V3 = [0, 0, 0];
  private high: V3 = [0, 0, 0];
  private lowest: V3 = [0, 0, 0];
  private highest: V3 = [0, 0, 0];
  private sizes: Mesh | undefined;
  /** Width, depth and height, written beside their lines. */
  private readonly labels = [0, 1, 2].map(() =>
    h("span", { class: "size", "aria-hidden": "true" }),
  );
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private readonly pictures: Pictures;
  /** What is shown, to make it again when the graphics card was away. */
  private shown: { solids: readonly Shown[]; ground: Ground; of: string } | undefined;
  /** How everything else that was shown was looked at last. */
  private readonly looked = new Map<string, Look & { zoom: number; pan: V3 }>();
  /** Whether other solids may lie out of sight. */
  private unseen = false;
  private drawn: Drawn[] = [];
  private floor: Mesh | undefined;
  private turn: number;
  private tilt: number;
  private zoom = 1;
  private pan: V3 = [0, 0, 0];
  private middle: V3 = [0, 0, 0];
  private radius = 50;
  private queued = false;
  private quiet = true;
  private following = false;

  constructor(canvas: HTMLCanvasElement) {
    ({ turn: this.turn, tilt: this.tilt } = CORNER);
    this.canvas = canvas;
    const gl = webgl(canvas);
    this.gl = gl;
    const make = () => {
      const made = program(gl, VERTEX, FRAGMENT, ["at"]);
      // A place of its own: lines are drawn while the shadows of the studio lie in the others.
      gl.useProgram(made);
      gl.uniform1i(gl.getUniformLocation(made, "bands"), BANDS_AT);
      return made;
    };
    this.program = make();
    this.pictures = new Pictures(canvas, gl, (width, height) => this.scene(width / height));
    survivesLoss(canvas, () => {
      this.program = make();
      this.pictures.renew();
      this.drawn = [];
      this.floor = this.sizes = undefined;
      if (this.shown) this.show(this.shown.solids, this.shown.ground, this.shown.of);
    });
    canvas.after(...this.labels);
    this.listen();
    new ResizeObserver(() => {
      this.draw();
    }).observe(canvas);
  }

  get plain(): boolean {
    return this.isPlain;
  }
  set plain(to: boolean) {
    this.isPlain = to;
    this.draw();
  }
  /** What lies beyond this plane is cut away, and the cut is shown filled. */
  get cut(): Plane | undefined {
    return this.cutAt;
  }
  set cut(to: Plane | undefined) {
    this.cutAt = to;
    this.draw();
  }

  /**
   * A light in or behind the solids, which shine then as much as they let through; the plain view
   * does not show it. Ask `lightFault` first: where there is one, this is an error.
   */
  get light(): Light | undefined {
    return this.lightAt;
  }
  set light(to: Light | undefined) {
    if (to && this.lightFault !== undefined) throw new Error(this.lightFault);
    this.lightAt = to;
    this.draw();
  }
  /** Why a light cannot be shown here, in words for the user; undefined where it can. */
  get lightFault(): string | undefined {
    return this.pictures.lightFault;
  }

  /**
   * Shows these instead. `of` names what they belong to, such as a part of the program with
   * a button of its own: each is looked at as it was the last time, from the corner at first.
   */
  show(solids: readonly Shown[], ground: Ground, of: string): void {
    const few = ground.measured === "first" ? 1 : ground.measured;
    if (few !== "all" && !(Number.isInteger(few) && few > 0))
      throw new Error(`cannot measure ${few} solids together`);
    const { gl } = this;
    if (this.shown && this.shown.of !== of) {
      const { turn, tilt, zoom, pan } = this;
      this.looked.set(this.shown.of, { turn, tilt, zoom, pan });
      ({
        turn: this.turn,
        tilt: this.tilt,
        zoom: this.zoom,
        pan: this.pan,
      } = this.looked.get(of) ?? { ...CORNER, zoom: 1, pan: [0, 0, 0] });
    }
    this.shown = { solids, ground, of };
    this.unseen = solids.length > 0;
    for (const d of this.drawn) {
      discard(gl, d.faces);
      discard(gl, d.lines);
      if (typeof d.colour !== "string") gl.deleteTexture(d.colour.picture);
    }
    this.drawn = solids.map(
      ({ positions, triangles, ups, edges, colour, finish, distance, grew = [0, 0, 1] }) => ({
        faces: upload(gl, positions, triangles, ups),
        lines: upload(gl, edges),
        colour: typeof colour === "string" ? colour : runsOf(gl, colour, positions, grew),
        finish,
        distance,
        grew,
        from: typeof colour === "string" ? 0 : lowestAlong(positions, grew),
      }),
    );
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
    const measured = few === "all" ? [] : parts.slice(0, few);
    [this.lowest, this.highest] = [low, high];
    const along = (a: number, side: "min" | "max") => measured.map((p) => p[side][a] ?? 0);
    const any = measured.length > 0;
    this.low = any ? (low.map((_, a) => Math.min(...along(a, "min"))) as V3) : low;
    this.high = any ? (high.map((_, a) => Math.max(...along(a, "max"))) as V3) : high;
    this.middle = low.map((v, a) => (v + (high[a] ?? 0)) / 2) as V3;
    const [wide, deep, tall] = high.map((v, a) => v - (low[a] ?? 0)) as V3;
    this.radius = Math.max(20, Math.hypot(wide, deep, tall) / 2);
    if (this.floor) discard(gl, this.floor);
    this.floor = upload(
      gl,
      ground.beds.length > 0
        ? bedLines(ground.beds, ground.square)
        : grid(Math.max(wide, deep) / 2, ground.square),
    );
    this.draw();
  }

  /** Highlights parts for as long as they are chosen. */
  mark(parts: readonly number[]): void {
    if (parts.join() === this.chosen.join()) return;
    this.chosen = parts;
    this.draw(true);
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
    const { cutAt: cut } = this;
    const hit = firstHit(
      this.parts,
      this.eye(),
      way,
      cut && (([x, y, z]) => x * cut[0] + y * cut[1] + z * cut[2] > cut[3]),
    );
    if (!hit) return undefined;
    const region = regionAt(this.parts[hit.part]?.regions ?? [], hit.place);
    return { part: hit.part, ...(region && { region }) };
  }

  /** Highlights what the pointer is on. */
  private follow(): void {
    const { pointer, canvas } = this;
    this.pointer = undefined;
    if (!pointer) return;
    const hit = this.under(pointer);
    this.aimed(hit && this.aimAt(hit));
    canvas.title = this.aim?.title ?? "";
    canvas.classList.toggle("aimed", this.aim !== undefined);
  }

  private aimed(aim: Aim | undefined): void {
    const { aim: before } = this;
    const same = aim?.parts.join() === before?.parts.join() && aim?.region === before?.region;
    this.aim = aim;
    if (!same) this.draw(true);
  }

  look(direction: Direction): void {
    const looks: Record<Direction, Look> = {
      home: CORNER,
      front: { turn: 0, tilt: 0 },
      top: { turn: 0, tilt: Math.PI / 2 },
      below: { turn: 0, tilt: -Math.PI / 2 },
    };
    ({ turn: this.turn, tilt: this.tilt } = looks[direction]);
    this.whole();
  }

  /** Shows all of it, from where one looks now. */
  whole(): void {
    this.zoom = 1;
    this.pan = [0, 0, 0];
    this.draw();
  }

  /** Comes closer to the middle, or goes farther away with less than 1. */
  closer(times: number): void {
    this.zoom = Math.min(20, Math.max(0.2, this.zoom * times));
    this.draw();
  }

  /** Draws once before the next frame, however often it is asked; `quiet` when little changed. */
  draw(quiet = false): void {
    this.canvas.dataset.drawn = "false";
    this.quiet &&= quiet;
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      // Pointing at something else asks again, for this same picture.
      this.follow();
      this.queued = false;
      this.find();
      this.placeSizes();
      const { quiet } = this;
      this.quiet = true;
      if (!this.isPlain) {
        this.pictures.begin(quiet);
        return;
      }
      this.pictures.stop();
      this.paintPlain();
      this.canvas.dataset.drawn = "true";
    });
  }

  /** Goes back to the middle where other solids than before are not in sight at all. */
  private find(): void {
    const { canvas } = this;
    if (!this.unseen || canvas.clientWidth === 0 || canvas.clientHeight === 0) return;
    this.unseen = false;
    const seen = multiply(this.lens(canvas.clientWidth / canvas.clientHeight), this.camera());
    if (inSight(seen, this.lowest, this.highest)) return;
    this.zoom = 1;
    this.pan = [0, 0, 0];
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

  /** Makes them, each with a stroke at its ends, and puts their labels beside them. */
  private placeSizes(): void {
    const { gl, canvas, measure } = this;
    if (this.sizes) discard(gl, this.sizes);
    this.sizes = undefined;
    if (!measure || canvas.clientWidth === 0) return;
    const tick = this.radius * 0.025;
    const lines = this.rulers(this.eye());
    const seen = multiply(this.lens(canvas.clientWidth / canvas.clientHeight), this.camera());
    const points = lines.flatMap(([from, to], i) => {
      const across: V3 = i === 0 ? [0, tick, 0] : [tick, 0, 0];
      const ends = [from, to].flatMap((p) =>
        [-1, 1].flatMap((s) => p.map((n, a) => n + s * (across[a] ?? 0))),
      );
      return [...from, ...to, ...ends];
    });
    this.sizes = upload(gl, new Float32Array(points));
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

  /** How near and how far there is something to see. */
  private get range(): [near: number, far: number] {
    const far = this.distance;
    return [Math.max(1, far - this.radius * 4), far + this.radius * 6];
  }
  private lens(aspect: number): number[] {
    return lens(FIELD_OF_VIEW, aspect, ...this.range);
  }
  /** Brings the world before the eye. */
  private camera(): number[] {
    const axes = this.axes();
    const eye = this.eye();
    const away = (axis: V3) => -axis.reduce((sum, a, i) => sum + a * (eye[i] ?? 0), 0);
    return [...[0, 1, 2].flatMap((c) => [...axes.map((a) => a[c] ?? 0), 0]), ...axes.map(away), 1];
  }

  /** How much of the other colour a part has, and where. */
  private glow(i: number) {
    const { aim } = this;
    if (aim?.parts.includes(i) !== true)
      return { glow: this.chosen.includes(i) ? 0.45 : 0, box: undefined };
    if (!aim.region) return { glow: 0.7, box: undefined };
    const { middle, half } = aim.region;
    // Its sides become 1: each half divided by its length twice.
    const sides = half.flatMap((side) => {
      const long = side.reduce((sum, n) => sum + n * n, 0);
      return side.map((n) => n / long);
    });
    return { glow: 0.7, box: { middle, sides } };
  }

  private colours(): (name: string) => V3 {
    const style = getComputedStyle(this.canvas);
    return (name) => sharesOf(name.startsWith("--") ? style.getPropertyValue(name).trim() : name);
  }

  private scene(aspect: number): Scene {
    const { ground } = this.shown ?? {};
    const layer = ground?.layer ?? 0.2;
    const colour = this.colours();
    return {
      bodies: this.drawn.map((d, i) => ({
        faces: d.faces,
        stand: undefined,
        colour: typeof d.colour === "string" ? colour(d.colour) : d.colour,
        finish: d.finish,
        distance: d.distance,
        layers: {
          grew: d.grew,
          from: typeof d.colour !== "string" ? d.from : d.grew[2] > 0.5 ? this.lowest[2] : 0,
          first: layer,
          height: layer,
        },
        cut: this.cutAt,
        seams: undefined,
        ...this.glow(i),
      })),
      low: this.lowest,
      high: this.highest,
      square: ground?.square ?? 10,
      beds: ground?.beds ?? [],
      table: colour("--table"),
      glowing: colour("--part-glow"),
      lens: this.lens(aspect),
      camera: this.camera(),
      eye: this.eye(),
      turn: this.turn,
      tilt: this.tilt,
      lamp: undefined,
      light: this.lightAt,
      lines: (view) => {
        // A print bed is dark in every theme.
        const onBed = (ground?.beds.length ?? 0) > 0;
        this.paintLines(view, onBed ? [0.85, 0.85, 0.85] : colour("--soft"), this.sizes);
      },
    };
  }

  private at(name: string): WebGLUniformLocation | null {
    return this.gl.getUniformLocation(this.program, name);
  }

  private paintLines(view: Matrix, colour: V3, lines: Mesh | undefined): void {
    const { gl } = this;
    if (!lines) return;
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.at("view"), false, view);
    gl.uniform4f(this.at("cut"), 0, 0, 0, 1);
    gl.uniform1i(this.at("lit"), 0);
    gl.uniform1f(this.at("nearer"), 0);
    gl.uniform3fv(this.at("colour"), colour);
    gl.bindVertexArray(lines.array);
    gl.drawArrays(gl.LINES, 0, lines.count);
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

  private paintPlain(): void {
    const { gl, canvas } = this;
    if (!cleared(gl, canvas)) return;
    const colour = this.colours();
    const seen = multiply(this.lens(canvas.width / canvas.height), this.camera());
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.at("view"), false, seen);
    gl.uniform3fv(this.at("eye"), this.eye());
    gl.uniform4fv(this.at("cut"), this.cutAt ?? [0, 0, 0, 1]);
    gl.uniform1i(this.at("lit"), 1);
    gl.uniform1f(this.at("nearer"), 0);
    gl.uniform3fv(this.at("glowing"), colour("--part-glow"));
    gl.activeTexture(gl.TEXTURE0 + BANDS_AT);
    const faces = () => {
      for (const [i, d] of this.drawn.entries()) {
        const { glow, box } = this.glow(i);
        gl.uniform1i(this.at("boxed"), box ? 1 : 0);
        if (box) {
          gl.uniform3fv(this.at("middle"), [...box.middle]);
          gl.uniformMatrix3fv(this.at("box"), false, box.sides);
        }
        gl.uniform1f(this.at("glow"), glow);
        gl.uniform1i(this.at("banded"), typeof d.colour === "string" ? 0 : 1);
        gl.bindTexture(gl.TEXTURE_2D, typeof d.colour === "string" ? null : d.colour.picture);
        if (typeof d.colour === "string") gl.uniform3fv(this.at("colour"), colour(d.colour));
        else gl.uniform4fv(this.at("around"), d.colour.around);
        gl.uniform3fv(this.at("grew"), d.grew);
        gl.uniform2f(this.at("layers"), d.from, this.shown?.ground.layer ?? 0.2);
        gl.bindVertexArray(d.faces.array);
        gl.drawElements(gl.TRIANGLES, d.faces.count, gl.UNSIGNED_INT, 0);
      }
    };
    faces();
    // Lines are drawn nearer by about the size of a pixel where they are: enough
    // to lie on their faces, too little to show through a thin wall.
    const [near, end] = this.range;
    gl.uniform1i(this.at("lit"), 0);
    gl.uniform1f(this.at("nearer"), (0.0009 * 2 * end * near) / (end - near));
    gl.uniform3fv(this.at("colour"), colour("--part-edge"));
    gl.depthMask(false);
    for (const d of this.drawn) {
      gl.bindVertexArray(d.lines.array);
      gl.drawArrays(gl.LINES, 0, d.lines.count);
    }
    gl.depthMask(true);
    if (this.cutAt) {
      // The cut hides the lines on the far side of what is cut.
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.FRONT);
      gl.depthFunc(gl.EQUAL);
      gl.uniform1i(this.at("lit"), 1);
      gl.uniform1f(this.at("nearer"), 0);
      faces();
      gl.disable(gl.CULL_FACE);
      gl.depthFunc(gl.LESS);
    }
    // From below, the grid would lie in front of the feet.
    if (this.tilt >= 0) this.paintLines(seen, colour("--bed-line"), this.floor);
    this.paintLines(seen, colour("--soft"), this.sizes);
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
        const before = this.zoom;
        this.closer(times);
        if (!at) return;
        // What is under the pointer stays there.
        const { left, top, width, height } = canvas.getBoundingClientRect();
        const share = before / this.zoom - 1;
        move((at.x - left - width / 2) * share, (at.y - top - height / 2) * share);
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
          this.aimed(undefined);
          canvas.title = "";
        } else if (!this.following) {
          // Once before the next frame, however far the pointer went.
          this.following = true;
          requestAnimationFrame(() => {
            this.following = false;
            this.follow();
          });
        }
      },
      twice: () => {
        this.look("home");
      },
    });
  }
}

/** Where a solid begins, seen the way its layers grew. */
function lowestAlong(positions: Float32Array, [x, y, z]: Readonly<V3>): number {
  let least = Infinity;
  for (let i = 0; i < positions.length; i += 3)
    least = Math.min(
      least,
      x * (positions[i] ?? 0) + y * (positions[i + 1] ?? 0) + z * (positions[i + 2] ?? 0),
    );
  return least;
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

/** The lines of print beds, each from its middle on, with its rim. */
function bedLines(beds: readonly Bed[], square: number): Float32Array {
  return new Float32Array(
    beds.flatMap(({ middle: [mx, my], size }) => {
      const [x, y] = [size[0] / 2, size[1] / 2];
      const lines = (half: number) => {
        const n = Math.floor(half / square - 1e-6);
        return [-half, ...Array.from({ length: 2 * n + 1 }, (_, i) => (i - n) * square), half];
      };
      return [
        ...lines(x).flatMap((v) => [mx + v, my - y, -0.05, mx + v, my + y, -0.05]),
        ...lines(y).flatMap((v) => [mx - x, my + v, -0.05, mx + x, my + v, -0.05]),
      ];
    }),
  );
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

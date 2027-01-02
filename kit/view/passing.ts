// How much material light passes on its way from a lamp, measured in the finished triangles by
// the graphics card: seen from the lamp, each face that light leaves a solid through adds its
// distance, and each it enters by takes its own away. What is left is the material between, in
// any order of drawing, however many holes there are. It is made once for what is shown.
import { THROUGH, type Hides } from "../print/film.ts";
import type { Mesh } from "./meshes.ts";
import { program } from "./program.ts";
import {
  aside,
  cross,
  dot,
  look,
  multiply,
  shining,
  STAYS,
  unit,
  type Matrix,
  type V3,
} from "./space.ts";

/** A light in or behind the solids. */
export type Light = (
  | {
      /** Where it is, in mm, and how far from it its light is as bright as usual. */
      from: V3;
      usual: number;
    }
  /** The way it goes, from a bright surface behind flat pieces: the same everywhere. */
  | { way: V3 }
) & {
  /** How thick the wall is that a slicer makes of full solids, in mm; else it is measured. */
  wall?: number;
};

/** What has to be known of a solid. */
interface Shades {
  faces: Mesh;
  stand: Matrix | undefined;
  hides: Hides;
}

/** How many points wide the pictures are: one for each side of a cube around the lamp, or one. */
const SIDE = 512;
const FLAT = 1536;
/** The places for pictures that the shader takes them from. */
const AT = { cubeSum: 5, cubeCount: 6, flatSum: 7, flatCount: 8 } as const;

const VERTEX = `#version 300 es
in vec3 at; uniform mat4 view, stand; out vec3 place;
void main() { vec4 p = stand * vec4(at, 1); place = p.xyz; gl_Position = view * p; }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 place; uniform vec3 from, way; uniform bool flatly; uniform float mean; uniform vec4 hides;
layout(location = 0) out vec4 sum; layout(location = 1) out vec4 count;
void main() {
  float far = flatly ? dot(place, way) : distance(place, from);
  // Less what is about the same for all, as large numbers lose what is small. For a closed solid
  // that cancels out; the second picture gives it back where the lamp is within one.
  count = gl_FrontFacing ? -hides : hides;
  sum = count * (far - mean);
}`;

/**
 * How the cube is turned: by odd angles, so that no usual shape has corners just level with the
 * lamp as one of its sides sees it. Browsers that draw without a graphics card get the distances
 * of large faces wrong there, by far more than their thickness.
 */
const TURNED: readonly [V3, V3, V3] = (() => {
  const [a, b] = [0.37, 0.53];
  const [x, y]: [V3, V3] = [
    [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), -Math.sin(b)],
    unit([-Math.sin(a), Math.cos(a), 0]),
  ];
  const z = cross(x, y);
  const [c, s] = [Math.cos(0.29), Math.sin(0.29)];
  const mixed = (p: number, q: number): V3 => [
    p * y[0] + q * z[0],
    p * y[1] + q * z[1],
    p * y[2] + q * z[2],
  ];
  return [x, mixed(c, s), mixed(-s, c)];
})();

/** For a shader: what lies on the way to a place, and how much light is left of it. */
export const PASSING = `${THROUGH}
precision highp samplerCube;
uniform samplerCube cubeSum, cubeCount; uniform sampler2D flatSum, flatCount;
uniform mat3 turnedBy; uniform vec3 lightFrom, lightWay; uniform mat4 flatView; uniform bool flatly; uniform float mean, usual;
vec4 passed(vec3 p) {
  if (flatly) {
    vec2 at = (flatView * vec4(p, 1)).xy * 0.5 + 0.5;
    return max(textureLod(flatSum, at, 0.0) + textureLod(flatCount, at, 0.0) * mean, 0.0);
  }
  vec3 d = (p - lightFrom) * turnedBy;
  return max(textureLod(cubeSum, d, 0.0) + textureLod(cubeCount, d, 0.0) * mean, 0.0);
}`;

const turned = ([x, y, z]: V3): V3 => {
  const [a, b, c] = TURNED;
  return [0, 1, 2].map((i) => x * (a[i] ?? 0) + y * (b[i] ?? 0) + z * (c[i] ?? 0)) as unknown as V3;
};
/** The sides of a cube as the graphics card has them: where each looks, and what is up there. */
const SIDES: readonly (readonly [V3, V3])[] = (
  [
    [
      [1, 0, 0],
      [0, -1, 0],
    ],
    [
      [-1, 0, 0],
      [0, -1, 0],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [0, -1, 0],
      [0, 0, -1],
    ],
    [
      [0, 0, 1],
      [0, -1, 0],
    ],
    [
      [0, 0, -1],
      [0, -1, 0],
    ],
  ] as const
).map(([to, up]) => [turned(to), turned(up)]);

interface Made {
  kind: "cube" | "flat";
  sum: WebGLTexture;
  count: WebGLTexture;
}

export class Passing {
  /** Why it cannot be measured here, in words for the user; undefined where it can. */
  readonly fault: string | undefined;
  private readonly gl: WebGL2RenderingContext;
  /** Whether numbers of 32 bits can be added up and read between points; else they have 16. */
  private readonly fine: boolean;
  private readonly frame: WebGLFramebuffer;
  private program: WebGLProgram | undefined;
  private made: Made | undefined;
  private of: readonly unknown[] = [];
  private light: Light | undefined;
  private mean = 0;
  private view: number[] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    // Each has to be asked for, or it stays off.
    const floats = gl.getExtension("EXT_color_buffer_float") !== null;
    const blend = gl.getExtension("EXT_float_blend") !== null;
    const between = gl.getExtension("OES_texture_float_linear") !== null;
    this.fault = floats ? undefined : "This browser cannot show the light.";
    this.fine = blend && between;
    this.frame = gl.createFramebuffer();
  }

  /** Measures anew where the solids, their filaments or the light are others than before. */
  measure(light: Light, solids: readonly Shades[], middle: V3, r: number): void {
    const { gl } = this;
    if (this.fault !== undefined) throw new Error(this.fault);
    const flat = "way" in light;
    const way = flat ? unit(light.way) : ([0, 0, 0] as const);
    const from = flat ? middle : light.from;
    const of = [
      ...[flat, ...way, ...from, ...middle, r, light.wall !== undefined],
      ...solids.flatMap(({ faces, stand, hides: { swallows, scatters } }) => [
        ...[faces.array, faces.count, stand?.join(), ...swallows, scatters],
      ]),
    ];
    this.light = light;
    if (this.of.length === of.length && of.every((v, i) => v === this.of[i])) return;
    this.of = of;
    const off = Math.hypot(...middle.map((v, i) => v - (from[i] ?? 0)));
    this.mean = flat ? dot(middle, way) : Math.max(off, 0.6 * r);
    this.view = flat ? shining([-way[0], -way[1], -way[2]], middle, r) : [];
    const { sum, count } = this.pictures(flat ? "flat" : "cube");
    const size = flat ? FLAT : SIDE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.viewport(0, 0, size, size);
    this.program ??= program(gl, VERTEX, FRAGMENT, ["at"]);
    gl.useProgram(this.program);
    const at = (name: string) => gl.getUniformLocation(this.program ?? 0, name);
    gl.uniform3fv(at("from"), from);
    gl.uniform3fv(at("way"), way);
    gl.uniform1i(at("flatly"), flat ? 1 : 0);
    gl.uniform1f(at("mean"), this.mean);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    const wide = lensOfCube(0.05, off + r + 1);
    const views = flat ? [this.view] : SIDES.map(([to, up]) => multiply(wide, look(from, to, up)));
    views.forEach((view, i) => {
      const side = flat ? gl.TEXTURE_2D : gl.TEXTURE_CUBE_MAP_POSITIVE_X + i;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, side, sum, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, side, count, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // Where the wall is given nothing has to be measured.
      if (light.wall !== undefined) return;
      gl.uniformMatrix4fv(at("view"), false, view);
      for (const { faces, stand, hides } of solids) {
        gl.uniformMatrix4fv(at("stand"), false, stand ?? STAYS);
        gl.uniform4f(at("hides"), ...hides.swallows, hides.scatters);
        gl.bindVertexArray(faces.array);
        gl.drawElements(gl.TRIANGLES, faces.count, gl.UNSIGNED_INT, 0);
      }
    });
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Gives a program with `PASSING` in it what was measured. */
  give(at: (name: string) => WebGLUniformLocation | null): void {
    const { gl, light, made } = this;
    if (!light || !made) throw new Error("no light was measured");
    const flat = "way" in light;
    for (const [name, place] of Object.entries(AT)) gl.uniform1i(at(name), place);
    for (const [target, place, picture, kind] of [
      [gl.TEXTURE_CUBE_MAP, AT.cubeSum, made.sum, "cube"],
      [gl.TEXTURE_CUBE_MAP, AT.cubeCount, made.count, "cube"],
      [gl.TEXTURE_2D, AT.flatSum, made.sum, "flat"],
      [gl.TEXTURE_2D, AT.flatCount, made.count, "flat"],
    ] as const) {
      gl.activeTexture(gl.TEXTURE0 + place);
      gl.bindTexture(target, made.kind === kind ? picture : null);
    }
    gl.uniform1i(at("flatly"), flat ? 1 : 0);
    gl.uniform3fv(at("lightFrom"), flat ? [0, 0, 0] : light.from);
    gl.uniform3fv(at("lightWay"), flat ? unit(light.way) : [0, 0, 0]);
    gl.uniformMatrix3fv(at("turnedBy"), false, TURNED.flat());
    gl.uniform1f(at("usual"), flat ? 1 : light.usual);
    gl.uniform1f(at("mean"), this.mean);
    if (flat) gl.uniformMatrix4fv(at("flatView"), false, this.view);
  }

  /** What was measured on the way to a place: what 1 mm does, times the thickness. Slow. */
  at(place: V3): Hides {
    const { gl, light, made } = this;
    if (!light || !made) throw new Error("no light was measured");
    let [side, size]: [number, number] = [gl.TEXTURE_2D, FLAT];
    let on: readonly number[];
    if ("way" in light) {
      const along = (row: number) =>
        [...place, 1].reduce((sum, n, i) => sum + n * (this.view[row + 4 * i] ?? 0), 0);
      on = [along(0), along(1)];
    } else {
      const d = place.map((n, i) => n - (light.from[i] ?? 0)) as [number, number, number];
      const i = SIDES.reduce(
        (best, [to], n) => (dot(d, to) > dot(d, SIDES[best]?.[0] ?? to) ? n : best),
        0,
      );
      const [to, up] = SIDES[i] ?? [d, d];
      on = [dot(d, aside(to, up)) / dot(d, to), dot(d, up) / dot(d, to)];
      [side, size] = [gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, SIDE];
    }
    const [x, y] = on.map((n) =>
      Math.min(size - 1, Math.max(0, Math.floor((n * 0.5 + 0.5) * size))),
    ) as [number, number];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    const [sum, count] = [made.sum, made.count].map((picture, i) => {
      const to = gl.COLOR_ATTACHMENT0 + i;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, to, side, picture, 0);
      gl.readBuffer(to);
      const point = new Float32Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, point);
      return point;
    }) as [Float32Array, Float32Array];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const [r, g, b, scatters] = [...sum].map((n, i) =>
      Math.max(0, n + (count[i] ?? 0) * this.mean),
    ) as [number, number, number, number];
    return { swallows: [r, g, b], scatters };
  }

  private pictures(kind: Made["kind"]): Made {
    const { gl, made } = this;
    if (made?.kind === kind) return made;
    for (const old of made ? [made.sum, made.count] : []) gl.deleteTexture(old);
    const [target, size] =
      kind === "flat" ? [gl.TEXTURE_2D, FLAT] : ([gl.TEXTURE_CUBE_MAP, SIDE] as const);
    const picture = (format: number) => {
      const one = gl.createTexture();
      gl.bindTexture(target, one);
      gl.texStorage2D(target, 1, format, size, size);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ] as const)
        gl.texParameteri(target, k, v);
      return one;
    };
    return (this.made = {
      kind,
      sum: picture(this.fine ? gl.RGBA32F : gl.RGBA16F),
      count: picture(gl.RGBA16F),
    });
  }
}

/** Sees a quarter of the way around, each way. */
function lensOfCube(near: number, far: number): Matrix {
  const deep = near - far;
  // prettier-ignore
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, (far + near) / deep, -1, 0, 0, (2 * far * near) / deep, 0];
}

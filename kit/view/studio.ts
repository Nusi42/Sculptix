// Solids as they come off the printer: layers, sheen and soft shadows, on a table or a
// print bed. While the view moves, one picture is drawn at once, with soft shadows that are
// guessed from few pictures of them. At rest many are averaged, each from a place a little
// beside and with other light: that smooths the edges and gives the true shadows. The first
// is as near to those as it can be, or the shadows would flicker with every move.
import { FINISHES, hex, linear, unlinear, type Finish, type Rgb } from "../print/colour.ts";
import { guessedDistance, hides, type Hides } from "../print/film.ts";
import { LINE, type Runs } from "../print/spool.ts";
import type { Mesh } from "./meshes.ts";
import { program } from "./program.ts";
import { Passing, PASSING, type Light } from "./passing.ts";
import { multiply, shining, STAYS, type Matrix, type V3 } from "./space.ts";

/** How many pictures the finished one is made of, and after how many it may do on a slow device. */
const PICTURES = 48;
const ENOUGH = 8;
/** How long a slow device may go on, in ms. */
const PATIENCE = 2500;
/** The shadows are pictures of this size. */
const SHADOW = 1536;
/** How far the lamp reaches to each side, in radians. */
const LAMP = 0.08;
/** For the picture drawn at once: from how many places the sky and the lamp shine, */
const SKIES = 12;
const SPREAD = 16;
/** and how large the pictures of the sky's shadows are. They stay while only the view moves. */
const SKY = 1024;
/** How far each of them is blurred, as a part of its picture. */
const BLUR = 0.03;

const CUT = "uniform vec4 cut;";
const DEPTH_VERTEX = `in vec3 at; uniform mat4 light, stand; out vec3 place;
void main() { place = at; gl_Position = light * stand * vec4(at, 1); }`;
const DEPTH_FRAGMENT = `precision highp float; in vec3 place;
#ifdef CUT
${CUT}
void main() { if (dot(place, cut.xyz) > cut.w) discard; }
#else
void main() {}
#endif`;

const VERTEX = `in vec3 at; in vec4 up;
uniform mat4 view, stand; out vec3 place; out vec3 normal;
void main() { place = at; normal = up.xyz; gl_Position = view * stand * vec4(at, 1); }`;

/** A print is cut into at most one tile more than this, each way. */
const MOST_SEAMS = 32;

/** Two directions across the one the layers grew. The same as `a_across` in the shader `RUNS`. */
function acrossOf([x, y, z]: Readonly<V3>): [V3, V3] {
  const [p, q, r] = Math.abs(x) < 0.7 ? [0, z, -y] : [-z, 0, x];
  const long = Math.hypot(p, q, r);
  const a: V3 = [p / long, q / long, r / long];
  return [a, [y * a[2] - z * a[1], z * a[0] - x * a[2], x * a[1] - y * a[0]]];
}
/**
 * For a shader: the colour of a place in a layer. On a wall only the outermost line is seen,
 * which goes once around the part, from the back on; on what lies flat the lines lie beside
 * each other, over all that is left of the layer.
 */
export const RUNS = `
uniform sampler2D bands; // the layers side by side, what each takes from the spool upwards
uniform vec4 around; // the part's middle across the layers, and half its size
vec3 a_across(vec3 grew) {
  return normalize(abs(grew.x) < 0.7 ? cross(grew, vec3(1, 0, 0)) : cross(grew, vec3(0, 1, 0)));
}
vec3 sampled(int layer, float at) {
  float y = clamp(at, 0.0, 1.0) * float(textureSize(bands, 0).y - 1);
  int low = int(floor(y));
  vec3 one = texelFetch(bands, ivec2(layer, low), 0).rgb;
  if (y == float(low)) return one;
  return mix(one, texelFetch(bands, ivec2(layer, low + 1), 0).rgb, y - float(low));
}
vec3 painted(vec3 at, vec3 grew, int layer, float side) {
  ivec2 size = textureSize(bands, 0);
  int n = clamp(layer, 0, size.x - 1);
  if (size.y == 1) return sampled(n, 0.0);
  vec3 a = a_across(grew);
  vec2 on = vec2(dot(at, a), dot(at, cross(grew, a))) - around.xy;
  float outer = texelFetch(bands, ivec2(n, 0), 0).a;
  outer *= outer;
  float turn = length(on) > 1e-4 ? atan(-on.y, -on.x) / 6.283185 + 0.5 : 0.5;
  // Crosswise from layer to layer.
  float beside = (on.x + on.y * float((layer & 1) * 2 - 1)) / max(around.z + around.w, 1e-4) * 0.5 + 0.5;
  return mix(sampled(n, mix(outer, 1.0, clamp(beside, 0.0, 1.0))), sampled(n, turn * outer), side);
}`;

/** The finishes in the shader, by their names in capitals. */
const FINISH = FINISHES.map((name, i) => `#define ${name.toUpperCase()} ${i}`).join("\n");

const FRAGMENT = `${FINISH}
precision highp float; precision highp sampler2D; precision highp sampler2DShadow; precision highp sampler2DArrayShadow;
#define MOST_SEAMS ${MOST_SEAMS}
#define SKIES ${SKIES}
#define SPREAD ${SPREAD}
#define BLUR ${BLUR.toFixed(3)}
#define LINE ${LINE}
in vec3 place; in vec3 normal; // as the solid has them itself, before it is stood anywhere
uniform mat4 sunView, skyView, stand;
uniform vec3 colour, eye, sun, sky, centre, table;
uniform sampler2DShadow sunMap, skyMap;
uniform bool first; // drawn at once: many lights in one picture
uniform mat4 skyViews[SKIES]; uniform vec3 skyWays[SKIES]; uniform sampler2DArrayShadow skies;
uniform sampler2D sunDepth; uniform vec2 spread[SPREAD]; // where on the lamp, in radians
uniform float off, reach, over;
uniform vec3 grew; // the way the layers grew
uniform vec3 layers; // where they begin that way, how high the first one is, and the others
uniform bool banded; // the filament changes its colour, see RUNS
${RUNS}
uniform int finish; // the place in FINISHES
uniform vec3 seams[MOST_SEAMS]; uniform ivec3 seamCount;
uniform bool ground; uniform vec4 bed; uniform float square; // its middle and half its size; none is a table
uniform float glow; uniform vec3 glowing; uniform bool boxed; uniform vec3 middle; uniform mat3 box;
#ifdef CUT
${CUT}
#endif
#ifdef LIGHT
${PASSING}
uniform vec4 within; // what the wall does that the slicer makes, where it is given
uniform bool walled; uniform float moved; // another number for each picture
/** A warm LED, and what is left of the light in the room. */
const vec3 WARM = vec3(1.0, 0.52, 0.19), ROOM = vec3(0.016, 0.018, 0.022);
#endif
out vec4 pixel;

float lit(sampler2DShadow map, mat4 to, vec3 p, vec3 n, float far) {
  vec4 q = to * vec4(p + n * far, 1);
  return texture(map, q.xyz * 0.5 + 0.5);
}
/** Another number for each point of the screen, spread so evenly that what it blurs looks smooth. */
float dither() { return fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); }
mat2 turned(float by) { float w = 6.2831853 * by; return mat2(cos(w), sin(w), -sin(w), cos(w)); }
/** How much of the lamp is seen: its shadows are the softer, the farther what throws them is. */
float lamp(vec3 p, vec3 n) {
  vec3 at = (sunView * vec4(p + n * off, 1)).xyz * 0.5 + 0.5;
  float far = 0.0, some = 0.0, all = 0.0;
  mat2 way = turned(dither()); // or each of the few would throw an edge of its own
  for (int i = 0; i < SPREAD; i++) {
    float d = at.z - texture(sunDepth, at.xy + spread[i] * 0.5).r;
    if (d > 0.0) { far += d; some++; }
  }
  if (some == 0.0) return 1.0;
  for (int i = 0; i < SPREAD; i++) all += texture(sunMap, vec3(at.xy + way * spread[i] * far / some, at.z));
  return all / float(SPREAD);
}
float grain(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z);
}
/** A line at every step, as wide as said, that fades where it gets finer than the screen. */
float line(vec2 p, float every, float wide) {
  vec2 w = max(fwidth(p), 1e-5); vec2 d = abs(fract(p / every - 0.5) - 0.5) * every;
  vec2 on = (1.0 - smoothstep(vec2(wide * 0.5), vec2(wide * 0.5) + w, d)) * min(vec2(1), wide / w);
  return max(on.x, on.y) * (1.0 - smoothstep(0.2, 0.5, max(w.x, w.y) / every));
}
/** What a studio looks like in a mirror: a wide lamp, a window, a bright floor. */
vec3 studio(vec3 d, float rough) {
  float soft = 0.08 + rough * 0.9;
  vec3 all = mix(vec3(0.20, 0.19, 0.18), vec3(0.62, 0.65, 0.70), smoothstep(-0.5, 0.9, d.z * over));
  float lamp = smoothstep(1.0 - soft, 1.0, dot(d, sun));
  vec3 across = normalize(cross(sun, vec3(0, 0, 1)));
  float window = (1.0 - smoothstep(0.35, 0.35 + soft, abs(d.z - 0.25))) * smoothstep(0.55 - soft, 0.75, dot(d, across));
  return all + vec3(2.6, 2.5, 2.35) * lamp / (1.0 + rough * 3.0) + vec3(0.8, 0.9, 1.0) * window;
}
#ifdef LIGHT
/** How bright it is at a place. The light goes back and forth in there, so half of it is even. */
float bright(vec3 p) {
  if (flatly) return 1.0;
  float far = usual / max(distance(p, lightFrom), 1.0);
  return 0.35 + 0.65 * min(far * far, 4.0);
}
/** What comes from a solid: through it on the side away from the light, back from it on the other. */
vec3 shone(vec3 p, vec3 face, vec3 own, bool banded) {
  float away = dot(face, flatly ? lightWay : normalize(p - lightFrom));
  vec3 straight = own * (0.1 + 0.3 * away * away);
  // On a slant the way is longer than the wall is thick.
  vec3 left = through(walled ? within : passed(p) * clamp(abs(away), 0.35, 1.0));
  // One that changes its colour hides as much as it does on average, and shines in its own.
  if (banded) left = own / max(max(own.r, max(own.g, own.b)), 0.02) * dot(left, vec3(0.2126, 0.7152, 0.0722));
  // Beside what shines, an eye sees the little that gets through black as black.
  float much = dot(left, vec3(0.2126, 0.7152, 0.0722));
  left *= much / (much + 0.07);
  // Hardly turned to the light, a face may as well be one of the outside that leans over: light
  // goes all ways within a wall, so one becomes the other bit by bit.
  return mix(straight, left, walled ? 1.0 : smoothstep(-0.55, -0.05, away)) * WARM * bright(p);
}
/** What falls on the ground: straight through openings, and soft from the walls that shine. */
vec3 spilt(vec3 p) {
  if (flatly || walled) return vec3(0.0);
  vec3 d = p - lightFrom;
  float far = length(d), down = max(-d.z / far, 0.0);
  vec4 on = passed(p);
  vec3 all = exp(-3.0 * (on.rgb + on.a)) * down;
  vec3 a = a_across(d / far), b = cross(d / far, a), soft = vec3(0.0);
  float by = fract(dither() + moved);
  for (int i = 0; i < 8; i++) {
    vec2 aside = turned(by + float(i) * 0.618) * vec2(0.75 * sqrt((float(i) + 0.5) / 8.0), 0);
    soft += through(passed(lightFrom + d + far * (a * aside.x + b * aside.y))) / 8.0;
  }
  float less = usual / max(far, 1.0);
  return WARM * (all + 0.45 * soft) * min(less * less, 3.0);
}
#endif
void main() {
  vec3 at = place;
  vec3 p = (stand * vec4(at, 1)).xyz, own;
  // Without directions of its own, a face looks where its slope on the screen says.
  vec3 slope = normalize(cross(dFdx(p), dFdy(p)));
  vec3 n = dot(normal, normal) > 0.01 ? normalize(mat3(stand) * normal) : gl_FrontFacing ? slope : -slope;
#ifdef CUT
  gl_FragDepth = gl_FragCoord.z;
  if (!ground) {
    if (dot(at, cut.xyz) > cut.w) discard;
    // The inside of a face is only seen first through the cut: there the cut itself is
    // shown. A bit nearer, as another solid may begin just where this one ends.
    if (!gl_FrontFacing) {
      vec3 d = p - eye;
      n = mat3(stand) * cut.xyz;
      p = eye + d * (cut.w + dot(n, stand[3].xyz) - dot(n, eye)) / dot(n, d);
      at = (p - stand[3].xyz) * mat3(stand);
      gl_FragDepth -= 1e-5;
    }
  }
#endif
  vec3 v = normalize(eye - p), face = n;
#ifdef LIGHT
  float marked = 0.0, seam = 1.0;
#endif
  float rough, sheen = 1.0, silk = 0.0, clear = 0.0, bump = 1.0, alpha = 1.0;
  if (ground) {
    n = face = vec3(0, 0, 1);
    if (bed.z > 0.0) {
      vec2 on = p.xy - bed.xy;
      vec2 q = abs(on) - bed.zw + 6.0;
      float edge = length(max(q, 0.0)) - 6.0;
      alpha = 1.0 - smoothstep(-0.5, 0.5, edge / max(fwidth(edge), 1e-4));
      if (alpha <= 0.0) discard;
      float fine = 1.0 - smoothstep(0.15, 0.8, fwidth(p.x) + fwidth(p.y));
      own = vec3(0.089, 0.086, 0.082) * (1.0 + 0.55 * fine * (grain(floor(on * 5.0)) - 0.5));
      own = mix(own, vec3(0.30), 0.6 * line(on, square, 0.3));
      own = mix(own, vec3(0.50), 0.6 * line(on, square * 5.0, 0.45));
      rough = 0.62;
    } else {
      own = pow(table, vec3(2.2));
      own *= mix(1.0, own.g < 0.3 ? 1.9 : 0.7, line(p.xy, square, 0.35));
      alpha = 1.0 - smoothstep(0.55, 1.45, length(p.xy - centre.xy) / reach);
      rough = 0.75;
    }
  } else {
    vec3 q = abs((at - middle) * box);
    bool on = !boxed || max(q.x, max(q.y, q.z)) <= 1.0;
    vec3 way = mat3(stand) * grew;
    float side = smoothstep(0.02, 0.35, 1.0 - abs(dot(n, way)));
    // Round strands on top of each other. What faces up belongs to the layer below it.
    float high = dot(at, grew) - layers.x - 0.02 * dot(n, way);
    float f = high < layers.y ? high / layers.y : 1.0 + (high - layers.y) / layers.z;
    float w = fwidth(dot(at, grew)) / layers.z, seen = 1.0 - smoothstep(0.45, 1.3, w);
    vec3 paint = colour;
    if (banded) paint = painted(at, grew, int(floor(f)), side);
    own = pow(mix(paint, glowing, on ? glow : 0.0), vec3(2.2));
#ifdef LIGHT
    marked = on ? glow : 0.0;
#endif
    float t = fract(f) * 2.0 - 1.0;
    float strand = floor(f);
    // Strands beside each other on what lies flat, crosswise from layer to layer.
    vec3 a = a_across(grew);
    vec3 across = normalize(a + cross(grew, a) * (mod(strand, 2.0) * 2.0 - 1.0));
    float g = dot(at, across) / LINE, wg = fwidth(g);
    float seenFlat = (1.0 - smoothstep(0.22, 0.75, wg)) * (1.0 - side);
    float tg = fract(g) * 2.0 - 1.0;
    n = normalize(n + way * 0.95 * t * t * t * side * seen + mat3(stand) * across * 0.35 * tg * tg * tg * seenFlat);
    bump = 1.0 - 0.42 * pow(abs(t), 5.0) * side * seen - 0.2 * pow(abs(tg), 6.0) * seenFlat;
    bump *= 1.0 - 0.09 * side * (1.0 - seen);
    own *= 1.0 + side * (0.07 * (grain(vec2(strand, 3.0)) - 0.5) * seen
      + 0.06 * (grain(vec2(floor(strand / 4.0), 9.0)) - 0.5) * (1.0 - smoothstep(0.45, 1.3, w / 4.0)));
    rough = finish == MATT ? 0.95 : finish == GLOSSY ? 0.5 : finish == SILK ? 0.24 : mix(0.46, 0.34, seen);
    // Light within hides the layers a little, and so does a matt surface.
    bump = mix(1.0, bump, finish == MATT ? 0.65 : finish == GLOSSY ? 0.85 : finish == SILK ? 1.0 : 0.5);
    sheen = finish == MATT ? 0.0 : 1.0;
    silk = finish == SILK ? 1.0 : 0.0;
    clear = finish == TRANSLUCENT ? 1.0 : 0.0;
    vec3 thin = max(fwidth(at), 1e-5);
#ifdef LIGHT
    seam = own.g;
#endif
    for (int i = 0; i < max(seamCount.x, max(seamCount.y, seamCount.z)); i++) {
      vec3 off = abs(at - seams[i]) / max(thin, 0.2);
      if (i < seamCount.x) own *= mix(0.25, 1.0, smoothstep(0.5, 1.5, off.x));
      if (i < seamCount.y) own *= mix(0.25, 1.0, smoothstep(0.5, 1.5, off.y));
      if (i < seamCount.z) own *= mix(0.25, 1.0, smoothstep(0.5, 1.5, off.z));
    }
#ifdef LIGHT
    seam = own.g / max(seam, 1e-5);
#endif
  }
  float s = max(dot(n, sun), 0.0) * (first ? lamp(p, n) : lit(sunMap, sunView, p, n, off));
  // What lets light through is not as dark in its own shadow.
  s = mix(s, 0.5, 0.5 * clear);
  float open = 0.0, shade = 0.0;
  if (first) {
    float by = dither();
    for (int i = 0; i < SKIES; i++) {
      // As on the lamp: a little aside at each point, so that none has an edge. Along the face, or
      // it would lie in the shadow of its own nearer part.
      vec2 aside = turned(by + float(i) * 0.618) * vec2(BLUR * sqrt(fract(by * 7.0 + float(i) * 0.382)), 0);
      vec3 a = a_across(face), wide = vec3(skyViews[i][0].x, skyViews[i][1].x, skyViews[i][2].x);
      vec3 beside = (a * aside.x + cross(face, a) * aside.y) * 2.0 / length(wide);
      vec3 q = (skyViews[i] * vec4(p + n * off * 1.8 + beside, 1)).xyz * 0.5 + 0.5;
      float one = max(dot(n, skyWays[i]), 0.0) * texture(skies, vec4(q.xy, float(i), q.z)) * 2.0;
      one = mix(one, 1.0, 0.7 * clear);
      open += one / float(SKIES);
      shade += clamp(one + 0.35, 0.0, 1.0) / float(SKIES);
    }
  } else {
    open = mix(max(dot(n, sky), 0.0) * lit(skyMap, skyView, p, n, off * 1.4) * 2.0, 1.0, 0.7 * clear);
    shade = clamp(open + 0.35, 0.0, 1.0);
  }
  float dome = 0.5 + 0.5 * n.z * over;
  vec3 up = vec3(0.80) * open * 0.62 + 0.10 * dome;
  vec3 bounce = vec3(0.13, 0.12, 0.11) * (0.6 - 0.4 * n.z * over);
  float facing = max(dot(n, v), 0.0);
  vec3 light = vec3(1.62, 1.56, 1.46) * s + up * vec3(0.95, 1.0, 1.08) + bounce + 0.10 * facing;
  // From behind, and more at the rims, where there is less to pass.
  light += clear * vec3(1.1, 1.06, 1.0) * (0.12 + 0.75 * max(-dot(n, sun), 0.0) + 0.6 * pow(1.0 - facing, 2.0));
  // The sheen of plastic; layers smear it upright.
  float fresnel = 0.02 + 0.5 * pow(1.0 - facing, 5.0) * (1.0 - rough);
  fresnel *= 0.25 + 0.75 * sheen;
  // Silk shines in its own colour, as metal does.
  vec3 tint = mix(vec3(1.0), own / max(max(own.r, max(own.g, own.b)), 0.02), 0.92 * silk);
  vec3 mirror = fresnel * mix(vec3(1.0), tint, silk) + tint * 0.75 * silk;
  light *= 1.0 - 0.45 * silk;
  vec3 h = normalize(sun + v);
  float a = rough * rough, d = max(dot(n, h), 0.0); d = d * d * (a * a - 1.0) + 1.0;
  float shine = a * a / (3.1416 * d * d) * 0.25;
  shade = mix(1.0, shade, 0.6);
  vec3 all = own * light * bump + mirror * studio(reflect(-v, n), rough) * shade * bump + 0.36 * (0.4 + 0.6 * sheen + 2.0 * silk) * tint * shine * s;
#ifdef LIGHT
  vec3 shines = ground ? own * spilt(p) : shone(p, face, own, banded) * seam * mix(1.0, bump, 0.7);
  shines = mix(shines, pow(glowing, vec3(2.2)), 0.6 * marked);
  // The same exposure for all: what lets little through stays dark.
  all = 1.0 - exp(-4.6 * (all * ROOM + shines));
#else
  // So that what lies flat in the light has the colour of its filament.
  all *= 0.62;
  all = all * (1.0 + all / 6.0) / (1.0 + all * 0.42);
#endif
  pixel = vec4(pow(clamp(all, 0.0, 1.0), vec3(1.0 / 2.2)) * alpha, alpha);
}`;
const FULL_VERTEX = `out vec2 uv; uniform float part;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p * part; gl_Position = vec4(p * 2.0 - 1.0, 0, 1); }`;
const FULL_FRAGMENT = `precision highp float; in vec2 uv; uniform sampler2D from; out vec4 pixel;
void main() { pixel = texture(from, uv); }`;
const CHANGE_FRAGMENT = `precision highp float; in vec2 uv; uniform sampler2D from, before, rest; out vec4 pixel;
void main() { pixel = clamp(texture(rest, uv) + texture(from, uv) - texture(before, uv), 0.0, 1.0); }`;

/** Which way a plane looks, and how far from 0, 0, 0 it lies that way, in mm. */
export type Plane = readonly [x: number, y: number, z: number, far: number];

/** A solid as it is drawn. All but `stand` is said as the solid lies for itself. */
export interface Body {
  /** One without directions looks as its faces lie: for large meshes, that saves memory. */
  faces: Mesh;
  /** Turns and moves it to where it stands, without another size; undefined leaves it. */
  stand: Matrix | undefined;
  /** Red, green and blue from 0 to 1, or colours for its layers, see `bandsOf` and `runsOf`. */
  colour: V3 | Bands;
  /** What its surface is like; matt unless it says so. */
  finish?: Finish | undefined;
  /** Through how many mm a tenth of the light gets; guessed from its colour unless it is said. */
  distance?: number | undefined;
  /** The way its layers grew, where they begin that way, and how high they are. */
  layers: { grew: V3; from: number; first: number; height: number };
  /** What lies beyond this plane is cut away. */
  cut: Plane | undefined;
  /** Where it is cut into tiles for the printer: lines across x, y and z of the piece as it was printed. */
  seams: { x: readonly number[]; y: readonly number[]; z?: readonly number[] } | undefined;
  /** How much of the other colour it has, and the box that is limited to. */
  glow: number;
  box: { middle: V3; sides: readonly number[] } | undefined;
}

/** What 1 mm of it does to light. */
function hidesOf({ colour, finish = "matt", distance }: Body): Hides {
  const mean = "picture" in colour ? colour.mean : colour;
  const rgb = mean.map((v) => Math.round(255 * v)) as unknown as Rgb;
  return hides(rgb, distance ?? guessedDistance(hex(rgb), finish));
}

/** The colours of a print whose filament changes, from the first layer up. */
export interface Bands {
  picture: WebGLTexture;
  /** What they are on average. */
  mean: V3;
  /** Where the solid's middle is across its layers, and half its size there. */
  around: readonly [number, number, number, number];
}
/** One colour for each layer. */
export const bandsOf = (gl: WebGL2RenderingContext, colours: readonly V3[]): Bands => ({
  picture: layersOf(gl, {
    layers: colours.length,
    steps: 1,
    data: new Uint8Array(colours.flatMap((c) => [...c.map((v) => Math.round(v * 255)), 255])),
  }),
  mean: meanOf(colours.map(([r, g, b]) => [255 * r, 255 * g, 255 * b])),
  around: [0, 0, 0, 0],
});
/** The mean of some colours from 0 to 255, as one from 0 to 1. */
function meanOf(all: readonly Rgb[]): V3 {
  const mean = (i: 0 | 1 | 2) =>
    unlinear(all.reduce((sum, c) => sum + linear(c[i]), 0) / Math.max(1, all.length)) / 255;
  return [mean(0), mean(1), mean(2)];
}
/** The colours along the filament in each layer of a solid that grew this way. */
export function runsOf(
  gl: WebGL2RenderingContext,
  runs: Runs,
  positions: Float32Array,
  grew: Readonly<V3>,
): Bands {
  const [a, b] = acrossOf(grew).map((way) => {
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
      const at =
        (positions[i] ?? 0) * way[0] +
        (positions[i + 1] ?? 0) * way[1] +
        (positions[i + 2] ?? 0) * way[2];
      low = Math.min(low, at);
      high = Math.max(high, at);
    }
    return low > high ? [0, 0] : [(low + high) / 2, (high - low) / 2];
  }) as [[number, number], [number, number]];
  const { data } = runs;
  const mean = meanOf(
    Array.from({ length: data.length / 4 }, (_, i) => [
      ...[data[4 * i] ?? 0, data[4 * i + 1] ?? 0, data[4 * i + 2] ?? 0],
    ]) as unknown as Rgb[],
  );
  return { picture: layersOf(gl, runs), mean, around: [a[0], b[0], a[1], b[1]] };
}
function layersOf(gl: WebGL2RenderingContext, { layers, steps, data }: Runs): WebGLTexture {
  const most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  if (layers === 0 || layers > most)
    throw new Error(`cannot show ${layers} colours one above the other`);
  const picture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, picture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, layers, steps, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return picture;
}

/** A print bed: its middle and its size, in mm. */
export interface Bed {
  middle: readonly [x: number, y: number];
  size: readonly [wide: number, deep: number];
}

export interface Scene {
  bodies: readonly Body[];
  /** How far they reach where they stand. */
  low: V3;
  high: V3;
  /** What they stand on; no bed is a table. */
  beds: readonly Bed[];
  /** How wide the squares of the bed or the table are, in mm. */
  square: number;
  table: V3;
  glowing: V3;
  lens: Matrix;
  camera: Matrix;
  eye: V3;
  /** How it is looked at, see `Look`. */
  turn: number;
  tilt: number;
  /**
   * Where the lamp is: around the upright axis from x, and up from the ground, in radians.
   * Undefined lets it go with the eye.
   */
  lamp: { around: number; up: number } | undefined;
  /**
   * A light in or behind the solids: it is dark around them then, and they shine as much as they
   * let through. Look at `lightFault` first. What is cut away still counts.
   */
  light?: Light | undefined;
  /** Draws lines into the picture, with the view they are seen in. */
  lines: (view: Matrix) => void;
}

interface Picture {
  frame: WebGLFramebuffer;
  picture: WebGLTexture;
}
interface Targets {
  width: number;
  height: number;
  many: WebGLFramebuffer;
  buffers: WebGLRenderbuffer[];
  /**
   * The newest picture, the one drawn at once, the average of the others, and that of the
   * first few of them. Once all are done, `first` keeps their average.
   */
  one: Picture;
  first: Picture;
  sum: Picture;
  early: Picture;
}
interface Made {
  program: WebGLProgram;
  at: (name: string) => WebGLUniformLocation | null;
}

/** Numbers that fill 0 to 1 evenly however many are taken. */
export function even(i: number, base: number): number {
  let [share, sum] = [1, 0];
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    share /= base;
    sum += share * (n % base);
  }
  return sum;
}

export class Studio {
  private readonly gl: WebGL2RenderingContext;
  private readonly made = new Map<string, Made>();
  private readonly maps: Picture[];
  /** The shadows of the sky for the picture drawn at once, and what they are of. */
  private readonly skies: { frame: WebGLFramebuffer; picture: WebGLTexture };
  private under: { of: readonly unknown[]; views: number[]; ways: number[] } | undefined;
  /** Reads how far the lamp sees, not only whether something is farther. */
  private readonly depths: WebGLSampler;
  private readonly floor: { array: WebGLVertexArrayObject; buffer: WebGLBuffer };
  private readonly averages: boolean;
  private targets: Targets | undefined;
  /** How many pictures there are of what is shown, and since when, in ms. */
  private done = 0;
  private since = 0;
  /** Whether the old picture stays, and only gets what is another in the new one. */
  private quiet = false;
  /** Whether there is an old picture to keep, of this same view. */
  private settled = false;
  /** How long one picture takes in ms, and how fine it may be for that while it moves. */
  private cost = 16;
  private share = 1;
  /** How much of its width the picture drawn at once fills. */
  private filled = 1;
  private readonly passing: Passing;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.averages = gl.getExtension("EXT_color_buffer_float") !== null;
    this.passing = new Passing(gl);
    this.maps = [0, 1].map(() => {
      const picture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, picture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
        [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
      ] as const)
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, picture, 0);
      return { frame, picture };
    });
    const skies = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, skies);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT16, SKY, SKY, SKIES);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
      [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    this.skies = { frame: gl.createFramebuffer(), picture: skies };
    this.depths = gl.createSampler();
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.NONE],
    ] as const)
      gl.samplerParameteri(this.depths, k, v);
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.floor = { array, buffer };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Why a light cannot be shown here, in words for the user; undefined where it can. */
  get lightFault(): string | undefined {
    return this.passing.fault;
  }

  /** What lies on the way from the light to a place in the scene drawn last. Slow, for tests. */
  passedAt(place: V3): Hides {
    return this.passing.at(place);
  }

  /** Begins anew. `quiet` is for a small change of what is shown, such as another colour. */
  begin(quiet: boolean): void {
    this.quiet = quiet && this.averages && this.settled && this.cost < 40;
    this.done = 0;
  }

  /** How long to wait for the next picture, in ms; undefined when this one is as good as it gets. */
  get wait(): number | undefined {
    if (!this.averages || this.done >= PICTURES) return undefined;
    if (this.done > ENOUGH && performance.now() - this.since > PATIENCE) return undefined;
    // On a slow device not while it is still being turned.
    return this.done === 1 && this.cost > 30 ? 160 : 0;
  }

  /** The time from one picture to the next says how much the device can do. */
  took(ms: number): void {
    this.cost += (Math.min(ms, 200) - this.cost) * 0.25;
    if (this.done !== 1) return;
    if (this.cost > 32) this.share = Math.max(0.5, this.share * 0.92);
    else if (this.cost < 20) this.share = Math.min(1, this.share * 1.05);
  }

  /** The next picture, on a canvas as large as given. */
  draw(scene: Scene, width: number, height: number): void {
    const { gl } = this;
    const n = this.done++;
    if (n === 0) this.since = performance.now();
    if (n === 0 && this.quiet && this.targets?.width === width && this.targets.height === height)
      return;
    if (n === 0) this.quiet = this.settled = false;
    const targets = this.targetsFor(width, height);
    const share = n === 0 ? this.share : 1;
    if (n === 0) this.filled = share;
    const [w, h] = [Math.round(width * share), Math.round(height * share)];
    this.paint(scene, n, targets.many, w, h);
    const into = n === 0 ? targets.first : targets.one;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.many);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, into.frame);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (n > 0) this.copy(targets.one, targets.sum.frame, 1 / n, 1, width, height);
    const all = n === PICTURES - 1;
    if (this.quiet) {
      // Few pictures differ from few with the same lights only in what is another now: that
      // goes on top of the old average, so the shadows stay as they are.
      if (n === ENOUGH) this.change(targets, width, height);
      if (all) this.copy(targets.sum, null, 1, 1, width, height);
    } else {
      // The first one makes way for the better ones as slowly as those come to rest; at once
      // where a slow device would stop on the way.
      const late = n >= ENOUGH && performance.now() - this.since > PATIENCE;
      const good = late ? 1 : Math.max(0, n - ENOUGH) / (PICTURES - 1 - ENOUGH);
      if (good < 1) this.copy(targets.first, null, 1, this.filled, width, height);
      if (good > 0) this.copy(targets.sum, null, good, 1, width, height);
      if (n === ENOUGH) this.copy(targets.sum, targets.early.frame, 1, 1, width, height);
      if (all) this.copy(targets.sum, targets.first.frame, 1, 1, width, height);
      this.settled = all;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.viewport(0, 0, width, height);
  }

  private with(kind: "main" | "depth" | "full" | "change", cut: boolean, light = false): Made {
    const { gl } = this;
    const name = `${kind}${cut}${light}`;
    let made = this.made.get(name);
    if (!made) {
      const [vertex, fragment, places] = {
        main: [VERTEX, FRAGMENT, ["at", "up"]] as const,
        depth: [DEPTH_VERTEX, DEPTH_FRAGMENT, ["at"]] as const,
        full: [FULL_VERTEX, FULL_FRAGMENT, []] as const,
        change: [FULL_VERTEX, CHANGE_FRAGMENT, []] as const,
      }[kind];
      const head = `#version 300 es\n${cut ? "#define CUT\n" : ""}${light ? "#define LIGHT\n" : ""}`;
      const one = program(gl, head + vertex, head + fragment, places);
      const known = new Map<string, WebGLUniformLocation | null>();
      made = {
        program: one,
        at: (uniform) => {
          let place = known.get(uniform);
          if (place === undefined)
            known.set(uniform, (place = gl.getUniformLocation(one, uniform)));
          return place;
        },
      };
      this.made.set(name, made);
    }
    gl.useProgram(made.program);
    return made;
  }

  private targetsFor(width: number, height: number): Targets {
    const { gl, targets } = this;
    if (targets?.width === width && targets.height === height) return targets;
    if (targets) {
      gl.deleteFramebuffer(targets.many);
      for (const buffer of targets.buffers) gl.deleteRenderbuffer(buffer);
      for (const { frame, picture } of [targets.one, targets.first, targets.sum, targets.early]) {
        gl.deleteFramebuffer(frame);
        gl.deleteTexture(picture);
      }
    }
    const picture = (format: number): Picture => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
      // Halves of a float may not be blended when they are drawn larger.
      const filter = format === gl.RGBA8 ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { frame, picture: texture };
    };
    const many = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, many);
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const buffers = (
      [
        [gl.RGBA8, gl.COLOR_ATTACHMENT0],
        [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT],
      ] as const
    ).map(([format, place]) => {
      const buffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, buffer);
      return buffer;
    });
    this.targets = {
      width,
      height,
      many,
      buffers,
      one: picture(gl.RGBA8),
      first: picture(gl.RGBA8),
      sum: picture(this.averages ? gl.RGBA16F : gl.RGBA8),
      early: picture(gl.RGBA8),
    };
    return this.targets;
  }

  /** The shadows of the sky from every side, made anew only when what throws them is another. */
  private sky(scene: Scene, middle: V3, r: number, over: number) {
    const { gl, skies } = this;
    const of = [
      ...[...middle, r, over < 0],
      ...scene.bodies.flatMap(({ faces, stand, cut }) => [
        ...[faces.array, faces.count, stand?.join(), cut?.join()],
      ]),
    ];
    if (this.under?.of.length === of.length && this.under.of.every((v, i) => v === of[i]))
      return this.under;
    const ways = Array.from({ length: SKIES }, (_, i): V3 => {
      const [a, z] = [2 * Math.PI * even(i, 2), Math.max(0.05, (i + 0.5) / SKIES)];
      const flat = Math.sqrt(1 - z * z);
      return [Math.cos(a) * flat, Math.sin(a) * flat, z * (over < 0 ? -1 : 1)];
    });
    const views = ways.map((way, i) => {
      const view = shining(way, middle, r);
      gl.bindFramebuffer(gl.FRAMEBUFFER, skies.frame);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, skies.picture, 0, i);
      this.shadow(skies.frame, SKY, scene, view);
      return view;
    });
    return (this.under = { of, views: views.flat(), ways: ways.flat() });
  }

  private shadow(
    frame: WebGLFramebuffer | null,
    size: number,
    scene: Scene,
    light: readonly number[],
  ): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, size, size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3);
    for (const { faces, cut, stand } of scene.bodies) {
      const { at } = this.with("depth", cut !== undefined);
      gl.uniformMatrix4fv(at("light"), false, light);
      gl.uniformMatrix4fv(at("stand"), false, stand ?? STAYS);
      if (cut) gl.uniform4fv(at("cut"), cut);
      gl.bindVertexArray(faces.array);
      gl.drawElements(gl.TRIANGLES, faces.count, gl.UNSIGNED_INT, 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  /** The solids and what they stand on, with the light of the picture `n`. */
  private paint(
    scene: Scene,
    n: number,
    frame: WebGLFramebuffer,
    width: number,
    height: number,
  ): void {
    const { gl } = this;
    const { low, high, turn, tilt } = scene;
    const middle: V3 = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2];
    const r =
      1.05 * Math.max(1, Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    // The lamp turns with the eye, so the side that is seen is never the dark one; and it
    // sinks with it, to light what is looked at from below.
    const sinks = Math.min(1, Math.max(0, -tilt / 0.5));
    const over = 1 - 2 * sinks;
    const from = scene.lamp ?? { around: turn - Math.PI / 2 - 0.68, up: 0.86 * over };
    const first = n === 0;
    // The first picture has the lamp in its middle, and knows how large it is.
    const lamp = from.around + (first ? 0 : 2 * LAMP * (even(n, 2) - 0.5));
    const rise = from.up + (first ? 0 : 2 * LAMP * (even(n, 3) - 0.5));
    const sun: V3 = [
      Math.cos(lamp) * Math.cos(rise),
      Math.sin(lamp) * Math.cos(rise),
      Math.sin(rise),
    ];
    const [a, z] = [2 * Math.PI * even(n, 3), even(n, 2)];
    const flat = Math.sqrt(1 - z * z);
    const sky: V3 = [
      Math.cos(a) * flat,
      Math.sin(a) * flat,
      Math.max(0.05, z) * (over < 0 ? -1 : 1),
    ];
    const { light } = scene;
    if (light) {
      const solids = scene.bodies.map((body) => ({ ...body, hides: hidesOf(body) }));
      this.passing.measure(light, solids, middle, r);
    }
    const [sunView, skyView] = [shining(sun, middle, r), shining(sky, middle, r)];
    const [sunMap, skyMap] = this.maps;
    this.shadow(sunMap?.frame ?? null, SHADOW, scene, sunView);
    const under = first ? this.sky(scene, middle, r, over) : undefined;
    if (!first) this.shadow(skyMap?.frame ?? null, SHADOW, scene, skyView);

    // Moved by a part of a pixel.
    const lens = [...scene.lens];
    if (n > 0) {
      lens[8] = (lens[8] ?? 0) + (2 * (even(n, 2) - 0.5)) / width;
      lens[9] = (lens[9] ?? 0) + (2 * (even(n, 3) - 0.5)) / height;
    }
    const view = multiply(lens, scene.camera);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.maps.forEach(({ picture }, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, picture);
    });
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.skies.picture);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, sunMap?.picture ?? null);
    gl.bindSampler(4, this.depths);
    // The same for all, for each program that is needed.
    const ready = new Map<boolean, Made>();
    const main = (cut: boolean): Made => {
      const made = this.with("main", cut, light !== undefined);
      if (ready.has(cut)) return made;
      ready.set(cut, made);
      const { at } = made;
      gl.uniformMatrix4fv(at("view"), false, view);
      gl.uniformMatrix4fv(at("sunView"), false, sunView);
      gl.uniformMatrix4fv(at("skyView"), false, skyView);
      for (const [name, value] of [
        ["eye", scene.eye],
        ["sun", sun],
        ["sky", sky],
        ["centre", middle],
        ["table", scene.table],
        ["glowing", scene.glowing],
      ] as const)
        gl.uniform3fv(at(name), value);
      gl.uniform1i(at("first"), first ? 1 : 0);
      gl.uniform1i(at("skies"), 3);
      gl.uniform1i(at("sunDepth"), 4);
      if (under) {
        gl.uniformMatrix4fv(at("skyViews"), false, under.views);
        gl.uniform3fv(at("skyWays"), under.ways);
        const on = (i: number, base: number, wide: number) =>
          2 * LAMP * wide * (even(i, base) - 0.5);
        gl.uniform2fv(
          at("spread"),
          Array.from({ length: SPREAD }, (_, i) => [
            ...[on(i + 1, 2, Math.cos(rise)), on(i + 1, 3, 1)],
          ]).flat(),
        );
      }
      // As far as two points of a shadow's picture: no face throws one on itself.
      gl.uniform1f(at("off"), Math.max(0.2, (4 * r) / SHADOW));
      gl.uniform1f(at("reach"), 1.35 * r);
      gl.uniform1f(at("over"), over);
      gl.uniform1f(at("square"), scene.square);
      gl.uniform1i(at("sunMap"), 0);
      gl.uniform1i(at("skyMap"), 1);
      gl.uniform1i(at("bands"), 2);
      gl.uniform1i(at("ground"), 0);
      if (light) {
        this.passing.give(at);
        gl.uniform1i(at("walled"), light.wall === undefined ? 0 : 1);
        gl.uniform1f(at("moved"), even(n, 2));
      }
      return made;
    };
    for (const body of scene.bodies) this.paintBody(body, main(body.cut !== undefined), light);
    // From below, the ground would hide the feet.
    if (tilt >= 0) this.paintGround(scene, middle, r, main(false));
    scene.lines(view);
    gl.activeTexture(gl.TEXTURE0);
  }

  private paintBody(body: Body, { at }: Made, light: Light | undefined): void {
    const { gl } = this;
    const { faces, stand, colour, layers, cut, seams, glow, box } = body;
    gl.uniformMatrix4fv(at("stand"), false, stand ?? STAYS);
    const banded = "picture" in colour;
    gl.uniform1i(at("banded"), banded ? 1 : 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, banded ? colour.picture : null);
    if (banded) gl.uniform4fv(at("around"), colour.around);
    else gl.uniform3fv(at("colour"), colour);
    gl.uniform1i(at("finish"), FINISHES.indexOf(body.finish ?? "matt"));
    gl.uniform3fv(at("grew"), layers.grew);
    gl.uniform3f(at("layers"), layers.from, layers.first, layers.height);
    if (cut) gl.uniform4fv(at("cut"), cut);
    if (light?.wall !== undefined) {
      const { swallows, scatters } = hidesOf(body);
      const all = [...swallows, scatters].map((v) => v * (light.wall ?? 0));
      gl.uniform4fv(at("within"), all);
    }
    const [across, along, up] = [seams?.x ?? [], seams?.y ?? [], seams?.z ?? []];
    const most = Math.max(across.length, along.length, up.length);
    if (most > MOST_SEAMS) throw new Error(`cannot show ${most} seams`);
    gl.uniform3i(at("seamCount"), across.length, along.length, up.length);
    if (most > 0)
      gl.uniform3fv(
        at("seams"),
        Array.from({ length: most }, (_, i) => [across[i] ?? 0, along[i] ?? 0, up[i] ?? 0]).flat(),
      );
    gl.uniform1f(at("glow"), glow);
    gl.uniform1i(at("boxed"), box ? 1 : 0);
    if (box) {
      gl.uniform3fv(at("middle"), box.middle);
      gl.uniformMatrix3fv(at("box"), false, box.sides);
    }
    gl.bindVertexArray(faces.array);
    gl.drawElements(gl.TRIANGLES, faces.count, gl.UNSIGNED_INT, 0);
  }

  private paintGround({ low, beds }: Scene, middle: V3, r: number, { at }: Made): void {
    const { gl, floor } = this;
    const z = low[2] - 0.05;
    gl.uniformMatrix4fv(at("stand"), false, STAYS);
    gl.uniform1i(at("ground"), 1);
    gl.bindVertexArray(floor.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, floor.buffer);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const one = ([x, y]: Bed["middle"], wide: number, deep: number) => {
      const [x0, y0, x1, y1] = [x - wide, y - deep, x + wide, y + deep];
      // prettier-ignore
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, y0, z, x1, y0, z, x0, y1, z, x1, y1, z]), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    for (const { middle: at0, size } of beds) {
      const [wide, deep] = [size[0] / 2, size[1] / 2];
      gl.uniform4f(at("bed"), ...at0, wide, deep);
      one(at0, wide + 1, deep + 1);
    }
    if (beds.length === 0) {
      gl.uniform4f(at("bed"), 0, 0, 0, 0);
      one([middle[0], middle[1]], 2.1 * r, 2.1 * r);
    }
    gl.disable(gl.BLEND);
  }

  /** Shows the old average with what has changed since. */
  private change({ sum, early, first }: Targets, width: number, height: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    const { at } = this.with("change", false);
    gl.uniform1f(at("part"), 1);
    (["from", "before", "rest"] as const).forEach((name, i) => {
      gl.uniform1i(at(name), i);
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, [sum, early, first][i]?.picture ?? null);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }

  /** Lays a picture over another, `strong` from 0 to 1; `part` says how much of its width it fills. */
  private copy(
    from: Picture,
    to: WebGLFramebuffer | null,
    strong: number,
    part: number,
    width: number,
    height: number,
  ): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    if (strong < 1) {
      gl.enable(gl.BLEND);
      gl.blendColor(0, 0, 0, strong);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    }
    const { at } = this.with("full", false);
    gl.uniform1f(at("part"), part);
    gl.uniform1i(at("from"), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from.picture);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  }
}

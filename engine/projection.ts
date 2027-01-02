// Ways to lay the round world flat. All lengths are shares of the equator, y goes down, and
// the middle of a view is 0, 0. Places are given as on web maps, 0 to 1 from the west and north.
import type { Spot } from "./map.ts";
import { clamp } from "./raster.ts";

/** "web" is what the tiles are drawn in; it is no true picture of large areas. */
export const PROJECTIONS = ["web", "equal", "plate", "globe"] as const;
export type Projection = (typeof PROJECTIONS)[number];

const TURN = 2 * Math.PI;
/** In radians, of a place on web maps. */
export const latitudeOf = (y: number): number => Math.atan(Math.sinh((0.5 - y) * TURN));
// Beyond the 85° where web maps end, y goes on below 0 and above 1; a pole itself has none.
const NEAR_POLE = Math.PI / 2 - 1e-4;
/** The other way: from a latitude in radians to the place on web maps. */
export const northOf = (lat: number): number =>
  0.5 - Math.asinh(Math.tan(clamp(lat, -NEAR_POLE, NEAR_POLE))) / TURN;
/** From the west, -0.5 to 0.5 around a middle. */
const beside = (x: number) => x - Math.round(x);

// Equal Earth, by Šavrič, Patterson and Jenny (2018).
const [A1, A2, A3, A4] = [1.340264, -0.081106, 0.000893, 0.003796];
const M = Math.sqrt(3) / 2;
const TOP = Math.PI / 3;
const rise = (t: number) => t * (A1 + A2 * t ** 2 + t ** 6 * (A3 + A4 * t ** 2));
const slope = (t: number) => A1 + 3 * A2 * t ** 2 + t ** 6 * (7 * A3 + 9 * A4 * t ** 2);
/** How long a full turn is at a parameter of its latitude. */
const across = (t: number) => Math.cos(t) / (M * slope(t));
const parameter = (lat: number) => Math.asin(M * Math.sin(lat));
function parameterAt(y: number): number {
  let t = y / A1;
  for (let i = 0; i < 8; i++) t -= (rise(t) - y) / slope(t);
  return t;
}

/** How wide and high the whole world is. */
export const extentOf = (p: Projection): { wide: number; high: number } =>
  p === "equal"
    ? { wide: across(0), high: (2 * rise(TOP)) / TURN }
    : p === "plate"
      ? { wide: 1, high: 0.5 }
      : p === "globe"
        ? { wide: 2 / TURN, high: 2 / TURN }
        : { wide: 1, high: 1 };

/** How long a full turn is at the middle of a view, for one that is true there. */
export function stretchAt(p: Projection, y: number): number {
  const lat = latitudeOf(y);
  if (p === "equal") return across(parameter(lat)) / Math.cos(lat);
  return p === "globe" ? 1 : 1 / Math.cos(lat);
}

/** Where a place is in a view around a middle; undefined on the far side of a globe. */
export function placer(
  p: Projection,
  middle: Spot,
): (x: number, y: number) => [number, number] | undefined {
  if (p === "web") return (x, y) => [x - middle.x, y - middle.y];
  const at = latitudeOf(middle.y);
  if (p === "globe") {
    const [c, s] = [Math.cos(at), Math.sin(at)];
    return (x, y) => {
      const lat = latitudeOf(y);
      const lon = beside(x - middle.x) * TURN;
      const [cl, sl] = [Math.cos(lat), Math.sin(lat)];
      if (s * sl + c * cl * Math.cos(lon) < 0) return undefined;
      return [(cl * Math.sin(lon)) / TURN, -(c * sl - s * cl * Math.cos(lon)) / TURN];
    };
  }
  if (p === "plate") return (x, y) => [beside(x - middle.x), (at - latitudeOf(y)) / TURN];
  const down = rise(parameter(at));
  return (x, y) => {
    const t = parameter(latitudeOf(y));
    return [beside(x - middle.x) * across(t), (down - rise(t)) / TURN];
  };
}

/**
 * What place is at a point of a view; undefined beside the world. Its y is below 0 or above 1
 * where web maps have ended.
 */
export function finder(
  p: Projection,
  middle: Spot,
): (x: number, y: number) => [number, number] | undefined {
  if (p === "web") return (x, y) => [middle.x + x, middle.y + y];
  const at = latitudeOf(middle.y);
  if (p === "globe") {
    const [c, s] = [Math.cos(at), Math.sin(at)];
    return (x, y) => {
      const [a, b] = [x * TURN, -y * TURN];
      const far = a * a + b * b;
      if (far > 1) return undefined;
      const up = Math.sqrt(1 - far);
      const lat = Math.asin(clamp(up * s + b * c, -1, 1));
      return [middle.x + Math.atan2(a, up * c - b * s) / TURN, northOf(lat)];
    };
  }
  // Along a row only x changes.
  let [row, wide, to] = [NaN, 0, 0];
  const down = p === "equal" ? rise(parameter(at)) : at;
  return (x, y) => {
    if (y !== row) {
      row = y;
      const up = down - y * TURN;
      if (p === "plate") {
        wide = Math.abs(up) > Math.PI / 2 + 1e-9 ? -1 : 1;
        to = northOf(up);
      } else {
        const inside = Math.abs(up) <= rise(TOP) + 1e-9;
        const t = inside ? parameterAt(up) : 0;
        wide = inside ? across(t) : -1;
        to = northOf(Math.asin(clamp(Math.sin(t) / M, -1, 1)));
      }
    }
    return Math.abs(x) > wide / 2 + 1e-9 ? undefined : [middle.x + x / wide, to];
  };
}

/** Brings the middle of a view back so that no more than the world is in it. */
export function held(p: Projection, y: number, high: number): number {
  if (p === "globe") return clamp(y, 0.02, 0.98);
  const all = extentOf(p).high;
  const room = Math.max(0, (all - high) / 2);
  if (p === "web") return clamp(y, 0.5 - room, 0.5 + room);
  const lat = latitudeOf(y);
  const now = (p === "equal" ? rise(parameter(lat)) : lat) / TURN;
  const to = clamp(now, -room, room) * TURN;
  if (p === "plate") return northOf(to);
  return northOf(Math.asin(clamp(Math.sin(parameterAt(to)) / M, -1, 1)));
}

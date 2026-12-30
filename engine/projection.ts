// Ways to lay the round world flat. All lengths are shares of the equator, y goes down, and
// the middle of a view is 0, 0. Places are given as on web maps, 0 to 1 from the west and north.
import type { Spot } from "./map.ts";

/** "web" is what the tiles are drawn in; it is no true picture of large areas. */
export const PROJECTIONS = ["web", "equal", "plate", "globe"] as const;
export type Projection = (typeof PROJECTIONS)[number];

const TURN = 2 * Math.PI;
const latitude = (y: number) => Math.atan(Math.sinh((0.5 - y) * TURN));
// Beyond the 85° where web maps end, y goes on below 0 and above 1; a pole itself has none.
const NEAR_POLE = Math.PI / 2 - 1e-4;
const north = (lat: number) =>
  0.5 - Math.asinh(Math.tan(Math.max(-NEAR_POLE, Math.min(NEAR_POLE, lat)))) / TURN;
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
  const lat = latitude(y);
  if (p === "equal") return across(parameter(lat)) / Math.cos(lat);
  return p === "globe" ? 1 : 1 / Math.cos(lat);
}

/** Where a place is in a view around a middle; undefined on the far side of a globe. */
export function placer(
  p: Projection,
  middle: Spot,
): (x: number, y: number) => [number, number] | undefined {
  if (p === "web") return (x, y) => [x - middle.x, y - middle.y];
  const at = latitude(middle.y);
  if (p === "globe") {
    const [c, s] = [Math.cos(at), Math.sin(at)];
    return (x, y) => {
      const lat = latitude(y);
      const lon = beside(x - middle.x) * TURN;
      const [cl, sl] = [Math.cos(lat), Math.sin(lat)];
      if (s * sl + c * cl * Math.cos(lon) < 0) return undefined;
      return [(cl * Math.sin(lon)) / TURN, -(c * sl - s * cl * Math.cos(lon)) / TURN];
    };
  }
  if (p === "plate") return (x, y) => [beside(x - middle.x), (at - latitude(y)) / TURN];
  const down = rise(parameter(at));
  return (x, y) => {
    const t = parameter(latitude(y));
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
  const at = latitude(middle.y);
  if (p === "globe") {
    const [c, s] = [Math.cos(at), Math.sin(at)];
    return (x, y) => {
      const [a, b] = [x * TURN, -y * TURN];
      const far = a * a + b * b;
      if (far > 1) return undefined;
      const up = Math.sqrt(1 - far);
      const lat = Math.asin(Math.max(-1, Math.min(1, up * s + b * c)));
      return [middle.x + Math.atan2(a, up * c - b * s) / TURN, north(lat)];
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
        to = north(up);
      } else {
        const inside = Math.abs(up) <= rise(TOP) + 1e-9;
        const t = inside ? parameterAt(up) : 0;
        wide = inside ? across(t) : -1;
        to = north(Math.asin(Math.max(-1, Math.min(1, Math.sin(t) / M))));
      }
    }
    return Math.abs(x) > wide / 2 + 1e-9 ? undefined : [middle.x + x / wide, to];
  };
}

/** Brings the middle of a view back so that no more than the world is in it. */
export function held(p: Projection, y: number, high: number): number {
  if (p === "globe") return Math.max(0.02, Math.min(0.98, y));
  const all = extentOf(p).high;
  const room = Math.max(0, (all - high) / 2);
  if (p === "web") return Math.max(0.5 - room, Math.min(0.5 + room, y));
  const lat = latitude(y);
  const now = (p === "equal" ? rise(parameter(lat)) : lat) / TURN;
  const to = Math.max(-room, Math.min(room, now)) * TURN;
  if (p === "plate") return north(to);
  return north(Math.asin(Math.max(-1, Math.min(1, Math.sin(parameterAt(to)) / M))));
}

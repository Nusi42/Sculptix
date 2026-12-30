import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coverOf,
  drawMap,
  isWhole,
  OUTSIDE,
  partOf,
  readTile,
  spotOf,
  WATER,
  type MapSource,
  type MapView,
} from "./map.ts";
import { extentOf, finder, held, placer, PROJECTIONS, stretchAt } from "./projection.ts";
import { outlineOf } from "./outline.ts";
import { grid } from "./raster.ts";
import { plainLayer } from "./relief.ts";
import { design, square, tile } from "./testing.ts";

const places = [
  [0, 0],
  [8.7, 49.4],
  [-157.8, 21.3],
  [151.2, -33.9],
  [-68.3, -54.8],
  [25.8, 71.2],
];

test("every place that is seen is found where it was put", () => {
  for (const p of PROJECTIONS)
    for (const [lon0, lat0] of places) {
      const middle = spotOf(lon0, lat0);
      const [put, find] = [placer(p, middle), finder(p, middle)];
      const own = put(middle.x, middle.y);
      assert.ok(own && Math.hypot(...own) < 1e-9, p);
      let seen = 0;
      for (const [lon, lat] of places) {
        const { x, y } = spotOf(lon, lat);
        const at = put(x, y);
        if (!at) continue;
        seen++;
        const back = find(...at);
        assert.ok(back, `${p} ${lon} ${lat}`);
        const off = back[0] - x;
        assert.ok(Math.abs(off - Math.round(off)) < 1e-7, `${p} ${lon} ${lat} ${off}`);
        assert.ok(Math.abs(back[1] - y) < 1e-7, `${p} ${lon} ${lat}`);
      }
      assert.ok(p === "globe" ? seen < places.length : seen === places.length);
    }
});

test("Equal Earth shows equal areas, and is as wide as its authors say", () => {
  const { wide, high } = extentOf("equal");
  assert.ok(Math.abs(wide / high - 2.05458) < 1e-4, String(wide / high));
  // The whole world: 4πr² with the equator as 1.
  let inside = 0;
  const N = 400;
  const middle = spotOf(0, 0);
  const find = finder("equal", middle);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++)
      if (find(((i + 0.5) / N - 0.5) * wide, ((j + 0.5) / N - 0.5) * high)) inside++;
  assert.ok(Math.abs((inside / N ** 2) * wide * high - 1 / Math.PI) < 1e-3);
  // A degree each way at 0° and at 60°, where it has half the area.
  const area = (lat: number) => {
    const put = placer("equal", spotOf(0, 0));
    const [a, b, c] = [spotOf(10, lat), spotOf(11, lat), spotOf(10, lat + 0.01)].map((s) =>
      put(s.x, s.y),
    );
    assert.ok(a && b && c);
    return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
  };
  assert.ok(Math.abs(area(60) / area(0) - 0.5) < 1e-3, String(area(60) / area(0)));
  assert.ok(Math.abs(stretchAt("equal", 0.5) - wide) < 1e-9);
});

test("a view keeps to the world", () => {
  for (const p of ["equal", "plate"] as const) {
    const { high } = extentOf(p);
    assert.ok(Math.abs(held(p, 0.2, high) - 0.5) < 1e-6);
    const y = held(p, 0.01, high / 2);
    const top = finder(p, { x: 0.5, y })(0, -high / 4 + 1e-6);
    assert.ok(top && top[1] < 0, p);
    assert.equal(finder(p, { x: 0.5, y })(0, -high / 4 - 1e-3), undefined);
  }
});

test("the whole world is drawn from pole to pole, and nothing beside it", () => {
  const water = [{ kind: 3, is: { class: "ocean" }, lines: [square(0, 0, 2048)] }];
  let i = 0;
  const from: MapSource = {
    tiles: [
      { name: { z: 0, x: 0, y: 0 }, tile: readTile(tile({ water }), new Set(["water"])) },
      { name: { z: 0, x: -1, y: 0 }, tile: readTile(tile({ water }), new Set(["water"])) },
    ],
    heights: [-1, 0, 1].map((x) => {
      i = 0;
      const at = new Float32Array(4096).map(() => ((i++ % 64) + 1) * 90);
      return { name: { z: 0, x, y: 0 }, at: grid(64, 64, at) };
    }),
  };
  for (const projection of ["equal", "plate", "globe"] as const) {
    const { wide, high } = extentOf(projection);
    const v: MapView = { x: 0.5, y: 0.5, wide, tall: high / wide, projection };
    assert.ok(isWhole(v));
    const cover = coverOf(v);
    assert.ok(cover.wide * cover.tall > 0.99, projection);
    const { labels, depth, picture, map } = drawMap(v, from, 300, 180);
    const outside = labels.filter((l) => l === OUTSIDE).length / labels.length;
    // The corners of a circle, and what is beside rounded sides.
    const free = { equal: 1 - 1 / Math.PI / wide / high, plate: 0, globe: 1 - Math.PI / 4 };
    assert.ok(Math.abs(outside - free[projection]) < 0.01, `${projection} ${outside}`);
    const at = (x: number, y: number) =>
      Math.floor(y * picture.height) * picture.width + Math.floor(x * picture.width);
    assert.equal(labels[at(0.4, 0.3)], WATER, projection);
    assert.notEqual(labels[at(0.6, 0.3)], WATER, projection);
    assert.notEqual(labels[at(0.4, 0.7)], WATER, projection);
    for (const d of depth.at) assert.ok(d >= 0 && d <= 1);
    assert.equal(map.projection, projection);
    // The print ends where the world does.
    const layers = [plainLayer("Outside"), plainLayer("World")];
    const [outline, ...more] = outlineOf(
      design({ width: 180, shape: "subject", map, layers }),
      labels.map((l) => (l === OUTSIDE ? 0 : 1)),
      picture,
    );
    assert.equal(more.length, 0);
    const xs = outline.map(([x]) => x);
    assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 180, projection);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 178, projection);
  }
});

test("a part of a projected map is found again where it was", () => {
  const { wide, high } = extentOf("plate");
  const world: MapView = { x: 0.5, y: 0.5, wide, tall: high / wide, projection: "plate" };
  // The upper right quarter: 0° to 180° east, 0° to 90° north.
  const part = partOf(world, { x: 200, y: 0, width: 200, height: 100 }, 400, 200);
  assert.ok(Math.abs(part.x - 0.75) < 1e-9 && Math.abs(part.y - spotOf(90, 45).y) < 1e-9);
  assert.ok(Math.abs(part.wide - 0.5) < 1e-9 && Math.abs(part.tall - 0.5) < 1e-9);
  assert.equal(part.projection, "plate");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, readDesign } from "./design.ts";
import {
  BUILDING,
  drawMap,
  GREEN,
  labelsOf,
  LAND,
  latitudeOf,
  metresAcross,
  partOf,
  placeIn,
  readTile,
  ROAD,
  spotOf,
  tilesFor,
  WATER,
  type MapSource,
  type MapView,
} from "./map.ts";
import { grid } from "./raster.ts";
import { shapeOf } from "./relief.ts";
import { square, tile, type Drawn } from "./testing.ts";

/** One tile in the middle of the world, all of it in view, on ground at a height of 100 m. */
const NAME = { z: 14, x: 8192, y: 8192 };
const VIEW: MapView = { x: 8192.5 / 2 ** 14, y: 8192.5 / 2 ** 14, wide: 1 / 2 ** 14, tall: 1 };
const from = (layers: Record<string, Drawn[]>, ground = () => 100): MapSource => ({
  tiles: [{ name: NAME, tile: readTile(tile(layers), new Set(Object.keys(layers))) }],
  heights: [{ name: NAME, at: grid(64, 64, new Float32Array(4096).map(ground)) }],
});
const at = (x: number, y: number) => Math.floor(y / 16) * 256 + Math.floor(x / 16);

test("places on the globe are where web maps have them", () => {
  assert.deepEqual(spotOf(0, 0), { x: 0.5, y: 0.5 });
  // The example in the wiki of OpenStreetMap, "Slippy map tilenames".
  const { x, y } = spotOf(139.7006793, 35.6590699);
  assert.deepEqual([Math.floor(x * 2 ** 18), Math.floor(y * 2 ** 18)], [232798, 103246]);
  assert.ok(Math.abs((latitudeOf(y) * 180) / Math.PI - 35.6590699) < 1e-9);
  assert.ok(Math.abs(metresAcross({ x: 0.5, y: 0.5, wide: 1, tall: 1 }) - 40_075_017) < 1);
});

test("a view gets the tiles that cover it, and never many", () => {
  for (const wide of [1, 0.1, 0.003, 0.00005])
    for (const tall of [0.4, 1, 2.2]) {
      const v = { x: 0.531, y: 0.342, wide, tall };
      const all = tilesFor(v, 4, 14);
      assert.ok(all.length > 0 && all.length <= 25, `${all.length} for ${wide}`);
      const n = 2 ** all[0].z;
      assert.ok(Math.min(...all.map((t) => t.x)) / n <= v.x - wide / 2);
      assert.ok((Math.max(...all.map((t) => t.x)) + 1) / n >= v.x + wide / 2);
    }
});

test("a tile is read as it was written, holes and names included", () => {
  const is = { class: "wood", name: "Grüner Wald", big: true, rank: 300 };
  const lines = [square(100, 100, 1000), square(300, 300, 200).reverse()];
  const read = readTile(
    tile({ landcover: [{ kind: 3, is, lines }], poi: [] }),
    new Set(["landcover"]),
  );
  assert.deepEqual(Object.keys(read), ["landcover"]);
  const [f] = read.landcover;
  assert.equal(f.kind, 3);
  assert.deepEqual(f.is, is);
  assert.deepEqual(
    f.lines.map((l) => Array.from(l, (v) => Math.round(v * 4096))),
    lines.map((l) => l.flat()),
  );
});

test("things on the map get their layer, and buildings their height", () => {
  const piece = drawMap(
    VIEW,
    from({
      landcover: [
        { kind: 3, is: { class: "wood" }, lines: [square(0, 0, 1600), square(400, 400, 400)] },
      ],
      water: [{ kind: 3, is: { class: "river" }, lines: [square(2400, 0, 1200)] }],
      transportation: [
        {
          kind: 2,
          is: { class: "primary" },
          lines: [
            [
              [0, 2000],
              [4096, 2000],
            ],
          ],
        },
        {
          kind: 2,
          is: { class: "primary", brunnel: "tunnel" },
          lines: [
            [
              [0, 3900],
              [4096, 3900],
            ],
          ],
        },
      ],
      building: [
        { kind: 3, is: { render_height: 30 }, lines: [square(1000, 2600, 600)] },
        { kind: 3, is: { render_height: 60 }, lines: [square(2600, 2600, 600)] },
        { kind: 3, is: { render_height: 90, hide_3d: true }, lines: [square(3400, 3300, 500)] },
      ],
    }),
    256,
    600,
  );
  const label = (x: number, y: number) => piece.labels[at(x, y)];
  assert.equal(label(200, 200), GREEN);
  assert.equal(label(600, 600), LAND, "a hole in the wood");
  assert.equal(label(3000, 600), WATER);
  assert.equal(label(1000, 2000), ROAD);
  assert.equal(label(1000, 3900), LAND, "a tunnel");
  assert.equal(label(1300, 2900), BUILDING);
  assert.equal(label(3650, 3550), LAND, "what is drawn by its parts");
  const h = (x: number, y: number) => piece.depth.at[at(x, y)];
  const ground = h(200, 3000);
  assert.ok(Math.abs((h(1300, 2900) - ground) / (h(2900, 2900) - ground) - 0.5) < 1e-3);
  // True to scale: 60 m on a print that shows 2446 m on 600 mm.
  const deep = (piece.map.rise * 600) / piece.picture.width;
  assert.ok(Math.abs((h(2900, 2900) - ground) * deep - (60 * 600) / metresAcross(VIEW)) < 0.01);
  assert.ok(Math.abs(piece.times - 1) < 1e-9);
  assert.deepEqual(labelsOf(piece.picture), piece.labels);
});

test("water is level, and the sea is not as deep as it is", () => {
  let i = 0;
  const water = [{ kind: 3, is: { class: "ocean" }, lines: [square(0, 0, 4096)] }];
  const rough = drawMap(
    VIEW,
    from({ water }, () => (i++ % 2 === 0 ? 0 : -400)),
    256,
    180,
  );
  assert.ok(Math.max(...rough.depth.at) - Math.min(...rough.depth.at) < 1e-3);
});

test("a part of a map knows where it is", () => {
  const v = partOf(VIEW, { x: 128, y: 0, width: 128, height: 64 }, 256, 256);
  assert.equal(v.wide, VIEW.wide / 2);
  assert.equal(v.tall, 0.5);
  assert.ok(Math.abs(v.x - (VIEW.x + VIEW.wide / 4)) < 1e-12);
  assert.ok(Math.abs(v.y - (VIEW.y - (VIEW.wide * 3) / 8)) < 1e-12);
});

test("measured heights are printed as they are", () => {
  const building = [{ kind: 3, is: { render_height: 60 }, lines: [square(1024, 1024, 2048)] }];
  const piece = drawMap(VIEW, from({ building }), 256, 180);
  const plain = { lean: 0, squash: 0, detail: 0, smooth: 0 };
  const design = readDesign({ ...DEFAULTS, ...plain, map: piece.map });
  assert.deepEqual(design.map, piece.map);
  const shape = shapeOf(
    { light: grid(256, 256), depth: piece.depth, labels: new Uint8Array(65536) },
    design,
  );
  for (let k = 0; k < shape.at.length; k++)
    assert.ok(Math.abs(shape.at[k] - piece.depth.at[k]) < 1e-5);
  assert.equal(readDesign({}).map, null);
});

test("every house of a quarter on a slope stands on its own ground", () => {
  let i = 0;
  const slope = () => 200 - (i++ % 64) * 3;
  const lines = [square(200, 200, 500), square(300, 300, 100).reverse(), square(3300, 200, 500)];
  const building = [{ kind: 3, is: { render_height: 10 }, lines }];
  const { depth, labels, map } = drawMap(VIEW, from({ building }, slope), 256, 600);
  const metres = (v: number) => (v * map.rise * 600) / 256 / (600 / metresAcross(VIEW));
  for (const x of [600, 3700]) {
    const roof = depth.at[at(x, 450)];
    const ground = depth.at[at(x, 1500)];
    assert.ok(Math.abs(metres(roof - ground) - 10) < 10, String(metres(roof - ground)));
    assert.ok(roof > ground);
  }
  assert.equal(labels[at(350, 350)], LAND, "a yard");
});

test("flat land is made higher, high mountains lower", () => {
  let i = 0;
  const flat = drawMap(
    VIEW,
    from({}, () => 100 + (i++ % 64) / 4),
    256,
    180,
  );
  assert.ok(flat.times > 4.9 && flat.times <= 5.001, String(flat.times));
  i = 0;
  const steep = drawMap(
    VIEW,
    from({}, () => (i++ % 64) * 50),
    256,
    180,
  );
  assert.ok(steep.times < 1);
  assert.ok(Math.abs((steep.map.rise * 180) / 256 - 40.6) < 1e-6);
});

test("places are understood however they are written", () => {
  const near = (text: string, lat: number, lon: number, zoom?: number) => {
    const found = placeIn(text);
    const { x, y } = spotOf(lon, lat);
    assert.ok(found, text);
    assert.ok(Math.hypot(found.x - x, found.y - y) < 1e-6, text);
    assert.equal(found.wide, zoom === undefined ? undefined : 4 / 2 ** zoom, text);
  };
  near("49.4115, 8.7095", 49.4115, 8.7095);
  near("49,4115 8,7095", 49.4115, 8.7095);
  near("49,4115, 8,7095", 49.4115, 8.7095);
  near("33.8568 S, 151.2153 E", -33.8568, 151.2153);
  near("49°24'41.4\"N 8°42'34.2\"E", 49.4115, 8.7095);
  near("-33.8568 151.2153", -33.8568, 151.2153);
  near("https://www.google.com/maps/@49.4115,8.7095,15z", 49.4115, 8.7095, 15);
  near("https://www.openstreetmap.org/#map=15/49.4115/8.7095", 49.4115, 8.7095, 15);
  near("https://www.google.com/maps?q=49.4115,8.7095", 49.4115, 8.7095);
  near("geo:49.4115,8.7095", 49.4115, 8.7095);
  for (const no of [
    "95.5, 200.5",
    "Heidelberg",
    "Hauptstr. 12",
    "12 34",
    "69117",
    "",
    "https://maps.app.goo.gl/abc",
  ])
    assert.equal(placeIn(no), undefined, no);
});

import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import {
  asSteep,
  DEFAULTS,
  LIMITS,
  MAP_SHOW,
  readDesign,
  ROUTE_POINTS,
  type MapOrigin,
} from "./design.ts";
import {
  BUILDING,
  drawMap,
  GREEN,
  labelsOf,
  mapAfter,
  LAND,
  metresAcross,
  partOf,
  placeIn,
  readTile,
  ROAD,
  ROUTE,
  routeIn,
  spotOf,
  tilesFor,
  titleOf,
  viewOf,
  wrapsBall,
  WATER,
  type MapSource,
  type MapView,
} from "./map.ts";
import { latitudeOf } from "./projection.ts";
import { degrees, grid } from "./raster.ts";
import { shapeOf } from "./relief.ts";
import { square, tile, type Drawn } from "./testing.ts";
import { FONTS, missingLetters } from "../kit/print/text.ts";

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
  assert.ok(Math.abs(degrees(latitudeOf(y)) - 35.6590699) < 1e-9);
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

test("the sea keeps its bottom if that is wanted, and land beside it stays dry", () => {
  const water = [{ kind: 3, is: { class: "ocean" }, lines: [square(0, 0, 2048)] }];
  let i = 0;
  const ground = () => (i++ % 64 < 40 ? -400 : 100);
  const make = (sea: boolean) => {
    i = 0;
    const piece = drawMap(VIEW, from({ water }, ground), 256, 180, { show: { ...MAP_SHOW, sea } });
    const metres = (piece.map.rise * 180) / 256 / piece.times / (180 / metresAcross(VIEW));
    return (x: number, y: number) => piece.depth.at[at(x, y)] * metres;
  };
  const [level, deep] = [make(false), make(true)];
  assert.ok(Math.abs(level(3500, 500) - level(500, 500) - 100) < 1);
  assert.ok(Math.abs(level(500, 500) - level(1500, 1500)) < 1e-3);
  assert.ok(Math.abs(deep(3500, 500) - deep(500, 500) - 500) < 1);
  // Measured under water, but land on the map.
  assert.ok(Math.abs(deep(2100, 500) - deep(500, 500) - 400) < 1);
});

test("what is not wanted leaves land behind", () => {
  const layers = {
    landcover: [
      { kind: 3, is: { class: "wood" }, lines: [square(0, 0, 900)] },
      { kind: 3, is: { class: "ice" }, lines: [square(1000, 0, 900)] },
    ],
    water: [{ kind: 3, is: { class: "lake" }, lines: [square(2000, 0, 900)] }],
    building: [{ kind: 3, is: { render_height: 40 }, lines: [square(3000, 0, 900)] }],
  };
  const none = {
    ...{ green: false, water: false, roads: false, buildings: false },
    ...{ roofs: false, sea: false },
  };
  const bare = drawMap(VIEW, from(layers), 256, 180, { show: none });
  assert.deepEqual([...new Set(bare.labels)], [LAND]);
  assert.ok(Math.max(...bare.depth.at) - Math.min(...bare.depth.at) < 1e-3);
  const green = drawMap(VIEW, from(layers), 256, 180, { show: { ...none, green: true } });
  assert.deepEqual(new Set(green.labels), new Set([LAND, GREEN]));
});

test("the whole world can be felt", () => {
  const all = { x: 0.5, y: 0.5, wide: 1, tall: 1 };
  let i = 0;
  const heights = [
    {
      name: { z: 0, x: 0, y: 0 },
      at: grid(
        64,
        64,
        new Float32Array(4096).map(() => i++ % 6000),
      ),
    },
  ];
  const { map, times } = drawMap(all, { tiles: [], heights }, 256, 180);
  assert.ok((map.rise * 180) / 256 > 8);
  assert.ok(times > 100);
});

const gpx = (points: readonly (readonly [number, number])[], head = "") =>
  `<?xml version="1.0"?><gpx>${head}<wpt lat="1" lon="1"/><trk><trkseg>${points
    .map(([lat, lon]) => `<trkpt lon='${lon}' lat='${lat}'><ele>3</ele></trkpt>`)
    .join("\n")}</trkseg></trk></gpx>`;

test("a route is read from its file, however long, and nothing else is one", () => {
  const long = Array.from({ length: 60_000 }, (_, i) => {
    const a = i / 900;
    return [47 + 0.1 * Math.sin(a) + 1e-4 * Math.sin(i), 11 + i / 60_000] as const;
  });
  const found = routeIn(gpx(long, "<metadata><name>Up &amp; down</name></metadata>"));
  assert.ok(found);
  assert.equal(found.name, "Up & down");
  assert.equal(found.lines.length, 1);
  assert.ok(found.lines[0].length / 2 <= ROUTE_POINTS && found.lines[0].length > 200);
  const [start, end] = [spotOf(11, 47), spotOf(long[59_999][1], long[59_999][0])];
  assert.ok(Math.hypot(found.lines[0][0] - start.x, found.lines[0][1] - start.y) < 1e-6);
  assert.ok(Math.abs((found.lines[0].at(-1) ?? 0) - end.y) < 1e-6);
  const v = viewOf(found.lines, 0.75);
  for (const line of found.lines)
    for (let i = 0; i < line.length; i += 2) {
      assert.ok(Math.abs(line[i] - v.x) < v.wide / 2);
      assert.ok(Math.abs(line[i + 1] - v.y) < (v.wide * v.tall) / 2);
    }
  for (const no of [
    "",
    "<gpx><wpt lat='1' lon='2'/></gpx>",
    gpx([[1, 2]]),
    gpx([
      [99, 2],
      [98, 3],
    ]),
  ])
    assert.equal(routeIn(no), undefined, no);
});

test("a route knows its length, its climb and its day, but not when its file was written", () => {
  const point = (kind: string, lat: number, high: number, time = "") =>
    `<${kind} lat="${lat}" lon="11"><ele>${high}</ele>${time}</${kind}>`;
  const written = "<metadata><time>2020-01-01T12:00:00Z</time></metadata>";
  const made = "<time>2024-05-01T12:00:00Z</time>";
  const recorded = routeIn(
    `<gpx>${written}<trk><name>Pass</name><trkseg>${point("trkpt", 47, 100, made)}${point("trkpt", 47.1, 102)}${point("trkpt", 47.2, 300)}</trkseg></trk></gpx>`,
  );
  assert.ok(recorded);
  assert.equal(recorded.when, Date.parse("2024-05-01T12:00:00Z"));
  assert.ok(Math.abs(recorded.metres - 22_264) < 50, String(recorded.metres));
  assert.equal(recorded.climb, 200);
  const planned = `<rte>${point("rtept", 47, 100)}${point("rtept", 47.1, 200)}</rte>`;
  assert.equal(routeIn(`<gpx>${written}${planned}</gpx>`)?.when, null);
  // The file may have a name as well, which counts only where the way has none.
  const file = "<metadata><name>All my ways</name></metadata>";
  const nameOf = (way: string) => routeIn(`<gpx>${file}${way}</gpx>`)?.name;
  assert.equal(nameOf(planned.replace("<rte>", "<rte><name>Pass</name>")), "Pass");
  assert.equal(nameOf(planned), "All my ways");
  assert.equal(nameOf(planned.replace("<rte>", "<rte><name> </name>")), "All my ways");
  const spelled = planned.replaceAll(/<(\/?)(?=rte)/g, "<$1gpx:");
  assert.equal(nameOf(spelled.replace("<gpx:rte>", "<gpx:rte><gpx:name>Pass</gpx:name>")), "Pass");
  // A day alone is the same day everywhere.
  const kml = `<kml><Placemark><name>Road</name><TimeStamp><when>2024-05-01</when></TimeStamp>
    <LineString><coordinates>11,47,100 11,47.1,200</coordinates></LineString></Placemark></kml>`;
  const pin =
    "<Placemark><name>Start</name><Point><coordinates>11,47</coordinates></Point></Placemark>";
  assert.equal(routeIn(kml.replace("<kml>", `<kml>${pin}`))?.name, "Road");
  // Nor does the day of a pin count, whether the line has one or not.
  const dated = pin.replace("<Point>", "<TimeStamp><when>1999-01-01</when></TimeStamp><Point>");
  const both = kml.replace("<kml>", `<kml>${dated}`);
  assert.equal(routeIn(both)?.when, new Date(2024, 4, 1).getTime());
  assert.equal(routeIn(both.replace(/<TimeStamp><when>2024.*?<\/TimeStamp>/, ""))?.when, null);
  const day = routeIn(kml);
  assert.equal(day?.when, new Date(2024, 4, 1).getTime());
  assert.equal(
    titleOf({ ...day, metres: 16_093.44, climb: 304.8 }, "en-US", true),
    "Road\n10 mi  +1,000 ft  5/1/2024",
  );
  assert.equal(
    titleOf({ ...day, metres: 11_132, climb: 5 }, "en-GB", false),
    "Road\n11.1 km  01/05/2024",
  );
});

test("the name of a route is read as it is written in the file", () => {
  const nameOf = (name: string) =>
    routeIn(
      `<gpx><trk><name>${name}</name><trkseg><trkpt lat="47" lon="11"/><trkpt lat="47.1" lon="11"/></trkseg></trk></gpx>`,
    )?.name;
  assert.equal(nameOf("K&#246;nigssee &#x26; Caf&#xE9;"), "Königssee & Café");
  assert.equal(nameOf("Tour [2024] Alps"), "Tour [2024] Alps");
  assert.equal(nameOf("\n<![CDATA[A & B <1> [x] &amp;]]>\n"), "A & B <1> [x] &amp;");
  // Only once, and a number that is no sign stays.
  assert.equal(nameOf("A &amp;lt; B &#9999999;"), "A &lt; B &#9999999;");
  assert.equal(nameOf(""), "");
  // What never ends as a name takes no time to find out.
  const from = performance.now();
  assert.equal(nameOf(`${"<![CDATA[a]]>".repeat(28)}<b/>`), "");
  assert.ok(performance.now() - from < 500);
});

test("the title of a route has only letters that can be printed, in every language", () => {
  const route = { name: "", metres: 1_234_567, climb: 12_345, when: Date.UTC(2024, 4, 1, 12) };
  const languages = readdirSync("app/lang").map((f) => f.replace(".json", ""));
  assert.ok(languages.length > 20);
  for (const language of ["en", ...languages])
    for (const { value } of FONTS)
      assert.deepEqual(missingLetters(titleOf(route, language, false), value), [], language);
  assert.match(titleOf(route, "fr", false), /^1 234,6 km {2}\+12 345 m {2}01\/05\/2024$/);
});

test("a route is a layer of its own that is found again in the picture and in a file", () => {
  const { x, y, wide } = VIEW;
  const route = [[x - wide / 4, y, x + wide / 4, y]];
  const piece = drawMap(VIEW, from({}), 256, 180, { route });
  assert.equal(piece.labels[at(2048, 2048)], ROUTE);
  assert.equal(piece.labels[at(200, 2048)], LAND);
  assert.deepEqual(labelsOf(piece.picture), piece.labels);
  const read = readDesign(JSON.parse(JSON.stringify({ map: piece.map })));
  assert.deepEqual(read.map, piece.map);
  const broken = {
    ...piece.map,
    show: { green: 3 },
    route: [[1, 2], ["a", 1, 1, 1], [0, 0, 0, 5], 7],
  };
  assert.deepEqual(readDesign({ map: broken }).map?.route, []);
  assert.deepEqual(readDesign({ map: broken }).map?.show, MAP_SHOW);
});

test("a map stays as steep when its size changes, and a lithophane of it as thick", () => {
  const s = { ...DEFAULTS, depth: 12, solidDepth: 30 };
  assert.deepEqual(asSteep(s, 100, 150), { depth: 18 });
  assert.deepEqual(asSteep({ ...s, style: "lithophane" }, 100, 150), { solidDepth: 45 });
  assert.deepEqual(asSteep(s, 1, 1000), { depth: LIMITS.depth[1] });
});

test("only a map of the whole world that lies as a ball needs it goes around one", () => {
  const map: MapOrigin = {
    ...{ x: 0.5, y: 0.5, wide: 1, tall: 0.5, projection: "plate", rise: 0.1, sunk: 0.1 },
    ...{ show: MAP_SHOW, route: [], about: null, mirrored: false, turned: 0 },
  };
  assert.ok(wrapsBall(map));
  assert.ok(wrapsBall({ ...map, mirrored: true, turned: 2 }));
  assert.ok(!wrapsBall({ ...map, turned: 1 }));
  assert.ok(!wrapsBall({ ...map, wide: 0.5 }));
  assert.ok(!wrapsBall({ ...map, projection: "web" }));
});

test("a part of a map that was turned and mirrored is found where it is on the world", () => {
  const map = {
    ...VIEW,
    ...{ projection: "web" as const, rise: 0.1, sunk: 0.1, show: MAP_SHOW, route: [], about: null },
    ...{ mirrored: false, turned: 0 },
  };
  const [width, height] = [200, 100];
  // In the upper left corner, as the map was drawn.
  const first = mapAfter(map, { do: "crop", x: 0, y: 0, width: 40, height: 20 }, width, height);
  const near = (a: number, b: number) => {
    assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`);
  };
  const turn = { do: "turn" } as const;
  const mirror = { do: "mirror" } as const;
  const ways = [
    { ways: [turn], crop: { x: 80, y: 0, width: 20, height: 40 }, size: [100, 200] },
    { ways: [turn, turn], crop: { x: 160, y: 80, width: 40, height: 20 }, size: [200, 100] },
    { ways: [mirror], crop: { x: 160, y: 0, width: 40, height: 20 }, size: [200, 100] },
    { ways: [turn, mirror], crop: { x: 0, y: 0, width: 20, height: 40 }, size: [100, 200] },
    { ways: [mirror, turn], crop: { x: 80, y: 160, width: 20, height: 40 }, size: [100, 200] },
  ];
  for (const { ways: all, crop, size } of ways) {
    let now: MapOrigin = map;
    for (const how of all) now = mapAfter(now, how, width, height);
    const part = mapAfter(now, { do: "crop", ...crop }, size[0], size[1]);
    for (const key of ["x", "y", "wide", "tall"] as const) near(part[key], first[key]);
  }
});

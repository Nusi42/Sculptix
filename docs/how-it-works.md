# How it works

What Sculptix computes on the way from a picture to a print, with the numbers
that matter. The code is in `engine/`; each part below names its file.

## The heights

1. **Depth** (`app/ai.worker.ts`): Depth Anything V2 Small estimates for every point how
   near it is. 1 is near, 0 is far. A depth map from a file can take its place, or the
   brightness of the picture, or nothing.
2. **Lean back** (`leaning`): takes height from the lower part of the picture. The ground
   near the camera would otherwise take most of the depth.
3. **Even out** (`squashed`): a relief has a few millimetres for metres of depth, and most
   would go into the gaps between things. Every slope is dampened, steep ones much more,
   and the surface is put together again from the slopes with a multigrid Poisson solver
   (`engine/poisson.ts`), after Weyrich and others, “Digital Bas-Relief from 3D Scenes” (2007).
4. **Sharp edges**: a guided filter makes the edges of the depth follow those of the picture.
5. **Fine detail** (`detailOf`): what differs between the picture and two edge-keeping
   blurs of it, added to the heights. A pale or dark picture gives as much of it as others.
6. **Layers** (`layered`): each has its own height, strength, detail and roundness.
   Roundness is a quarter circle over the distance to the layer's edge.
7. **Sculpting** (`engine/sculpt.ts`): what the brushes do is kept apart from all of the above,
   so every setting can still be changed afterwards.

The result runs from 0 to 1, by hand up to 1.6. Times the depth, plus the base, it is
the height in mm. A picture has at most 1600 points on its longer side.

## A piece of the map

`app/map.ts` lets somebody choose a square, wide or tall piece of the world and loads the vector tiles
(Mapbox Vector Tile 2, OpenMapTiles schema, zoom 14 at most) and heights that cover it. These come from Mapterhorn, which is
finer (512 points a tile), up to 100 km across and without the sea floor; if it lacks a tile, all of them come from
the Terrain Tiles, as two sources would meet in a step.
`engine/map.ts` draws them, 1100 points on the longer side:

- Every point belongs to land, green, water, roads, buildings or ice. These become the layers, and the
  picture shows them in plain colours, from which a reset finds the layers again.
- Roads are as wide as they are, but main ones at least 0.9 mm on a print of the first size, and small
  ones are left out where they would be much thinner.
- Water is levelled, as the measurements have steps, and lies 0.6 mm lower. The sea is at 0 or, with "Sea
  floor", as deep as measured; how deep lakes are is not in the data. Land beside the sea never lies under it.
- What is left out leaves land behind. Ice goes with the water.
- A route from a GPX, KML or KMZ file is thinned to 4000 points at most (Douglas-Peucker), is 1.4 mm wide and lies 0.9 mm
  higher. It is kept in the project and sent nowhere, but the map around it is asked for.
- Each building stands on its own ground, and its roof is at least 2.5 m above the highest of it. Houses that
  touch and are as high become one. Tiles hold many buildings as one feature, so each outer outline with its
  holes counts by itself. None is lower than 0.8 mm on a print of the first size.
- With "Roof shapes" the buildings come from the Overpass API instead, with their parts and roofs: gabled, hipped,
  pyramidal, skillion and dome; others are flat. Everybody shares that service, so it is asked only up to 4 km
  across. Without an answer the roofs are flat, and the page says so. A building of which its parts cover more than 70 %
  is drawn by them alone; parts above each other count once.
- The title of a route is a text on the front like any other: its name, and below it the length, the climb (ups
  and downs of less than 4 m are noise) and the day, as far as the file says them of the way itself. The name of a
  GPX file counts where the way has none. Spaces and marks that only a language's numbers have are
  written as plain ones. A reset writes the title again, as the map began with it.
- Heights are to scale if that makes 8 to 40 mm. Flatter land is made up to 5 times higher, and
  more from 50 km across, as a continent is flat to scale: `5 · (km / 50)^0.7` times at most. Higher
  mountains are made lower, and the page says how much.
- Web maps (Mercator) show land the larger, the nearer it is to a pole. From 2500 km across the map is
  therefore laid flat in another way if you like: Equal Earth (areas are true), plate carrée (longitude and
  latitude as they are) or as a globe from afar (orthographic). Nearer by, all of them look alike, and the web's
  map is taken. The size that is said holds for the middle.
- For these the map is drawn as on the web first, then looked up for each point: the kind of the nearest
  place, and the height between places. Beyond 85° nothing is measured: the kind goes on, and the
  height goes evenly to one value at the pole. What is beside the world becomes a layer of its own that the
  outline "Around my layers" leaves out, without the rim it has otherwise.
- The ball of the map is the whole world in plate carrée, around a ball.

Heights that were measured are not smoothed along the edges of the picture as guessed ones are, and
"Lean back", "Even out", "Fine detail" and "Smooth" begin at 0. The design keeps where the piece is from
(`map`), so that the map opens there again; cropping keeps it and the scale, and another width takes the
depth along.

The search asks Photon. It lists one place several times, as a town and as its border for example; of
those with the same name nearby the first is kept. Coordinates and the addresses of web maps are read here
and sent nowhere.

### Houses with straight walls

A grid of heights has no upright walls: they lean by a point and get steps where they run askew. So the design
keeps the outline of every house (`houses`), and `engine/houses.ts` makes solids of them:

- A house is built as a solid only where the heights still show it as it was made: level, or with its roof, to
  0.25 mm or 4 %, and all of it in one layer that is shown. What was sculpted, crossed by a route or hidden stays
  in the grid.
- The ground below is filled in from around it, never higher than what was there, and each house reaches 0.4 mm into it.
- Gaps of less than 0.4 mm between houses of one height are closed.
- The outlines of all houses have 240 000 numbers at most; where that is too few, the smallest houses stay in the grid.
- In colours a house is of its own filament all through, walls included.
- Crop, turn and mirror take the houses along. The place on the map stays as it was drawn, with what was turned and
  mirrored since, so that a later crop is found on the world. In a ball, a bent print, a lithophane, mixed colours, dots and
  filament painting by the picture the grid is printed as before.

## A 3D model

`engine/model.ts` looks at an STL or OBJ from one of six sides, from infinitely far away, 1100 points on the longer
side. For each point the nearest place counts: its distance is the depth, its slope the brightness of the picture.
What is beside the model is a layer of its own. "Lean back", "Fine detail" and "Smooth" begin at 0, as the
depth is known.

## A ball

A picture is wrapped around a ball: its width is the equator, its upper and lower edges are the poles. This is
how pictures of whole planets and moons usually come (equirectangular, twice as wide as high); others are stretched.
The diameter counts from the back of the relief's lowest place, so mountains come on top.

- The relief is made flat in patches, whose triangles are divided until none is more than 0.015 mm off the
  curve, and then bent. The patches reach 0.01 mm into each other and grow together. At the very pole,
  where all triangles would meet, is a peg 1.2 mm wide.
- There are two halves, cut at the equator. They stand on their cuts and need no supports. Three holes in each
  are spaced unevenly, so that the halves fit in one way only. They are for printed pins, a tenth as thick as
  half the ball, 3 to 12 mm, or for bits of filament. The pins lie on one of eight sides, so that they do not break
  along their layers; the play is in the holes, which are wider at the cut, where the first layer is pressed flat.
- Inside, a ball is solid; the slicer's infill makes it light. As a lithophane it is a hollow lamp with an opening at
  the south pole.
- Outline, frame, hanging, bending, tiles and pieces of their own do not apply. Colours that come from the order of
  the layers need a flat print; "Painted with filament" always lets the printer change the filament.
- The stand is a bowl that touches the ball in a ring.

## What a setting does

While a setting is used, a small picture over the view shows its effect (`app/effect.ts`). Settings
that change the look compare the print before and after, at the place that changes most. Settings
that move heights show a cut along the line whose shape changes most, the old heights dashed. What is
too small to see gets a drawing with its measure, and for magnets and keyholes the object is turned
round. A setting without effect stays in its place, disabled, and its explanation says why.

## The selections

A selection (`engine/select.ts`) is a mask of the picture's points. Rectangle, oval and lasso are drawn on
the relief as it is seen, so they also fit when it is turned; beside it they go on at its middle height.
**Pick a thing** asks the AI, which answers with several outlines: the likeliest comes first, and
clicking the same place again takes the next larger one. **Pick a colour** and **Pick by depth** begin at
the point clicked on, and a change of the tolerance does the last click again.

## The colours

Colours are compared in Oklab, where equal distances look about equally different.

| Way               | What is printed                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------- |
| One filament      | One body. A spool that changes its colour gives colours by height (below).                |
| Coloured areas    | A skin (0.8 mm) of the nearest filaments on a body of the base's filament                 |
| Filament painting | Bands by height. Thin layers shine through, so few filaments give many colours            |
| Mixed colours     | At every place a stack of thin layers (5) of different filaments                          |
| Mixing nozzle     | Areas as above, of mixtures of two or three filaments in quarters, each a tool of its own |
| Lithophane        | Dark is thick, so that light from behind shows the picture                                |

**How new work begins** (`app/begin.ts`): as coloured areas in six filaments of PETG, or in one filament
where the user said in the menu that the printer does not change them. What somebody chose themselves, the
way, who changes the filament and the material, is kept in the design (`nextStyle`, `nextChange`,
`nextMaterial`) and holds for the next picture; a reset forgets it, a file
that is opened does not change it, and “One filament” is for this object
only. A file that says nothing of the material counts as PLA.

**Thin layers** (`over` in `engine/colour.ts`) follow Kubelka and Munk: each layer scatters
some light and swallows some, for red, green and blue apart. How strongly it scatters
comes from the filament's **transmission distance**, the thickness at which a tenth of
the light gets through. So yellow over cyan is green, as in print. The test card shows
the distance of a filament: it has fields of 1, 2, 3, 4, 6, 8, 11 and 15 layers over stripes,
and the first field that hides them is the answer.

**Dots** (`engine/dots.ts`) are coloured areas in cells whose rows run at 45°. For each cell the two filaments are
chosen whose mixed light comes closest to the picture there, one as the ground and the other as a dot of at most half of the
area, so that dots never touch. Dots of less than 0.5 mm are left out. A picture of few points has larger ones, and the page says how far apart they really are.

**Mixtures** (`blended`) use the same model for pigments in one mass.

**Bands** (`bestBands`) are found by simulated annealing: 2600 small changes to where the
filament changes and to which. A change has to be worth its time. The dice are always
the same, so a design always gives the same print.

**Changing spools** (`changingColours`): the volume of each layer says how many metres of
filament it takes, and so which colour comes out. “Cut off before the print” moves the
colours; a click on a colour finds how much brings it to the upper half. It counts solid
prints: with infill each colour reaches higher. In a print that stands, each layer goes through one
line of the picture in each row of tiles.

**What lies and what stands**: colours that come from the order of the layers (mixed colours, filament
changes by hand) need a relief that lies flat. Upright, bent or as a ball the printer changes the
filament, and a note says so. Changes by hand count for everything on the bed: then the frame has no
filament of its own, and no layer is a piece of its own.

These are predictions from a colour value and a distance. A real filament can differ;
print a test card before a large print.

## The solids

`engine/build.ts` turns heights into a mesh with a point every 0.4 mm (**Finest detail**) and
does the rest with [Manifold](https://github.com/elalish/manifold), whose results are
always closed. A surface is built from at most 420,000 points; larger ones get coarser. Flat
places are thinned out by at most 0.015 mm.

| What           | Dimensions                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| Keyhole        | 9 mm for the screw's head, 4.4 mm slot, 8 mm long; needs a base of 3.6 mm                                    |
| Magnets        | 0.2 mm wider than the magnet, 0.8 mm of base over it                                                         |
| Loop           | Hole of 4.8 mm                                                                                               |
| Keys           | Dovetails 7 to 11 mm wide, 6 mm long, about every 45 mm, 0.8 mm under the surface                            |
| Puzzle         | Knobs through the full height, a fifth of the smallest side of a piece wide, 24 mm at most, one on each edge |
| Tray           | Floor 1.2 mm, rim 3 mm wide and 1 mm higher than the base, 0.5 mm of room around the pieces and a loop       |
| Tabs           | Two springy prongs, 14 mm long, with barbs of 0.6 mm, about every 60 mm                                      |
| Pins           | Holes of 2.1 mm, 8 mm deep in each tile, about every 50 mm; base of 3.4 mm                                   |
| Clearance      | 0.12 mm around keys, tabs (at most 0.25 mm) and around layers that are pieces of their own                   |
| Between pieces | 5 mm, and 4 mm to the edge of the bed                                                                        |
| Prime tower    | 45 mm at the back of the bed stay free when the printer changes colours                                      |

**Finest detail** is how far apart the points of the printed surface are. It is no finer than half a
point of the picture, and a tile gets at most 420 000 points; the row says what is used.

**Plates**: the pieces lie on as few beds as possible (`kit/print/plates.ts`), close together around the
middle and turned by a quarter where that helps. The view, the files and the instructions use the same
places. `engine/plates.ts` says how much of the bed is free and how often each piece is printed.

**Tiles** are as many as the bed needs, or as many as you set. Joints need tiles of some size,
33 mm for keys and 43 mm for tabs when a print is cut both ways; smaller tiles get none, and that
is told. Upright prints are split, too, with tiles no higher than the bed is wide or deep.
Lithophanes get tiles without joints or numbers, as light would show them. Only bent objects stay
whole.

**The light of a lithophane** (`kit/view/passing.ts`) is shown in the object: what lies flat has a bright surface
behind it, what is bent a lamp on the axis that it is bent around, and a ball one in its middle. How much gets through
follows from the thickness on the way and the filament's transmission distance. Shown only up to a layer, it has no light.

**Object** shows the whole put together, **Print bed** the pieces as they are printed. Each piece has its
place in the whole (`at` and `pose` in `engine/build.ts`): one that is printed upright lies down again,
and a bent one stands without a bed. The size below the view is that of the whole, bent if it is bent.

**Texts and pictures** (`engine/marks.ts`) become outlines, which are scaled, turned and moved; on the back
they are mirrored, as one looks at it from behind. Each place has one of them on each side: the later lie over the
earlier. On the front the relief is moved up or down by the depth within the outlines, so what
stands out follows the surface, or ends level: then all of it is as high as the highest place below it, and the depth on top of
that. That comes first, then the holes to hang it are cut, then the back, where all is cut in, as it
lies on the bed. Every depth is in whole layers. It leaves 0.8 mm of the base where that has as much room, half of the rest
for each side where both are cut, and 0.4 mm before a hole, a joint, a pocket or under a low frame; the row says what depth is
used. Where the base is too thin to keep a layer, the back is cut in first, and a note says what is left out. A filament of its own fills the cut. Numbers of tiles move to where there is room when the back is written on, and a
tile without room has none. A ball has no side for texts and pictures, and a lithophane would show them in the light. The
stand of a flat object takes them in both cases but that of the ball: only then it gets a slope in front, 20 mm high, and what
is engraved there is at most 2 mm deep, clear of the slot and the bed. A
new picture begins without them: a dedication is for one print.

**The stand** of a flat object leans it back by 14°. What is thinner at its edge than the slot leans further, so
two ribs hold it from behind up to a quarter of its height, and the foot reaches beyond its middle even when it lies
as far back as the slot lets it.

**Seams** go where they are seen least: not through your layers, and rather through busy
parts of the picture than through a clear sky. Every tile has its row and column on its back. The view draws them
on the relief before anything is built (`engine/cuts.ts`).

**Weight and time** are estimates (`kit/print/estimate.ts`): solid 0.85 mm deep below every
surface and 15 % infill inside, or solid where light or the colours need it (`engine/amounts.ts`). Thin
layers take longer. Compared with Bambu Studio for an X1C with its standard settings, on ten prints the
numbers were not taken from, the weight was within 12 % and the time within 20 %. What changing filaments takes comes on
top: `changesIn` counts the layers in which a printer with one nozzle has to change. The price of 1 kg is set in the “…” menu and belongs to the user, not to a piece of work.

## The files

- **3MF**: millimetres, one object for each piece, with a body for each filament and the filament's
  number, as Bambu Studio, OrcaSlicer and PrusaSlicer read it. When you change the filament by
  hand, it holds the changes for PrusaSlicer; other slicers get them from the instructions.
  Bambu Studio keeps the filaments with "Import", not with "Load project": it takes the file for a
  project of its own, which it is not. The page says so after it saved one with several filaments.
- **STL and OBJ**: the shape without colours. STL has one file for each filament on a plate.
- More than one file comes as a ZIP.
- **Depth map**: a PNG with 16 bits of grey, white is high.
- **Instructions**: a page to print or to keep, with the plates, the filaments, the changes and the
  settings that matter for this way of printing; those of a lithophane also say
  that only an LED may light it.

## The project file

`.sculptix` is a ZIP. Values are little-endian, row by row from the top left.

A file that a release has written opens in every later one and gives the same thing. `engine/project.ts`
takes older formats to today's step by step, and names what a file has that this version does not know.
`tests/saved/` holds files as each version wrote them, and `tests/saved.test.ts` opens every one of
them. `tests/promised.json` is every choice and every limit of what a file may hold since 1.5.0, of which
none may go. After a new setting, `node tests/saved.test.ts --write` writes both for the version in work.

| Entry          | Content                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `project.json` | `format` (1), `program`, `name`, `width`, `height`, size of `depth`, and `design` with all settings (`engine/design.ts`) |
| `picture`      | The picture as PNG or WebP                                                                                               |
| `layers`       | For each point the number of its layer, 8 bits; 0 is the background                                                      |
| `by-hand`      | For each point what was sculpted, signed 16 bits in steps of 1/16000 of the depth                                        |
| `depth`        | The depth map, 16 bits, if there is one                                                                                  |

What is missing or impossible in `design` gets its usual value, so later versions can add
settings. A file with a higher `format` is refused.

## The AI

The models run on your processor with ONNX Runtime (WebAssembly), in a worker. `npm run models`
downloads them for the build, held to the sums in `scripts/models.json`:

| Model                                                                                    | For            | License    |
| ---------------------------------------------------------------------------------------- | -------------- | ---------- |
| [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small) | the depth      | Apache-2.0 |
| [SlimSAM 77](https://huggingface.co/Xenova/slimsam-77-uniform)                           | “Pick a thing” | Apache-2.0 |

The program for the disk holds them as compressed text. The website loads them from its own
folder `ai/` when they are first needed.

## The view

The object and the plates are shown as they come off the printer (`kit/view/studio.ts`): one picture
at once, then up to 48 with slightly different light are averaged into a finer one. `app/view.ts`
says where each piece stands, up to which height it is shown and the colour of each layer. The relief
as it is worked on has shaders of its own there, as it changes with every stroke.

## On a small screen

The button below the view folds the settings away; dragged, it gives them another size. A tap on a step
brings them back. Each step remembers its size. What is being computed is said in the free corner of the view, so that no control moves for it.

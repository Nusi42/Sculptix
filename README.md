<!-- The GitHub front page centres its banner and shows its images at full width, which only HTML can do; the banner image is the title. -->
<!-- markdownlint-disable MD033 MD041 -->

<p align="center">
  <img src="docs/media/banner.svg" alt="Sculptix: a snail stands out of a plate as a relief while a lamp moves around it. Pictures you can touch." width="100%">
</p>

<p align="center">
  <b>Turn any picture, or any place on earth, into a relief, sculpt it, and print it in the filaments you have.</b><br>
  one HTML file · nothing to install · works offline and on a phone · 3MF, STL, OBJ
</p>

<p align="center">
  <a href="https://nusi42.github.io/Sculptix/"><b>Open it in your browser</b></a>
</p>

<p align="center">
  <a href="#a-tour">Tour</a> ·
  <a href="#what-it-does">Features</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#how-it-is-built">Architecture</a> ·
  <a href="#license">License</a>
</p>

---

<img src="docs/media/hero.gif" alt="A picture of a snail becomes a relief, is turned around in 3D, gets the colours of six filaments and a round frame, and is ready to print." width="100%">

## More than bright is high

Many programs make light places high and dark places low. That is fine for a logo and
odd for a dog with a black nose. Sculptix has an AI look at the picture and estimate what is
near and what is far. Then it is your turn: pick things out, raise them, round them, and
work on them with brushes, until it looks like a sculpture and not like a map of the light.

## A tour

### Pick a thing, make it stand out

Click the shell and the AI finds its outline; click again and it takes the whole snail. As a layer it gets a height, strength and
roundness of its own. Or print it as a separate piece in another colour that sits in a pocket.

<img src="docs/media/pick.gif" alt="A click selects the shell, another the whole snail; it becomes a layer, is raised and rounded, and the relief is turned to show it." width="100%">

### Crop and select

Crop with a frame, free or in proportions. Select with a rectangle, an oval, a lasso, by colour, by
depth, or by painting, and add, take away or keep the overlap. The keys are those of other picture
programs; `?` lists them.

<img src="docs/media/select.gif" alt="The picture is cropped with a frame; a rectangle and an oval are selected together, turned into the rest of the picture and made a layer." width="100%">

### Or take a piece of the world

Choose a town or a mountain on the map. Land, water, roads, houses and ice become layers in their own
colours, with measured heights, and the houses as high as the map knows them, with straight walls and, if you like, their roofs. Leave out what you do not
want, or lay your own hike over it. Everything else works as with a picture.

<img src="docs/media/map.gif" alt="The map is searched for the Matterhorn; the mountain with its glaciers becomes a relief in colours and is turned around." width="100%">

### Or all of it, as a ball

From one street to the whole world, with the sea level or down to its floor. Continents and the world can be
laid flat in their true sizes, or become a ball: two halves that print without supports, and a stand. Any
picture of a whole planet or moon fits around a ball, too.

<img src="docs/media/ball.gif" alt="The map shows the whole world as a ball with its sea floor; it becomes a globe on a stand, is turned around, and its halves are shown on the print bed." width="100%">

### Sculpt

Raise, lower, smooth, flatten, sharpen, restore. Draw a ramp. Move the lamp to see what light
will do to it. Whatever you do by hand stays when you change a setting.

<img src="docs/media/sculpt.gif" alt="Brushes raise a cloud in the sky, smooth it and deepen the spiral of the snail's shell; then the lamp moves around the relief." width="100%">

### Five ways to colour

Enter the filaments you have, and choose what your printer can do. A picture begins as coloured areas; where the printer
does not change filaments by itself, say so in the “…” menu, and new ones begin in one filament.

- **Coloured areas**: each part in the filament that comes closest, for AMS, MMU and tool changers.
- **Mixed colours**: a few thin layers of different filaments at every place make many more
  colours than you have spools.
- **Filament painting**: the filament changes only at a few heights, so **any** printer can do it,
  by hand too. Sculptix finds the best changes.
- **Mixing nozzle**: for printers that melt several filaments into one, with the G-code that sets up the mixtures.
- **Lithophane**: shows its picture when light comes from behind, flat or bent around a lamp. The preview switches the light on.

<img src="docs/media/colours.gif" alt="The same snail as coloured areas, mixed colours, a filament painting and a lithophane, which then shines in its light." width="100%">

### Rainbow spools, on purpose

Some filaments change their colour every few metres. Choose **One filament**, say in which order and how
long each colour is, and Sculptix shows which height gets which. Click the colour you want on top, and it
says how much to cut off first.

<img src="docs/media/spool.gif" alt="A rainbow spool colours the relief in bands; a click on a colour moves it to the upper half." width="100%">

### A dedication on the back

Put texts and pictures of your own on the back, the front or the stand: a few words for whoever gets it, a signature,
a title.
Pull them to their place, and choose the font, the filament, and whether they are engraved or raised, along the relief
or with a flat top above it. The back stays flat, so that it prints well.

<img src="docs/media/texts.gif" alt="A dedication in handwriting is put on the back of the relief, gets a filament of its own and is pulled upwards; a name is put on the front." width="100%">

### Larger than your printer

Up to 3 m wide: Sculptix splits what does not fit, or into as many tiles as you like, away from the
things that matter in the picture. The tiles hold together with keys or with tabs that click in, both
hidden in the back, and each has its place written there. Everything is laid out on as few print beds as
possible, or every part on its own; every print bed is a file.

<img src="docs/media/plates.gif" alt="The relief is made 480 mm wide, is split into tiles, and the tiles are shown on their print beds." width="100%">

## What it does

- **Heights** from an AI depth estimate, a depth map of your own, the brightness, or a flat plate
  - evens out the gaps between things, so that the few millimetres go where they count
  - fine detail from the picture: fur, hair, bark, wrinkles
- **Maps** of any place, by its name, its coordinates or the address of a web map, from [OpenStreetMap](https://www.openstreetmap.org/copyright)
  - buildings, roads, green and water as you like, the sea level or with its floor
  - your own route from a GPX, KML or KMZ file, which is read on your device, with its name, length, climb and day written on the map if you like
  - continents and the world in their true sizes (Equal Earth), as a rectangle, or as a globe
- **3D models** (STL, OBJ) as a picture with their real depth, from the side you choose
- **Height steps** for any relief, as if glued from sheets
- **Selections**: rectangle, oval, lasso, by a click with the AI, by colour, by depth, or painted; up to 24 layers, chosen in the list or by a click on the relief, also split by depth in one step
- **Brushes** for raising, lowering, smoothing, flattening, sharpening and restoring, that can keep to the
  selection or work on both sides alike, and 40 steps of undo
- **Colours** in the five ways above, with up to 16 filaments, matt, slightly glossy, silk or translucent, as hex, RGB or CMYK, and a preview of what comes out
  - coloured areas as **dots**, as in a newspaper, which make the tones between your filaments
  - a printable **test card** to measure how well your filaments cover
- **Shapes**: rectangle, rounded, circle, oval, hexagon, heart, arch, or around the thing itself
- **Balls**: the earth from the map, or any picture of a whole planet or moon, in two halves that printed pins hold in place
- **Texts and pictures** of your own, such as a dedication on the back, a signature on the front or a title on the stand: raised, engraved,
  or level in another filament, each pulled to its place
- **Frames**, keyholes, magnets, a loop, a stand, or bent up to almost a whole cylinder
- **Weight, time and cost** of a print, roughly, before you slice it, and how often one nozzle changes the filament,
  with a button that puts all of it into one
- **Print beds** with keys, tabs that click in or pins between tiles, or as a **puzzle** with a tray, copies, and room for the prime tower
  - for a printer that does not change the filament: a bed for each, for pieces of their own colour
- **Rulers** along the object, and the cuts of a large print drawn on it right away
- **A look as printed**, with layers, sheen and soft shadows, on the table or on its print beds; a button
  shows it plainly
- **Before and after** in a corner of the view while you use a setting, so you see what it does to
  your picture
- **Millimetres or inches**, as chosen in the “…” menu; in the United States it begins with inches. Layer heights stay in mm, as in slicers.
- **Your printer** is chosen once, in the “…” menu, from a list or by the size of its bed, and holds
  for everything you open
- **Phones**: it works by touch, and the settings fold away to leave room for the view
- **Files**: 3MF with a filament for each body, STL, OBJ, a 16-bit depth map, and **instructions** with
  the filament changes, the slicer settings and how it all goes together

The page speaks 23 languages: English, العربية, বাংলা, Čeština, Deutsch, Español,
Français, हिन्दी, Bahasa Indonesia, Italiano, 日本語, 한국어, Nederlands, Polski,
Português, Русский, Svenska, Türkçe, Українська, اردو, Tiếng Việt, 简体中文 and
繁體中文. It starts in your browser's; the “…” menu changes it. The translations were
made by a machine, so corrections are welcome: they are in `app/lang/`.

**Reset to standard settings**, the button after undo and redo, clears layers, sculpting and settings, the list of
filaments among them, but keeps the picture, its name and what the “…” menu holds, such as the printer. Undo brings it all back.

**Save** keeps your work in a file to go on with later; what you save from now on opens in every later version,
too. The page also remembers your work by itself.

## Getting started

Open [**the website**](https://nusi42.github.io/Sculptix/). The first picture loads the AI, about 30 MB, once.
After that it also works there without a network, and opens at once: a newer version is fetched meanwhile and
shows on the next visit.

Or keep it as a file:

1. Download
   [**Sculptix.html**](https://github.com/Nusi42/Sculptix/releases/latest/download/Sculptix.html)
   from the latest release. It is about 54 MB, because the AI is inside.
2. Open it in a browser with WebGL 2, which all current ones have.

Everything is computed on your device, the AI too. Your pictures are never sent anywhere. Only the
map comes from the internet, once you open it: its services see which part you look at and what you search for.
What changed in each version is in [HISTORY.md](HISTORY.md).

The colours on the screen are a prediction. How a filament covers differs from brand to brand, so print
the test card before a large print.

## How it is built

```mermaid
flowchart LR
  subgraph file [Sculptix.html]
    page["The page<br/>settings, brushes"]
    viewer["3D view<br/>(WebGL 2)"]
    subgraph one [Worker]
      engine["engine/<br/>heights, colours, solids"]
      kernel["Manifold<br/>(WebAssembly)"]
    end
    subgraph two [Worker]
      ai["Depth and outlines<br/>(ONNX Runtime)"]
    end
  end
  files["3MF · STL · OBJ"]
  page -- picture --> ai
  ai -- depth --> engine
  page -- design --> engine
  engine <--> kernel
  engine -- heights, triangles --> viewer
  engine --> files
```

`engine/` turns a picture and a design into heights, colours, solids and files and knows nothing of
the page; `app/` is the page. Vite puts it all into one file. What is computed and how, and the
project file: [docs/how-it-works.md](docs/how-it-works.md).

To work on it you need Node 24 or newer:

```sh
npm ci                            # also turns on the git hooks
npm run models                    # once: downloads the AI for the build
npx playwright install chromium   # once, for the page tests
npm run dev                       # the page, at the address it prints
npm run build                     # dist/index.html, the whole program, and dist/site/
npm run check                     # every check there is
```

The animations on this page are recorded from the program itself with
`npm run readme:media`. See [CONTRIBUTING.md](CONTRIBUTING.md) and
[docs/releasing.md](docs/releasing.md).

## Credits

[Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) (Small, Apache-2.0) estimates the depth,
[SlimSAM](https://github.com/czg1225/SlimSAM) (Apache-2.0) finds outlines, and
[ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT) runs both.
Maps are made of data from [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), served by
[OpenFreeMap](https://openfreemap.org) in the schema of [OpenMapTiles](https://www.openmaptiles.org/); heights come from
[Mapterhorn](https://mapterhorn.com/attribution) and the
[Terrain Tiles](https://registry.opendata.aws/terrain-tiles) ([sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)), roofs from the [Overpass API](https://overpass-api.de/), places from
[Photon](https://photon.komoot.io/). Whoever publishes such a print has to name OpenStreetMap.
[Manifold](https://github.com/elalish/manifold) (Apache-2.0) computes the solids.
The fonts are open ones, too. **About** shows the licences.
[HueForge](https://shop.thehueforge.com/) made painting with filament known; Sculptix is independent of it.

## License

[MIT](LICENSE)

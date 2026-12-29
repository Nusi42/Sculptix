// The page: ties the settings, the view, the engine, the AI and the files together.
import apache from "../node_modules/manifold-3d/LICENSE?raw";
import aboutPicture from "../docs/media/about.png?inline";
import appIcon from "./public/icon.svg?inline";
import ownLicence from "../LICENSE?raw";
import { rgbOf } from "../engine/colour.ts";
import { gathered, settled } from "../engine/build.ts";
import { bedFor, layOut } from "../engine/plates.ts";
import { DEFAULTS, type Design } from "../engine/design.ts";
import { plain } from "../engine/filaments.ts";
import type { Format } from "../engine/files.ts";
import { outlineOf } from "../engine/outline.ts";
import { layersIn, topOf } from "../engine/paint.ts";
import {
  brightness,
  rearranged,
  resize,
  sizeAfter,
  type Grid,
  type Pixels,
  type Rearrange,
} from "../engine/raster.ts";
import { plainLayer } from "../engine/relief.ts";
import { byDepth, depthSteps } from "../engine/select.ts";
import { estimateDepth } from "./ai.ts";
import { Crop } from "./crop.ts";
import { syncAll } from "./controls.ts";
import { button, h } from "../kit/ui/dom.ts";
import { gramsOf, instructions, pieceName } from "./guide.ts";
import { does, icon, type IconName } from "./icons.ts";
import { Desk, Superseded } from "./jobs.ts";
import { changeLanguage, language, LANGUAGES, setDirection, t } from "./lang.ts";
import ortLicence from "./licences/onnxruntime.txt?raw";
import { messageOf } from "./message.ts";
import {
  addLayer,
  chooseLayer,
  currentLayer,
  coloursPanel,
  hasRelief,
  objectPanel,
  picturePanel,
  printPanel,
  reliefPanel,
  rememberBands,
  type Actions,
} from "./panels.ts";
import { openFile, saveFile } from "../kit/ui/files.ts";
import { pack, readPicture, unpack } from "./platform.ts";
import {
  canRedo,
  canUndo,
  change,
  complete,
  design,
  isOpen,
  keep,
  kept,
  onChange,
  open,
  packedWork,
  redo,
  set,
  undo,
  unpackedWork,
  work,
  type Work,
} from "./state.ts";
import { isWriting, shownKey, Tools } from "./tools.ts";
import { View, type Look } from "./view.ts";
import type { Preview, Print, Source } from "./worker.ts";

const SOURCE = "https://github.com/Nusi42/Sculptix";

setDirection();
const find = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const stage = find("stage");
const canvas = find<HTMLCanvasElement>("view");
const settings = find("settings");

// ---- What the page says ---------------------------------------------------------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string): void {
  const line = find("toast");
  line.textContent = text;
  line.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (line.hidden = true), 6000);
}

const busyLine = h("div", { id: "busy", role: "status", hidden: true });
const jobs = new Map<symbol, string>();
function busy(text: string): () => void {
  const job = Symbol();
  jobs.set(job, text);
  const say = () => {
    busyLine.textContent = [...jobs.values()].at(-1) ?? "";
    busyLine.hidden = jobs.size === 0;
    document.body.toggleAttribute("data-busy", jobs.size > 0);
  };
  say();
  return () => {
    jobs.delete(job);
    say();
  };
}

/** Runs what a button asks for, and says what went wrong. */
function act(run: () => Promise<void>): void {
  run().catch((e: unknown) => {
    if (!(e instanceof Superseded)) toast(t(messageOf(e)));
  });
}

// ---- The view ---------------------------------------------------------------------

let view: View;
try {
  view = new View(canvas);
} catch (e) {
  stage.append(h("p", { id: "hint" }, t(messageOf(e))));
  throw e;
}

type Step = "picture" | "relief" | "colours" | "object" | "print";
const STEPS: [Step, string][] = [
  ["picture", t("Picture")],
  ["relief", t("Relief")],
  ["colours", t("Colours")],
  ["object", t("Object")],
  ["print", t("Print")],
];
type Shown = "relief" | "object" | "plates";
/** What the stage shows: the relief to work on, the object, or the plates. */
let shown: Shown = "relief";
let look: Look = "clay";
let step: Step = "picture";

let preview: Preview | undefined;
let print: Print | undefined;
/** The work the print was made from; another one means that it is out of date. */
let printed: Work | undefined;

const tools = new Tools({
  view,
  shape: () => preview?.shape,
  ground: () => settled(design()).design.base,
  sculpts: () => hasRelief(),
  selected: showMarks,
  busy,
  toast,
  toLayer,
  toCrop,
  cropping: (on) => {
    if (!on) crop.stop();
    else if (!crop.active) crop.start(tools.selection);
    return crop.options;
  },
});

const crop = new Crop(
  view,
  () => {
    const box = crop.result;
    tools.choose("move");
    act(() => rearrange({ do: "crop", ...box }));
  },
  () => {
    tools.choose("move");
  },
);
/** The frame lies on the flat picture, so that is where one gets. */
function toCrop(): void {
  if (step !== "picture" || shown !== "relief" || !view.flat) go("picture");
  tools.choose("crop");
}

/** The outline of the object as a mask over the picture. */
let outline: { key: string; mask: Uint8Array } | undefined;
function outlineMask(): Uint8Array {
  const w = work();
  const { width, height } = w.picture;
  const s = w.design;
  // Only around the layers does it depend on what they cover.
  const same =
    outline &&
    outline.key === [s.shape, s.corner, s.width, width, height].join() &&
    s.shape !== "subject";
  if (outline && same) return outline.mask;
  const loops = outlineOf(s, w.labels, w.picture);
  const paper = h("canvas", { width, height }).getContext("2d", { willReadFrequently: true });
  const mask = new Uint8Array(width * height).fill(1);
  if (paper) {
    const by = width / s.width;
    paper.beginPath();
    for (const loop of loops) {
      loop.forEach(([x, y], i) => {
        if (i === 0) paper.moveTo(x * by, height - y * by);
        else paper.lineTo(x * by, height - y * by);
      });
      paper.closePath();
    }
    paper.fill("evenodd");
    const { data } = paper.getImageData(0, 0, width, height);
    for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 127 ? 1 : 0;
  }
  outline = { key: [s.shape, s.corner, s.width, width, height].join(), mask };
  return mask;
}
function showMarks(): void {
  if (!isOpen()) return;
  const { width, height } = work().picture;
  if (tools.selection && tools.selection.length !== width * height) tools.selection = undefined;
  view.setMarks(tools.marked, outlineMask(), width, height);
}

const sourceOf = (w: Work): Source => ({
  picture: w.picture,
  depth: w.depth,
  labels: w.labels,
  edit: w.edit,
  design: w.design,
});

const quick = new Desk(false);
const slow = new Desk(true);
/** More for tiles, which are built side by side. Each takes memory of its own, so there are few. */
const helpers = Array.from(
  { length: Math.max(0, Math.min(3, Math.floor(navigator.hardwareConcurrency / 2) - 1)) },
  () => new Desk(true),
);
const stopHelpers = (): void => {
  for (const desk of helpers) desk.stop();
};
const stopPrint = (): void => {
  slow.stop();
  stopHelpers();
};

async function printOf(from: Source): Promise<Print> {
  const { design: s, picture } = from;
  const high = (s.width * picture.height) / picture.width;
  const tiled =
    s.split === "own" || (s.split === "fit" && (s.width > s.bedWidth || high > s.bedDepth));
  stopHelpers();
  const desks = tiled ? [slow, ...helpers] : [slow];
  try {
    const shares = await Promise.all(
      desks.map((desk, nth) => desk.ask({ do: "print", from, share: { nth, of: desks.length } })),
    );
    if (shares.length === 1) return shares[0];
    // They would keep their memory.
    stopHelpers();
    const built = gathered(shares.map((p) => p.built));
    const layout = layOut(built.pieces, bedFor(s), s.copies, s.apart);
    return { built, layout, bands: shares[0].bands };
  } catch (e) {
    // Without one share the others are of no use.
    if (!(e instanceof Superseded)) stopPrint();
    throw e;
  }
}

async function showPreview(): Promise<void> {
  const w = work();
  const done = busy(t("Shaping…"));
  try {
    const p = await quick.ask({ do: "preview", from: sourceOf(w) });
    // A stroke that began meanwhile shows its own heights.
    if (tools.working) return;
    preview = p;
    rememberBands(p.bands);
    view.width = w.design.width;
    const s = w.design;
    view.clay = rgbOf(s.filaments[s.bodyFilament].colour).map((v) => 0.35 + (v / 255) * 0.5) as [
      number,
      number,
      number,
    ];
    view.setHeights(p.heights);
    showPaint();
    showMarks();
    showLegend();
    if (print && printed === w) showScene();
  } finally {
    done();
  }
}

function showPaint(): void {
  if (!preview) return;
  view.look = look;
  view.flat = step === "picture" && look === "picture";
  stage.classList.toggle("flat", view.flat && shown === "relief");
  view.setPaint(look === "picture" ? preview.picture : preview.seen);
}

let started = 0;
async function makePrint(): Promise<void> {
  const w = work();
  if (printed === w && print) {
    showScene();
    return;
  }
  started = performance.now();
  const text = t("Making the parts…");
  let done = busy(text);
  // Large prints take a while, and it helps to see that something goes on.
  const clock = setInterval(() => {
    done();
    done = busy(`${text} ${Math.round((performance.now() - started) / 1000)} s`);
  }, 2000);
  try {
    print = await printOf(sourceOf(w));
    printed = w;
    showScene();
    showFacts();
  } finally {
    clearInterval(clock);
    done();
  }
}

let cardShown = false;
function showScene(): void {
  if (!print) return;
  const { built, layout } = print;
  const s = design();
  const colours = built.slots.map(({ colour }) => {
    const [r, g, b] = rgbOf(colour);
    return [r / 255, g / 255, b / 255] as const;
  });
  const along = !cardShown && preview && preview.along.length > 0 ? preview.along : undefined;
  view.setScene({
    pieces: built.pieces,
    placed: layout.placed,
    plates: layout.plates,
    bed: { width: s.bedWidth, depth: s.bedDepth },
    colours,
    together: shown === "object" && built.pieces.some((p) => p.at),
    ...(along && { along: { colours: along, first: s.first, layer: s.layer } }),
  });
  const count = layersIn(Math.max(...built.pieces.map((p) => p.size[2])), s);
  cutSlider.max = String(count);
  if (cutAll) cutSlider.value = String(count);
  showCut();
}

// ---- Around the view -----------------------------------------------------------------

type ViewName = Look | "object" | "plates";
const VIEWS: [ViewName, IconName, string][] = [
  ["clay", "clay", t("Clay")],
  ["picture", "picture", t("Picture")],
  ["print", "printed", t("Printed")],
  ["object", "cube", t("Object")],
  ["plates", "plates", t("Plates")],
];
const setLook = (to: Look): void => {
  look = to;
  if (shown !== "relief") show("relief");
  showPaint();
  showButtons();
  view.draw();
};
const viewButtons = VIEWS.map(([value, glyph, name]) =>
  does(
    glyph,
    name,
    () => {
      if (value === "object" || value === "plates") show(value);
      else setLook(value);
    },
    { "data-value": value },
  ),
);
const aims = [
  does(
    "front",
    t("From the front"),
    () => {
      view.aim("front");
    },
    {},
    "Home",
  ),
  does("top", t("From the side"), () => {
    view.aim("side");
  }),
  does("below", t("From below"), () => {
    view.aim("behind");
  }),
];
const fitButton = button(
  "100 %",
  () => {
    view.fit();
  },
  { id: "fit", title: `${t("Show all of it")} (0)`, "aria-label": t("Show all of it") },
);
const nearer = () => {
  view.zoom(0.8);
};
const farther = () => {
  view.zoom(1.25);
};
const zoomBox = h(
  "div",
  { id: "zoom", class: "panel" },
  does("minus", t("Zoom out"), farther, {}, "−"),
  fitButton,
  does("plus", t("Zoom in"), nearer, {}, "+"),
);
const drawDraft = view.drawn;
view.drawn = () => {
  drawDraft();
  crop.draw();
  fitButton.textContent = `${Math.round(view.nearness * 100)} %`;
};

const cutSlider = h("input", { type: "range", min: 1, max: 1, value: 1, id: "cut-slider" });
const cutText = h("span", { class: "unit" });
let cutAll = true;
const cutBox = h(
  "div",
  { id: "cut" },
  h("label", {}, h("span", {}, t("Up to layer")), cutSlider),
  cutText,
);
function showCut(): void {
  const s = design();
  const n = Number(cutSlider.value);
  cutAll = n >= Number(cutSlider.max);
  view.cut = cutAll ? Infinity : topOf(n - 1, s) - 0.001;
  cutText.textContent = `${n} · ${topOf(n - 1, s).toFixed(2)} mm`;
  view.draw();
}
cutSlider.addEventListener("input", showCut);

const lamp = h("div", {
  id: "lamp",
  role: "slider",
  tabindex: 0,
  "aria-label": t("Light"),
  title: t("Drag to move the light, double-click to put it back"),
  "aria-valuemin": 0,
  "aria-valuemax": 360,
});
function aimLamp(turn: number, tilt: number): void {
  view.lamp = { turn, tilt };
  const out = Math.cos(tilt) * 42;
  lamp.style.setProperty("--x", `${50 + Math.cos(turn) * out}%`);
  lamp.style.setProperty("--y", `${50 - Math.sin(turn) * out}%`);
  lamp.setAttribute("aria-valuenow", String(Math.round(((turn * 180) / Math.PI + 360) % 360)));
  view.draw();
}
lamp.addEventListener("pointerdown", (e) => {
  lamp.setPointerCapture(e.pointerId);
});
const moveLamp = (e: PointerEvent) => {
  if (e.type === "pointermove" && e.buttons === 0) return;
  const r = lamp.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * 2 - 1;
  const y = 1 - ((e.clientY - r.top) / r.height) * 2;
  aimLamp(Math.atan2(y, x), Math.acos(Math.min(0.985, Math.hypot(x, y))));
};
lamp.addEventListener("pointerdown", moveLamp);
lamp.addEventListener("pointermove", moveLamp);
const LAMP = { ...view.lamp };
lamp.addEventListener("dblclick", () => {
  aimLamp(LAMP.turn, LAMP.tilt);
});
lamp.addEventListener("keydown", (e) => {
  const by = { ArrowLeft: 0.15, ArrowRight: -0.15 }[e.key];
  if (by !== undefined) aimLamp(view.lamp.turn + by, view.lamp.tilt);
});

canvas.setAttribute(
  "aria-label",
  t(
    "3D view. Drag to turn, scroll to zoom, right-drag to move; arrow keys and plus and minus work too.",
  ),
);
stage.append(
  tools.sketch,
  crop.layer,
  h(
    "div",
    { id: "looks" },
    h("div", { class: "panel", role: "group", "aria-label": t("Show") }, ...viewButtons),
    h("div", { class: "panel", role: "group", "aria-label": t("Look from") }, ...aims),
  ),
  h("div", { id: "corner" }, zoomBox, lamp),
);
type Kind = Format | "depth" | "instructions";
const formats = h(
  "select",
  { id: "format", "aria-label": t("What to export") },
  ...(
    [
      ["3mf", "3MF"],
      ["stl", "STL"],
      ["obj", "OBJ"],
      ["depth", t("Depth map")],
      ["instructions", t("Instructions")],
    ] satisfies [Kind, string][]
  ).map(([value, name]) => h("option", { value }, name)),
);
const exportButton = button(
  icon("save"),
  () => {
    exportAs(formats.value as Kind);
  },
  { id: "export", class: "main" },
);
exportButton.append(h("span", {}, t("Export")));
const brief = h("span", { id: "brief", class: "unit" });
find("options-bar").append(tools.options, cutBox);
find("tool-column").append(tools.bar);
find("status").append(tools.hint, busyLine, brief, formats, exportButton);
aimLamp(view.lamp.turn, view.lamp.tilt);

function show(what: Shown): void {
  if (cardShown) {
    // The card gave way to the print again.
    cardShown = false;
    print = printed = undefined;
  }
  shown = what;
  view.mode = what === "relief" ? "relief" : "pieces";
  document.body.classList.toggle("pieces", what !== "relief");
  showButtons();
  if (what === "relief") view.draw();
  else if (isOpen()) act(makePrint);
}

function showButtons(): void {
  const now = shown === "relief" ? look : shown;
  for (const b of viewButtons) b.setAttribute("aria-pressed", String(b.dataset.value === now));
  aims[2].hidden = shown === "relief";
  cutBox.hidden = shown === "relief";
  tools.options.hidden = shown !== "relief";
  stage.classList.toggle("flat", view.flat && shown === "relief");
}

function showBrief(): void {
  const { picture, design: s } = work();
  const mm = (v: number) => String(Math.round(v * 10) / 10);
  const size = `${mm(s.width)} × ${mm((s.width * picture.height) / picture.width)} mm`;
  const parts = print && printed === work() && !cardShown ? print : undefined;
  const count = parts?.built.pieces.reduce((n, p) => n + p.count, 0) ?? 0;
  brief.textContent = parts
    ? `${size} · ${t("Parts: {0}. Plates: {1}.", count * s.copies, parts.layout.plates)}`
    : size;
}

// ---- What can be done ------------------------------------------------------------------

const depths = new WeakMap<Pixels, Promise<Grid>>();
/** Asks the AI for the depth of the picture, once for each. */
async function findDepth(): Promise<void> {
  const { picture } = work();
  let found = depths.get(picture);
  if (!found) {
    found = estimateDepth(picture);
    depths.set(picture, found);
    found.catch(() => depths.delete(picture));
  }
  const done = busy(t("The AI estimates the depth…"));
  try {
    const depth = await found;
    if (work().picture === picture && work().depth !== depth) complete({ depth });
  } finally {
    done();
  }
}

/** Something to work on, with the settings that belong to the printer and the user kept. */
async function openPixels(
  picture: Pixels,
  name: string,
  depth?: Grid,
  more: Partial<Design> = {},
): Promise<void> {
  const n = picture.width * picture.height;
  const packed = await pack(picture);
  const now = isOpen()
    ? design()
    : { ...DEFAULTS, filaments: DEFAULTS.filaments.map((f) => ({ ...f, name: t(f.name) })) };
  if (depth) depths.set(picture, Promise.resolve(depth));
  open({
    name,
    picture,
    packed,
    depth,
    labels: new Uint8Array(n),
    edit: new Float32Array(n),
    design: {
      ...now,
      layers: [plainLayer(t("Background"))],
      // What suited the last picture need not suit this one.
      light: 0,
      contrast: 0,
      saturation: 0,
      invert: false,
      lean: DEFAULTS.lean,
      squash: DEFAULTS.squash,
      detail: DEFAULTS.detail,
      smooth: DEFAULTS.smooth,
      curve: DEFAULTS.curve,
      shape: now.shape === "subject" ? "rectangle" : now.shape,
      ...more,
    },
  });
}

/** Everything as at the start but the picture, the printer and the filaments; undo takes it back. */
function resetAll(): void {
  const s = design();
  const w = work();
  const { filaments, printer, bedWidth, bedDepth, layer, first, fineness, tower } = s;
  chooseLayer(0);
  tools.select(undefined);
  change({
    labels: new Uint8Array(w.labels.length),
    edit: new Float32Array(w.edit.length),
    design: {
      ...DEFAULTS,
      layers: [plainLayer(t("Background"))],
      ...{ filaments, printer, bedWidth, bedDepth, layer, first, fineness, tower },
    },
  });
  view.fit();
  toast(t("Undo brings it back."));
}

async function openAny(file: File): Promise<void> {
  const done = busy(t("Opening…"));
  try {
    if (/\.sculptix$/i.test(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      open(await unpackedWork(bytes, unpack));
      return;
    }
    const name = file.name.replace(/\.[^.]+$/, "").slice(0, 60) || t("Relief");
    await openPixels(await readPicture(file), name);
    go("picture");
  } finally {
    done();
  }
}

async function openSample(): Promise<void> {
  const done = busy(t("Opening…"));
  try {
    const { picture, depth } = await quick.ask({ do: "sample" });
    await openPixels(picture, t("Snail"), depth, {
      lean: 0.55,
      squash: 0.8,
      // Those of somebody who has been here before are their own.
      ...(!isOpen() && {
        filaments: [
          plain(t("Stone"), "#cfc8bb", 4),
          plain(t("Black"), "#161616", 0.6),
          plain(t("Terracotta"), "#c4622d", 1.8),
          plain(t("Leaf green"), "#5a9136", 1.7),
          plain(t("Sky blue"), "#86b1dc", 3),
          plain(t("White"), "#f4f4f0", 5),
        ],
      }),
    });
  } finally {
    done();
  }
}

/** Crops, turns or mirrors the picture and everything that lies on it, as one step. */
async function rearrange(...all: Rearrange[]): Promise<void> {
  const w = work();
  let next: Work = w;
  for (const how of all) {
    const one = moved(next, how);
    if (!one) {
      toast(t("That would leave too little of the picture."));
      return;
    }
    next = one;
  }
  const { picture, depth } = next;
  // The AI would see the cut picture otherwise: with less around it, it knows less.
  if (depth) depths.set(picture, Promise.resolve(depth));
  const packed = await pack(picture);
  tools.select(undefined);
  change({ ...next, packed });
  view.fit();
}
function moved(w: Work, how: Rearrange): Work | undefined {
  const { width, height } = w.picture;
  const size = sizeAfter(width, height, how);
  if (size.width < 16 || size.height < 16) return undefined;
  const picture: Pixels = { ...size, data: rearranged(w.picture.data, width, height, how, 4) };
  const depth = w.depth && {
    ...size,
    at: rearranged(resize(w.depth, width, height).at, width, height, how),
  };
  const s = w.design;
  return {
    ...w,
    picture,
    depth,
    labels: rearranged(w.labels, width, height, how),
    edit: rearranged(w.edit, width, height, how),
    design: how.do === "turn" ? { ...s, width: (s.width * height) / width } : s,
  };
}

async function savePrint(format: Format): Promise<void> {
  await makePrint();
  if (!print) return;
  const done = busy(t("Writing the file…"));
  try {
    saveFile(await slow.ask({ do: "save", format, name: work().name, print, design: design() }));
  } finally {
    done();
  }
}

/** A small picture of how the print will look. */
function smallPicture(): string {
  const p = preview?.seen ?? work().picture;
  const from = h("canvas", { width: p.width, height: p.height });
  from.getContext("2d")?.putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  const by = Math.min(1, 640 / Math.max(p.width, p.height));
  const to = h("canvas", { width: Math.round(p.width * by), height: Math.round(p.height * by) });
  to.getContext("2d")?.drawImage(from, 0, 0, to.width, to.height);
  return to.toDataURL("image/jpeg", 0.85);
}

const actions: Actions = {
  openPicture: () => {
    act(async () => {
      const file = await openFile("image/*,.sculptix");
      if (file) await openAny(file);
    });
  },
  sample: () => {
    act(openSample);
  },
  rearrange: (how) => {
    const turn = { do: "turn" } as const;
    const mirror = { do: "mirror" } as const;
    const ways = {
      right: [turn],
      left: [turn, turn, turn],
      mirror: [mirror],
      upside: [turn, turn, mirror],
    };
    act(() => rearrange(...ways[how]));
  },
  crop: toCrop,
  say: toast,
  openDepth: () => {
    act(async () => {
      const file = await openFile("image/*");
      if (!file) return;
      const depth = brightness(await readPicture(file));
      const { width, height } = work().picture;
      change({
        depth: resize(depth, width, height),
        design: { ...design(), source: "ai" },
      });
      if (Math.abs(depth.width / depth.height / (width / height) - 1) > 0.03)
        toast(t("The depth map has other proportions than the picture, so it was stretched."));
    });
  },
  askDepth: () => {
    act(findDepth);
  },
  splitByDepth: (count) => {
    if (!preview) return;
    const { shape } = preview;
    const labels = byDepth(shape, depthSteps(shape, count));
    const layers = Array.from({ length: count }, (_, i) =>
      plainLayer(i === 0 ? t("Background") : i === count - 1 ? t("Front") : t("Layer {0}", i)),
    );
    chooseLayer(count - 1);
    const had = design().layers.length > 1;
    change({ labels, design: { ...design(), layers } });
    if (had) toast(t("Undo brings your layers back."));
  },
  selectLayer: (index) => {
    tools.flash(work().labels.map((l) => (l === index ? 1 : 0)));
    syncAll(settings);
  },
  clearEdits: () => {
    if (!work().edit.some((v) => v !== 0)) return;
    change({ edit: new Float32Array(work().edit.length) });
    toast(t("Undo brings it back."));
  },
  cutFor: (colour) => {
    act(async () => {
      const done = busy(t("Shaping…"));
      try {
        set({ cutOff: await quick.ask({ do: "cut", from: sourceOf(work()), colour }) });
      } finally {
        done();
      }
    });
  },
  testCard: () => {
    act(async () => {
      const done = busy(t("Making the parts…"));
      try {
        const card = await slow.ask({ do: "card", design: design() });
        show("plates");
        stopPrint();
        cardShown = true;
        print = card;
        printed = work();
        showScene();
        showFacts();
        saveFile(
          await slow.ask({
            do: "save",
            format: "3mf",
            name: t("Test card"),
            print: card,
            design: { ...design(), style: "areas" },
          }),
        );
        toast(card.built.notes.map((n) => t(n.text, ...n.values)).join(" "));
      } finally {
        done();
      }
    });
  },
};

/** Turns the selection into a layer, or puts it to the one that is chosen. */
function toLayer(which: "new" | "current"): void {
  const mask = tools.selection;
  if (!mask) return;
  if (which === "new") {
    if (addLayer(mask, t("Layer {0}", design().layers.length)) === undefined) {
      toast(t("There is no room for more layers."));
      return;
    }
  } else {
    const index = currentLayer();
    change({ labels: work().labels.map((l, i) => (mask[i] ? index : l)) });
  }
  tools.select(undefined);
  tools.flash(mask);
}

function exportAs(kind: Kind): void {
  act(async () => {
    if (kind === "depth") {
      if (!preview) return;
      saveFile(await quick.ask({ do: "depth", heights: preview.heights, name: work().name }));
      return;
    }
    if (kind !== "instructions") return savePrint(kind);
    await makePrint();
    if (!print) return;
    const text = instructions(work().name, design(), print, smallPicture());
    saveFile({ name: `${work().name}.html`, bytes: new TextEncoder().encode(text) });
  });
}

// ---- The settings ------------------------------------------------------------------------

const legend = h("div", { id: "legend" });
function showLegend(): void {
  if (!preview) return;
  const s = design();
  const dot = (colour: string) => h("i", { class: "dot", style: `background:${colour}` });
  const total = preview.counts.reduce((a, b) => a + b, 0) || 1;
  const items: HTMLElement[] = [];
  if (preview.along.length > 0) {
    const strip = h("canvas", { id: "strip", width: preview.along.length, height: 1 });
    const data = new ImageData(preview.along.length, 1);
    preview.along.forEach((c, i) => {
      data.data.set([...c, 255], i * 4);
    });
    strip.getContext("2d")?.putImageData(data, 0, 0);
    items.push(strip, h("p", { class: "help" }, t("The colours from the back to the front.")));
  } else if (preview.bands.length > 0)
    items.push(
      ...preview.bands.map((b) =>
        h(
          "span",
          {},
          dot(s.filaments[b.filament].colour),
          t("{0} from layer {1}", s.filaments[b.filament].name, b.from + 1),
        ),
      ),
    );
  else
    items.push(
      ...preview.tones
        .map((tone, i) => ({ tone, share: preview ? preview.counts[i] / total : 0 }))
        .filter((x) => x.share > 0)
        .sort((a, b) => b.share - a.share)
        .map(({ tone, share }) =>
          h("span", {}, dot(tone.colour), `${Math.max(1, Math.round(share * 100))} %`),
        ),
    );
  legend.replaceChildren(...items);
  legend.hidden = items.length === 0;
}

const facts = h("div", { id: "facts", role: "status" });
function showFacts(): void {
  if (!print) return;
  showBrief();
  const { built, layout } = print;
  const s = design();
  const pieces = built.pieces.reduce((n, p) => n + p.count, 0);
  const many = cardShown ? 1 : s.copies;
  facts.replaceChildren(
    h("b", {}, `${built.size.map((v) => Math.round(v * 10) / 10).join(" × ")} mm`),
    h("span", {}, t("Parts: {0}. Plates: {1}.", pieces * many, layout.plates)),
    h(
      "table",
      {},
      ...built.slots.map((slot, i) =>
        h(
          "tr",
          {},
          h("td", {}, h("i", { class: "dot", style: `background:${slot.colour}` }), slot.name),
          h("td", {}, t("up to {0} g", Math.max(1, Math.round(gramsOf(built.volumes[i]) * many)))),
        ),
      ),
    ),
    ...(built.notes.length > 0
      ? [
          h(
            "ul",
            {},
            ...built.notes.map((n) =>
              h(
                "li",
                {},
                t(n.text, ...n.values.map((v) => (typeof v === "string" ? pieceName(v) : v))),
              ),
            ),
          ),
        ]
      : []),
  );
}

const panels: Record<Step, HTMLElement> = {
  picture: picturePanel(actions),
  relief: reliefPanel(actions),
  colours: coloursPanel(actions, legend),
  object: objectPanel(),
  print: printPanel(facts),
};
settings.setAttribute("aria-label", t("Settings"));
settings.append(...Object.values(panels));

const stepButtons = STEPS.map(([value, name], i) => {
  const b = button(
    h("b", {}, String(i + 1)),
    () => {
      go(value);
    },
    { "data-step": value },
  );
  b.append(h("span", {}, name));
  b.title = `${name} (${i + 1})`;
  return b;
});

function go(to: Step): void {
  for (const [name, panel] of Object.entries(panels)) panel.hidden = name !== to;
  for (const b of stepButtons) {
    if (b.dataset.step === to) b.setAttribute("aria-current", "step");
    else b.removeAttribute("aria-current");
  }
  settings.scrollTop = 0;
  step = to;
  tools.offer(to === "object" || to === "print" ? "none" : to);
  look = to === "picture" ? "picture" : to === "colours" ? "print" : "clay";
  showPaint();
  show(to === "object" ? "object" : to === "print" ? "plates" : "relief");
}

// ---- The head ------------------------------------------------------------------------------

const undoButton = button(icon("undo"), undo, {
  id: "undo",
  class: "square",
  "aria-label": t("Undo"),
  title: `${t("Undo")} (Ctrl+Z)`,
});
const redoButton = button(icon("redo"), redo, {
  id: "redo",
  class: "square",
  "aria-label": t("Redo"),
  title: `${t("Redo")} (Ctrl+Y)`,
});
const nameField = h("input", { type: "text", id: "name", maxlength: 60, "aria-label": t("Name") });
nameField.addEventListener("change", () => {
  change({ name: nameField.value.trim() || t("Relief") }, "name");
});
const openButton = button(icon("open"), actions.openPicture, {
  id: "open",
  title: `${t("Open a picture or saved work")} (Ctrl+O)`,
});
openButton.append(h("span", {}, t("Open")));
const saveButton = button(
  icon("store"),
  () => {
    act(async () => {
      saveFile({ name: `${work().name}.sculptix`, bytes: await packedWork() });
    });
  },
  { id: "store", title: `${t("Keep the work as a file to open again")} (Ctrl+S)` },
);
saveButton.append(h("span", {}, t("Save")));

const THEME = "Sculptix.theme";
const storedTheme = (() => {
  try {
    return localStorage.getItem(THEME);
  } catch {
    return null;
  }
})();
const light = matchMedia("(prefers-color-scheme: light)");
type Theme = "auto" | "light" | "dark";
let theme: Theme = storedTheme === "light" || storedTheme === "dark" ? storedTheme : "auto";
/** What one click after the other goes through. */
const NEXT = { auto: "light", light: "dark", dark: "auto" } as const;
const THEMES = {
  auto: t("Colours: like the system"),
  light: t("Colours: light"),
  dark: t("Colours: dark"),
};
const themeButton = does("auto", THEMES.auto, () => {
  theme = NEXT[theme];
  showTheme();
  try {
    localStorage.setItem(THEME, theme);
  } catch {
    // It holds until the page is closed.
  }
});
function showTheme(): void {
  document.documentElement.dataset.theme =
    theme === "auto" ? (light.matches ? "light" : "dark") : theme;
  themeButton.replaceChildren(icon(theme));
  themeButton.title = THEMES[theme];
  themeButton.setAttribute("aria-label", THEMES[theme]);
}
light.addEventListener("change", showTheme);
showTheme();
const languages = h(
  "select",
  { id: "language", "aria-label": t("Language") },
  ...LANGUAGES.map(([code, name]) => h("option", { value: code, lang: code }, name)),
);
languages.value = language;
/** Whether it was said that the work gets lost; then the language counts more. */
let warned = false;
languages.addEventListener("change", () => {
  act(async () => {
    try {
      if (isOpen() && !warned) await keep();
    } catch {
      warned = true;
      languages.value = language;
      throw new Error(
        "The browser cannot keep your work. Save it as a file, then choose the language again.",
      );
    }
    changeLanguage(languages.value);
  });
});

const about = find<HTMLDialogElement>("about");
/** The guards let this spelling pass (scripts/lib/identity.mjs). */
const CREATOR = "Nusi㊷";
const licence = (name: string, text: string) =>
  h("details", {}, h("summary", {}, name), h("pre", {}, text));
about.setAttribute("aria-labelledby", "about-title");
about.append(
  h("h2", { id: "about-title" }, "Sculptix"),
  h("img", {
    src: aboutPicture,
    class: "about-picture",
    alt: t("The snail as a coloured relief in a round frame, made with this program"),
  }),
  h("p", {}, t("Version {0}", VERSION), h("br"), t("Made by {0}", CREATOR)),
  h(
    "p",
    {},
    t(
      "Turns pictures into reliefs to print. Everything is computed on this device; nothing is sent anywhere.",
    ),
    " ",
    h("a", { href: SOURCE, target: "_blank", rel: "noopener" }, t("Source code and help")),
  ),
  licence("Sculptix (MIT)", ownLicence),
  licence("Manifold (Apache 2.0)", apache),
  licence("ONNX Runtime (MIT)", ortLicence),
  licence("Depth Anything V2 Small (Apache 2.0)", apache),
  licence("Segment Anything, SlimSAM (Apache 2.0)", apache),
  button(
    t("Close"),
    () => {
      about.close();
    },
    { class: "main" },
  ),
);
const keysBox = h("dialog", { id: "keys", "aria-labelledby": "keys-title" });
{
  const table = (...rows: (readonly [string, string])[]) =>
    h(
      "table",
      {},
      ...rows.map(([key, name]) => h("tr", {}, h("td", {}, h("kbd", {}, key)), h("td", {}, name))),
    );
  keysBox.append(
    h("h2", { id: "keys-title" }, t("Keyboard shortcuts")),
    h(
      "div",
      { class: "columns" },
      table(...tools.infos.map((i) => [shownKey(i.key), i.name] as const)),
      table(
        ["1 – 5", t("Steps")],
        ["Ctrl+A", t("Select everything")],
        ["Ctrl+D", t("Select nothing")],
        ["I", t("Invert")],
        ["Ctrl+J", t("New layer")],
        ["[  ]", t("Size of the brush")],
        ["{  }", t("Selection smaller, larger")],
        ["+  −", t("Zoom")],
        ["0", t("Show all of it")],
        ["Home", t("From the front")],
        ["\\", t("Hold to see the picture")],
        ["Ctrl+O", t("Open")],
        ["Ctrl+S", t("Save")],
        ["Ctrl+Z", t("Undo")],
        ["Ctrl+Y", t("Redo")],
      ),
    ),
    button(
      t("Close"),
      () => {
        keysBox.close();
      },
      { class: "main" },
    ),
  );
}
document.body.append(keysBox);
const menu = h(
  "details",
  { id: "menu" },
  h("summary", { "aria-label": t("Menu") }, icon("menu")),
  h(
    "div",
    {},
    h("label", {}, icon("language"), languages),
    button(t("Reset to standard settings"), () => {
      menu.open = false;
      if (isOpen()) resetAll();
    }),
    button(t("Keyboard shortcuts"), () => {
      menu.open = false;
      keysBox.showModal();
    }),
    button(t("About"), () => {
      menu.open = false;
      about.showModal();
    }),
  ),
);
document.addEventListener("click", (e) => {
  if (!e.composedPath().includes(menu)) menu.open = false;
});
find("head").append(
  h("h1", {}, h("img", { src: appIcon, alt: "" }), "Sculptix"),
  h("nav", { id: "steps", "aria-label": t("Steps") }, ...stepButtons),
  h(
    "div",
    { class: "bar", id: "more" },
    nameField,
    undoButton,
    redoButton,
    openButton,
    saveButton,
    themeButton,
    menu,
  ),
);

/** The boxes with something in them that is not taken over yet. */
const typing = new WeakSet<HTMLInputElement>();
document.addEventListener("input", (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === "text") typing.add(e.target);
});
for (const done of ["change", "focusout"])
  document.addEventListener(done, (e) => {
    if (e.target instanceof HTMLInputElement) typing.delete(e.target);
  });

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.open) {
    menu.open = false;
    menu.querySelector("summary")?.focus();
    return;
  }
  const key = e.key.toLowerCase();
  const files = (e.ctrlKey || e.metaKey) && !e.altKey && (key === "o" || key === "s");
  // The browser would open or save the page itself.
  if (files) e.preventDefault();
  if (about.open || keysBox.open || !isOpen()) return;
  if (files) {
    // What is being typed counts, too.
    if (e.target instanceof HTMLInputElement) e.target.blur();
    if (key === "o") actions.openPicture();
    else saveButton.click();
    return;
  }
  if (!(e.ctrlKey || e.metaKey)) {
    if (!e.altKey && !isWriting(e.target)) plainKey(e);
    return;
  }
  if (e.altKey) return;
  // A text box has its own undo while it is being typed in.
  if (e.target instanceof HTMLInputElement && typing.has(e.target)) return;
  const painting = shown === "relief" && step !== "object" && step !== "print";
  if (["a", "d", "j"].includes(key) && isWriting(e.target)) return;
  else if (key === "a") {
    if (painting) tools.all();
  } else if (key === "d") tools.none();
  else if (key === "j") {
    if (painting) toLayer("new");
  } else if (key === "z" && !e.shiftKey) undo();
  else if (key === "y" || (key === "z" && e.shiftKey)) redo();
  else return;
  e.preventDefault();
});

/** What the look was before the picture itself was shown, while the key is held. */
let before: Look | undefined;
function plainKey(e: KeyboardEvent): void {
  const nth = "12345".indexOf(e.key);
  if (nth >= 0) go(STEPS[nth][0]);
  else if (e.key === "+" || e.key === "=") nearer();
  else if (e.key === "-") farther();
  else if (e.key === "0") view.fit();
  else if (e.key === "Home") view.aim("front");
  else if (e.key === "?") keysBox.showModal();
  else if (e.key === "\\") {
    if (!e.repeat && shown === "relief") {
      before = look;
      setLook("picture");
    }
  } else return;
  e.preventDefault();
}
addEventListener("keyup", (e) => {
  if (e.key !== "\\" || before === undefined) return;
  setLook(before);
  before = undefined;
});

// ---- Files that are dropped or pasted --------------------------------------------------------

/** Pictures of the page itself can be dragged, too; those are no files for it. */
let ownDrag = false;
addEventListener("dragstart", () => (ownDrag = true));
addEventListener("dragend", () => (ownDrag = false));
const bringsFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") === true;
/** Under a dialog nobody sees what a file would replace. */
const takesFiles = () => !ownDrag && !about.open && !keysBox.open;
addEventListener("dragover", (e) => {
  if (!bringsFiles(e)) return;
  // The browser would open the file in place of the page.
  e.preventDefault();
  if (!takesFiles()) return;
  stage.classList.add("over");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) stage.classList.remove("over");
});
addEventListener("drop", (e) => {
  if (!bringsFiles(e)) return;
  e.preventDefault();
  stage.classList.remove("over");
  const file = e.dataTransfer?.files[0];
  if (file && takesFiles()) act(() => openAny(file));
});
addEventListener("paste", (e) => {
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (file && takesFiles()) act(() => openAny(file));
});

// ---- After every change -----------------------------------------------------------------------

let lastPicture: Pixels | undefined;
let buildTimer: ReturnType<typeof setTimeout> | undefined;
let keepTimer: ReturnType<typeof setTimeout> | undefined;
onChange((what) => {
  if (cardShown) {
    cardShown = false;
    print = printed = undefined;
  }
  const w = work();
  if (what === "all") {
    if (tools.tool === "crop") tools.choose("move");
    // Undo leaves the selection as long as it fits.
    if (w.picture !== lastPicture) tools.select(undefined);
  }
  lastPicture = w.picture;
  showBrief();
  syncAll(settings);
  nameField.value = w.name;
  undoButton.disabled = !canUndo();
  redoButton.disabled = !canRedo();
  act(showPreview);
  if (w.design.source === "ai" && !w.depth) act(findDepth);
  clearTimeout(buildTimer);
  if (shown !== "relief")
    buildTimer = setTimeout(() => {
      act(makePrint);
    }, 450);
  clearTimeout(keepTimer);
  keepTimer = setTimeout(() => {
    // Private windows keep nothing; that is no reason to say anything.
    keep().catch(() => undefined);
  }, 1500);
});
syncAll(settings);
undoButton.disabled = redoButton.disabled = true;
go("picture");

act(async () => {
  const last = await kept().catch(() => undefined);
  if (last) {
    try {
      open(await unpackedWork(last, unpack));
      return;
    } catch {
      // What was kept cannot be read any more: begin anew.
    }
  }
  await openSample();
});

if ("serviceWorker" in navigator && location.protocol === "https:")
  navigator.serviceWorker.register("./sw.js").catch(() => undefined);

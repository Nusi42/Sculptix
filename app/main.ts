// The page: ties the settings, the view, the engine, the AI and the files together.
import apache from "../node_modules/manifold-3d/LICENSE?raw";
import aboutPicture from "../docs/media/about.png?inline";
import appIcon from "./public/icon.svg?inline";
import ownLicence from "../LICENSE?raw";
import { rgbOf, sharesOf } from "../kit/print/colour.ts";
import { ledNote } from "../kit/print/film.ts";
import { materialOf } from "../kit/print/estimate.ts";
import {
  gathered,
  hasPockets,
  isApart,
  isHalf,
  outerSize,
  settled,
  standTakesMarks,
  takesMarks,
} from "../engine/build.ts";
import { inOnePiece, platesOf } from "../engine/plates.ts";
import { bedsOf } from "../kit/print/plates.ts";
import {
  asSteep,
  changedByHand,
  DEFAULTS,
  highOf,
  LIMITS,
  type Design,
  type Layer,
  type MapOrigin,
  thicknessIn,
} from "../engine/design.ts";
import type { Format } from "../engine/files.ts";
import { outlineOf } from "../engine/outline.ts";
import { layersIn, topOf } from "../engine/paint.ts";
import { LEAST } from "../engine/crop.ts";
import {
  brightness,
  clamp,
  degrees,
  rearranged,
  resize,
  sizeAfter,
  type Grid,
  type Pixels,
  type Rearrange,
  sampleAt,
} from "../engine/raster.ts";
import { plainLayer } from "../engine/relief.ts";
import { PROGRAM, USUAL_SIDE } from "../engine/project.ts";
import { byDepth, depthSteps } from "../engine/select.ts";
import { estimateDepth } from "./ai.ts";
import { Crop } from "./crop.ts";
import { rows } from "./controls.ts";
import { segments } from "../kit/ui/controls.ts";
import { keep, kept } from "../kit/work/store.ts";
import { button, h } from "../kit/ui/dom.ts";
import { Inset } from "../kit/ui/inset.ts";
import * as page from "../kit/ui/page.ts";
import { Effect } from "./effect.ts";
import { askMap, credits, routeFrom } from "./map.ts";
import { labelsOf, mapAfter, OUTSIDE, ROUTE, titleOf, WATER, type Route } from "../engine/map.ts";
import { movedHouses } from "../engine/houses.ts";
import { MODEL_ENDINGS, readModel } from "../kit/print/model.ts";
import { modelIn, seenFrom, type Side } from "../engine/model.ts";
import type { Triangles } from "../kit/print/stl.ts";
import { askSide } from "./model.ts";
import { named, nameOf } from "./named.ts";
import { Rulers } from "./rulers.ts";
import { gramsSaid, instructions, pieceName } from "./guide.ts";
import { does, icon, type IconName } from "./icons.ts";
import { Desk, Superseded } from "../kit/work/desk.ts";
import { changesIn, takenBy } from "../engine/amounts.ts";
import { changesOf, filamentsOn } from "../engine/files.ts";
import { brand } from "../kit/ui/brand.ts";
import { exportArea, tooLarge } from "../kit/ui/export.ts";
import { changesFact, changesText, ownPrice, sizeText, takenText } from "../kit/ui/filament.ts";
import { same } from "../kit/work/saved.ts";
import EngineWorker from "./worker.ts?worker&inline";
import { foldable, PHONE } from "../kit/ui/fold.ts";
import { setDirection } from "../kit/ui/lang.ts";
import { aboutBox } from "../kit/ui/about.ts";
import { headTools, lookButtons } from "../kit/ui/tools.ts";
import { changeLanguage, language, t } from "./lang.ts";
import { FONT_LICENSES } from "../kit/print/font-licenses.ts";
import type { Mark } from "../engine/marks.ts";
import { MarkFrames, rememberArts, routeTitle } from "./marks.ts";
import ortLicence from "./licences/onnxruntime.txt?raw";
import { messageOf } from "../kit/work/message.ts";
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
  rememberStep,
  type Actions,
} from "./panels.ts";
import { fileName, openable, openFile, saveFile, tellLost } from "../kit/ui/files.ts";
import { calledBy, canvasWith, pack, readPicture, unpack } from "./platform.ts";
import {
  mine,
  change,
  complete,
  design,
  isOpen,
  onChange,
  open,
  packedWork,
  set,
  start,
  begun,
  unpackedWork,
  work,
  type Work,
  usualIs,
} from "./state.ts";
import { isWriting, shownKey, Tools } from "./tools.ts";
import { SQUARE, View, type Look } from "./view.ts";
import type { Answers, Preview, Print, Request, Source } from "./worker.ts";
import { exactly, length, onUnit, sizes, units } from "./units.ts";
import { chooseNext, choiceOf, filamentsDo, nextWay, usualDesign, usualWay } from "./begin.ts";
import { printerRows } from "../kit/ui/printer.ts";
import type { Note } from "../engine/note.ts";

const SOURCE = "https://github.com/Nusi42/Sculptix";

setDirection(language);
const find = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const stage = find("stage");
const canvas = find<HTMLCanvasElement>("view");
const settings = find("settings");

// ---- What the page says ---------------------------------------------------------

const toast = page.announcer(find("toast"), 6000);

const working = h("p", { id: "working", hidden: true });
/** Says that something is being done, until what it returns is called. */
const busy = page.progress(working);

/** Runs what a button asks for, and says what went wrong. */
const act = page.runner(t, toast);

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
/** The work that the preview shows; it is a moment behind. */
let previewed: Work | undefined;
let print: Print | undefined;
/** The work the print was made from; another one means that it is out of date. */
let printed: Work | undefined;

const tools = new Tools({
  view,
  shape: () => (previewed?.picture === work().picture ? preview?.shape : undefined),
  ground: () => settled(design()).design.base,
  sculpts: () => hasRelief(),
  selected: showMarks,
  rests: () => {
    if (!missed) return;
    missed = false;
    act(showPreview);
  },
  restore: () => {
    act(showPreview);
  },
  busy,
  toast,
  explain,
  toLayer,
  toCrop,
  chooseLayerAt: (index) => {
    chooseLayer(index);
    actions.selectLayer(index);
  },
  cropping: (on) => {
    // Who goes on with the frame drawn wants what it shows; only Escape and the cross drop it.
    if (!on) applyCrop(true);
    else if (!crop.active) crop.start(tools.selection);
    return crop.options;
  },
});

const crop = new Crop(
  view,
  () => {
    applyCrop();
    tools.choose("move");
  },
  () => {
    crop.stop();
    tools.choose("move");
  },
);
/** Crops to the frame, and says so where nobody pressed the button for it. */
function applyCrop(aside = false): void {
  const { cuts, result } = crop;
  crop.stop();
  if (!cuts) return;
  act(async () => {
    if ((await rearrange({ do: "crop", ...result })) && aside)
      toast(`${t("Cropped.")} ${t("Undo brings it back.")}`);
  });
}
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
  const key = [s.shape, s.corner, s.width, width, height].join();
  if (outline?.key === key && s.shape !== "subject") return outline.mask;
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
  outline = { key, mask };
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
  design: named(w.design),
});

const deskThat = (answers: "newest" | "at once") =>
  new Desk<Request, Answers>(() => new EngineWorker(), { answers });
/** A preview is quick enough to finish; a print that nobody waits for any more is stopped. */
const quick = deskThat("newest");
const slow = deskThat("at once");
/** What somebody asked for by name is made whatever is changed meanwhile. */
const sure = new Desk<Request, Answers>(() => new EngineWorker(), { answers: "every" });
/** More for tiles, which are built side by side. Each takes memory of its own, so there are few. */
const helpers = Array.from(
  { length: clamp(Math.floor(navigator.hardwareConcurrency / 2) - 1, 0, 3) },
  () => deskThat("at once"),
);
const stopHelpers = (): void => {
  for (const desk of helpers) desk.stop();
};
const stopPrint = (): void => {
  slow.stop();
  stopHelpers();
};

async function printOf(from: Source): Promise<Print> {
  const { picture } = from;
  // As the engine makes it.
  const { design: s } = settled(from.design);
  const tiled = !inOnePiece(s, highOf(s, picture));
  stopHelpers();
  const all = [slow, ...helpers];
  // A ball has two halves.
  const desks = s.ball ? all.slice(0, 2) : tiled ? all : [slow];
  try {
    const shares = await Promise.all(
      desks.map((desk, nth) => desk.ask({ do: "print", from, share: { nth, of: desks.length } })),
    );
    if (shares.length === 1) return shares[0];
    // They would keep their memory.
    stopHelpers();
    const built = gathered(shares.map((p) => p.built));
    const layout = platesOf(built.pieces, s);
    return {
      built,
      layout,
      bands: shares[0].bands,
      along: shares[0].along,
      changes: changesIn(built, layout, s),
    };
  } catch (e) {
    // Without one share the others are of no use.
    if (!(e instanceof Superseded)) stopPrint();
    throw e;
  }
}

/** A preview came while the hand was at work, and was not shown. */
let missed = false;
async function showPreview(): Promise<void> {
  const w = work();
  const done = busy(t("Shaping…"));
  try {
    const p = await quick.ask({ do: "preview", from: sourceOf(w) });
    // A stroke that began meanwhile shows its own heights.
    if (tools.working) {
      missed = true;
      return;
    }
    preview = p;
    previewed = w;
    rememberBands(p.bands);
    rememberStep(p.step);
    rememberArts(p.arts);
    view.width = w.design.width;
    view.cuts = p.cuts;
    const s = w.design;
    view.clay = rgbOf(s.filaments[s.bodyFilament].colour).map((v) => 0.35 + (v / 255) * 0.5) as [
      number,
      number,
      number,
    ];
    view.setHeights(p.heights);
    showPaint();
    showMarks();
    still(() => {
      showLegend();
      // Some say what is really used, which is known only now.
      rows.sync(panels.print);
    });
    inset.show();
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

view.lost = () => {
  showPaint();
  showMarks();
  if (print) showScene();
};

/** What the setting in use does, over the view. */
const effect = new Effect();
/** These are at the back, so the object is turned while they are used. */
const AT_BACK = new Set(["hang", "magnetWidth", "magnetDepth"]);
const phone = matchMedia(PHONE);
/** What was chosen, said for a moment on a phone: a finger has no tooltip. */
const explained = h("p", { id: "explained", "aria-hidden": "true", hidden: true });
let explaining: ReturnType<typeof setTimeout> | undefined;
function explain(name = "", help = ""): void {
  clearTimeout(explaining);
  explained.hidden = name === "" || !phone.matches;
  explained.replaceChildren(h("b", {}, name), help && ` ${help}`);
  if (name) explaining = setTimeout(explain, 2500 + 45 * help.length);
}
stage.addEventListener(
  "pointerdown",
  () => {
    explain();
  },
  true,
);

let turnedFrom: object | undefined;
let inUse: HTMLElement | undefined;
const inset = new Inset({
  panel: settings,
  view: stage,
  content: (row, first) => {
    if (!isOpen()) return undefined;
    if (first) inUse = row;
    const back = ["keyhole", "magnets"].includes(design().hang);
    if (row === inUse && AT_BACK.has(row.dataset.key ?? "") && back && shown === "object")
      if (!turnedFrom) {
        turnedFrom = view.stance;
        view.aim("below");
      }
    return effect.of(row, first, design(), preview);
  },
  gone: turnBack,
});
function turnBack(): void {
  inUse = undefined;
  if (turnedFrom) view.stance = turnedFrom;
  turnedFrom = undefined;
}
// Who turns the object by hand looks at it as they like.
stage.addEventListener("pointerdown", () => (turnedFrom = undefined), true);
stage.append(inset.element, working, explained);

let newest = 0;
async function makePrint(): Promise<void> {
  const w = work();
  if (printed === w && print && !cardShown) {
    showScene();
    return;
  }
  // Another step or the export asks for the same: what is under way is waited for.
  if (running?.of !== w) {
    const of = w;
    const made = newPrint(w).finally(() => {
      if (running?.made === made) running = undefined;
    });
    running = { of, made };
  }
  await running.made;
}
let running: { of: Work; made: Promise<void> } | undefined;

async function newPrint(w: Work): Promise<void> {
  const own = ++newest;
  const done = busy(t("Building the parts…"));
  stage.classList.toggle("old", print !== undefined);
  try {
    print = await printOf(sourceOf(w));
    printed = w;
    cardShown = false;
    showScene();
    still(showFacts);
  } finally {
    if (own === newest) stage.classList.remove("old");
    done();
  }
}

let cardShown = false;
function showScene(): void {
  if (!print) return;
  const { built, layout, along } = print;
  const s = printed?.design ?? design();
  // Whether there is something to light follows from what was made.
  aims.sync();
  const colours = built.slots.map(({ colour }) => sharesOf(colour));
  view.setScene({
    pieces: built.pieces,
    cuts: built.cuts,
    items: layout.items,
    // The whole bed, with the strip for a prime tower.
    beds: bedsOf({ plates: layout.plates, bed: s }),
    colours,
    // A mixture of several is matt.
    finishes: built.slots.map(({ filament }) => s.filaments[filament]?.finish),
    distances: built.slots.map(({ filament }) => s.filaments[filament]?.distance),
    bend: s.bend,
    together: shown === "object" && built.pieces.some((p) => p.at ?? isHalf(p)),
    stands: s.bend > 0,
    first: s.first,
    layer: s.layer,
    ...(along.length > 0 && {
      along: along.map(([r, g, b]) => [r / 255, g / 255, b / 255] as const),
    }),
  });
  const count = layersIn(Math.max(...built.pieces.map((p) => p.size[2])), s);
  cutSlider.disabled = false;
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
  ["object", "plate", t("Object")],
  ["plates", "plates", t("Print bed")],
];
const setLook = (to: Look): void => {
  look = to;
  if (shown !== "relief") show("relief");
  showPaint();
  showButtons();
  view.draw();
};
const views = segments(
  { id: "view-of", label: t("View") },
  VIEWS.map(([value, glyph, label]) => ({
    value,
    label,
    inside: h("span", { "data-value": value }, icon(glyph), h("span", {}, label)),
  })),
  (value: ViewName) => {
    if (value === "object" || value === "plates") show(value);
    else setLook(value);
    explain(VIEWS.find(([v]) => v === value)?.[2] ?? "");
  },
);
const nearer = () => {
  view.zoom(0.8);
};
const farther = () => {
  view.zoom(1.25);
};
/** Where the slope of a stand with texts is. */
const slope = () => print?.built.pieces.find((p) => p.slope)?.slope;
const rulers = new Rulers(view, () => slope() !== undefined);
const frames = new MarkFrames({
  view,
  heights: (x, y) => {
    const g = preview?.heights;
    const by = (g?.width ?? 1) / view.width;
    return g ? sampleAt(g, x * by - 0.5, g.height - y * by - 0.5) : 0;
  },
  slope,
  top: (mark) => print?.built.tops?.get(mark),
  shown: () => shown === "object" && step === "object",
  chosen: () => {
    still(() => {
      rows.sync(panels.object);
    });
  },
});
const drawDraft = view.drawn;
view.drawn = () => {
  drawDraft();
  rulers.draw();
  frames.draw();
  crop.draw();
  canvas.dataset.nearness = String(Math.round(view.nearness * 100));
};

const cutSlider = h("input", { type: "range", min: 1, max: 1, value: 1, id: "cut-slider" });
const cutText = h("span", { class: "unit" });
// There is nothing to cut before the first print.
cutSlider.disabled = true;
let cutAll = true;
const cutBox = h(
  "div",
  { id: "up-to" },
  h("label", {}, h("span", {}, t("Up to layer")), cutSlider),
  cutText,
);
function showCut(): void {
  const s = design();
  const n = Number(cutSlider.value);
  cutAll = n >= Number(cutSlider.max);
  view.cut = cutAll ? Infinity : topOf(n - 1, s) - 0.001;
  cutText.textContent = `${n} · ${exactly(topOf(n - 1, s))}`;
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
  lamp.setAttribute("aria-valuenow", String(Math.round((degrees(turn) + 360) % 360)));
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
const aims = lookButtons(
  { icons: { icon, does }, t },
  {
    canvas,
    keys: "with Shift",
    say: toast,
    onBeds: () => shown === "plates",
    look: (from) => {
      view.aim(from);
    },
    plain: {
      storedAs: "Sculptix.plain",
      show: (plain) => {
        view.plain = plain;
      },
    },
    light: {
      storedAs: "Sculptix.lit",
      first: true,
      there: () =>
        shown !== "relief" && !cardShown && (printed?.design ?? design()).style === "lithophane",
      show: (lit) => {
        view.lit = lit;
      },
      why: () => (view.lightFault === undefined ? undefined : t(view.lightFault)),
    },
    // A relief is solid.
    cut: undefined,
    zoom: {
      closer: (times) => {
        view.zoom(1 / times);
      },
      whole: () => {
        view.fit();
      },
    },
  },
);
/** How large the squares are on which what is printed lies. */
const scale = page.scaleLine(t, () => SQUARE, exactly);
const looks = h("div", { id: "looks" }, views.element, aims.element);
stage.append(
  rulers.element,
  frames.element,
  tools.sketch,
  crop.layer,
  crop.grips.element,
  looks,
  scale.element,
  h("div", { id: "corner" }, lamp),
);
type Kind = Format | "depth" | "instructions";
const folding = foldable(document.querySelector("main") ?? document.body, {
  t,
  part: "picture",
  // More where the settings are the work.
  share: (part) => (part === "colours" || part === "print" ? 0.34 : 0.32),
});
/** What files are called; a name that was cleared is no name. */
const called = (): string => work().name.trim() || t("Relief");
const nameOfFile = (): string => fileName(work().name, t("Relief"));
const area = exportArea<Kind>(find("status"), {
  t,
  formats: [
    { value: "3mf", label: "3MF" },
    { value: "stl", label: "STL" },
    { value: "obj", label: "OBJ" },
    { value: "depth", label: t("Depth map") },
    { value: "instructions", label: t("Instructions") },
  ],
  storedAs: "Sculptix.format",
  name: {
    get: () => (isOpen() ? work().name : ""),
    put: (name) => {
      change({ name }, "name");
    },
    usual: () => t("Relief"),
  },
  act,
  run: exportAs,
  say: toast,
  first: folding.button,
});
find("options-bar").append(tools.options, cutBox, tools.hint);
find("tool-column").append(tools.bar);
aimLamp(view.lamp.turn, view.lamp.tilt);

function show(what: Shown): void {
  if (cardShown) {
    // The card gave way to the print again.
    cardShown = false;
    print = printed = undefined;
  }
  if (what !== shown) turnBack();
  shown = what;
  view.mode = what;
  document.body.classList.toggle("pieces", what !== "relief");
  showButtons();
  if (what === "relief") view.draw();
  else if (isOpen()) act(makePrint);
  showFacts();
}

// On a phone the bar above the view is empty most of the time: what is shown is chosen there then.
function placeLooks(): void {
  const free = phone.matches && shown === "relief" && tools.options.childElementCount === 0;
  const to = free ? find("options-bar") : looks;
  if (views.element.parentElement !== to) to.prepend(views.element);
}
phone.addEventListener("change", placeLooks);
new MutationObserver(placeLooks).observe(tools.options, { childList: true });

function showButtons(): void {
  const now = shown === "relief" ? look : shown;
  views.show(now);
  scale.element.hidden = shown === "relief";
  // A relief is a picture on the wall: only from the front and the corner is there something to see.
  // The relief as it is worked on is always plain.
  find("plain").hidden = shown === "relief";
  aims.sync();
  aims.offer(shown === "relief" ? ["home", "front"] : ["home", "front", "top", "below"]);
  cutBox.hidden = shown === "relief";
  tools.options.hidden = shown !== "relief";
  placeLooks();
  stage.classList.toggle("flat", view.flat && shown === "relief");
}

// ---- What can be done ------------------------------------------------------------------

const depths = new WeakMap<Pixels, Promise<Grid>>();
function depthIs(picture: Pixels, found: Promise<Grid>): Promise<Grid> {
  depths.set(picture, found);
  found.catch(() => depths.delete(picture));
  return found;
}
/** Asks the AI for the depth of the picture, once for each. */
async function findDepth(): Promise<void> {
  const { picture, depth: before, design: s } = work();
  // What was opened counts more than a guess.
  if (before && s.given !== "no") return;
  const found = depths.get(picture) ?? depthIs(picture, estimateDepth(picture));
  const done = busy(t("The AI estimates the depth…"));
  try {
    const depth = await found;
    const now = work();
    // A depth map that was opened meanwhile stays; one that was there comes back with undo.
    if (now.picture !== picture || now.depth !== before || depth === before) return;
    if (before) change({ depth });
    else complete({ depth });
  } finally {
    done();
  }
}

/** What suited the last picture need not suit the next one, nor what a map begins with. */
const OF_PICTURE = [
  ...(["light", "contrast", "saturation", "invert", "lean", "squash", "detail"] as const),
  // A dedication is for one print, too; on the back of the next nobody would see it.
  ...(["smooth", "steps", "curve", "map", "houses", "given", "marks"] as const),
];
const ofPicture = Object.fromEntries(OF_PICTURE.map((key) => [key, DEFAULTS[key]])) as Pick<
  Design,
  (typeof OF_PICTURE)[number]
>;
/** Something to work on, with the settings that belong to the printer and the user kept. */
async function workOn(
  picture: Pixels,
  name: string,
  depth?: Grid,
  more: Partial<Design> = {},
): Promise<Work> {
  const n = picture.width * picture.height;
  const packed = await pack(picture);
  const now = isOpen() ? design() : usualDesign();
  if (depth) depths.set(picture, Promise.resolve(depth));
  const way = nextWay(now);
  const style = more.style ?? way.style;
  return {
    name,
    picture,
    packed,
    depth,
    labels: new Uint8Array(n),
    edit: new Float32Array(n),
    design: {
      ...now,
      layers: [plainLayer(t("Background"))],
      ...ofPicture,
      shape: now.shape === "subject" ? "rectangle" : now.shape,
      ...(now.map && {
        ...{ ball: false, width: DEFAULTS.width },
        ...{ source: DEFAULTS.source },
      }),
      ...way,
      // A map is as deep as its mountains are high, which is nothing for the next work.
      ...thicknessIn(
        style,
        now.map ? { ...now, ...thicknessIn("one", now), style: "one", depth: DEFAULTS.depth } : now,
      ),
      ...more,
    },
  };
}

/** The layers and settings that the open picture or map begins with. */
function atStart(): Pick<Work, "labels" | "design"> {
  const w = work();
  const { map, ball, houses, given } = w.design;
  if (given === "model" && w.depth) {
    return { labels: modelIn(w.depth), design: { ...usualDesign(), ...modelLook() } };
  }
  // A map begins with its layers and true to scale.
  const on = map && labelsOf(w.picture);
  const look = map && on && lookOf(map, on, ball);
  const { labels, layers } =
    map && on
      ? mapLayers(on, map.sunk)
      : { labels: new Uint8Array(w.labels.length), layers: [plainLayer(t("Background"))] };
  const steep = map &&
    look && { ...look, houses, depth: depthOfMap(map, look.width ?? MAP_WIDE, w.picture) };
  const design = { ...usualDesign(), ...steep, layers };
  return { labels, design: { ...design, marks: titleMarks(design, w.picture) } };
}
/** Opens what `make` gives, unless something else was asked for since. */
async function opens(make: () => Promise<Work>): Promise<boolean> {
  const own = ++asked;
  const w = await make();
  if (own !== asked) return false;
  await open(w);
  return true;
}
let asked = 0;

let begins: { of: unknown[]; design: Design } | undefined;
usualIs(() => {
  if (!isOpen()) return usualDesign();
  const { picture, design: s } = work();
  const of = [picture, s.map, s.ball, s.given, mine.several];
  if (!begins?.of.every((v, i) => v === of[i])) begins = { of, design: atStart().design };
  return begins.design;
});

/** Every setting as at the start: the picture or map stays, and so does what the menu holds. */
function resetAll(): boolean {
  const { design: now, labels: was, edit, picture } = work();
  const { printer, bedWidth, bedDepth, oneFilament } = now;
  const { labels, design: usual } = atStart();
  const next = { ...usual, printer, bedWidth, bedDepth, oneFilament };
  // A choice for the next picture is not seen here, so it alone is nothing to take back.
  const asUsual = same(next, { ...now, ...choiceOf(next) });
  // A depth map that was opened is a setting, too: without it the AI is asked again. Of a map the AI
  // knows nothing: where its own heights are gone, as after a reload, those that are there stay.
  const guessed = now.given === "file" && (!now.map || depths.has(picture)) && { depth: undefined };
  if (asUsual && edit.every((v) => v === 0) && labels.every((v, i) => v === was[i])) {
    chooseNext(choiceOf(next));
    return false;
  }
  chooseLayer(0);
  tools.select(undefined);
  change({ labels, edit: new Float32Array(edit.length), design: next, ...guessed });
  return true;
}

const MAP_WIDE = 180;
/** The width of a ball, in mm. */
const BALL_WIDE = 100;

/** What can be opened, for the button and for what is dropped or pasted. */
const files = openable(
  {
    design: { endings: [".sculptix"] },
    model: { endings: MODEL_ENDINGS },
    route: { endings: [".gpx", ".kml", ".kmz"] },
    picture: { endings: "pictures" },
  },
  new Error(
    "Only pictures, 3D models (STL, OBJ), routes (GPX, KML, KMZ) and designs can be opened here.",
  ),
);

async function openAny(file: File): Promise<void> {
  const kind = files.kindOf(file);
  const done = busy(t("Opening…"));
  try {
    if (kind === "design") {
      // What was chosen is in the work that is open, or comes with that of the last visit.
      await opened.ready;
      const bytes = new Uint8Array(await file.arrayBuffer());
      let lost: string[] = [];
      const is = await opens(async () => {
        const w = await unpackedWork(bytes, unpack, (names) => (lost = names));
        // What is opened is no choice of this user for what comes next.
        return { ...w, design: { ...w.design, ...choiceOf(design()) } };
      });
      if (is) tellLost(lost, t, toast);
      return;
    }
    if (kind === "route") {
      const route = await routeFrom(file);
      if (route) act(() => openMap(route));
      else toast(t("There is no route in this file."));
      return;
    }
    const name = calledBy(file) || t("Relief");
    if (kind === "model") {
      const model = readModel(file.name, new Uint8Array(await file.arrayBuffer()));
      done();
      const side = await askSide(model);
      if (side && (await opens(() => modelled(model, side, name)))) go("relief");
      return;
    }
    if (await opens(async () => workOn(await readPicture(file), name))) go("picture");
  } finally {
    done();
  }
}

/** A 3D model from one side: its depth is known, and its shadows are no detail. */
async function modelled(model: Triangles, side: Side, name: string): Promise<Work> {
  const { picture, depth, on } = seenFrom(model, side, USUAL_SIDE);
  return { ...(await workOn(picture, name, depth, modelLook())), labels: on };
}
/** Where the depth is known, nothing has to be evened out or added. */
const KNOWN = { source: "ai", lean: 0, squash: 0, detail: 0, smooth: 0 } as const;
const modelLook = (): Partial<Design> => ({
  ...{ ...KNOWN, given: "model", style: "one" },
  layers: [plainLayer(t("Background")), plainLayer(t("Model"))],
});

/** How a map begins; a ball is as wide as its equator is long. */
const lookOf = (map: MapOrigin, on: Uint8Array, ball: boolean): Partial<Design> => ({
  ...{ ...KNOWN, style: usualWay().style, map, ball },
  width: ball ? BALL_WIDE * Math.PI : MAP_WIDE,
  shape: on.includes(OUTSIDE) ? "subject" : "rectangle",
});
const depthOfMap = (m: MapOrigin, width: number, picture: Pixels): number =>
  Math.round(clamp((m.rise * width) / picture.width, ...LIMITS.depth) * 10) / 10;
/** What is written on a map as it begins: the facts of its route, if they were asked for. */
function titleMarks(s: Design, picture: Pixels): Mark[] {
  const about = s.map?.about;
  if (!about?.titled || s.ball) return [];
  const text = titleOf(about, language, units.get() === "in");
  return text ? [routeTitle(text, s, picture)] : [];
}
/** A layer for each kind of thing that is on a map. */
function mapLayers(on: Uint8Array, sunk: number): { labels: Uint8Array; layers: Layer[] } {
  const names = [
    t("Land"),
    t("Green"),
    t("Water"),
    t("Roads"),
    t("Buildings"),
    t("Ice"),
    t("Route"),
    t("Outside"),
  ];
  const used = names.flatMap((_, k) => (k !== OUTSIDE && (k === 0 || on.includes(k)) ? [k] : []));
  // The first layer is the background, which an outline leaves out.
  if (on.includes(OUTSIDE)) used.unshift(OUTSIDE);
  return {
    labels: on.map((k) => used.indexOf(k)),
    layers: used.map((k) => ({
      ...plainLayer(names[k]),
      lift: k === WATER ? -sunk : k === ROUTE ? 1.5 * sunk : 0,
    })),
  };
}

/** A piece of the map, true to scale. */
async function openMap(gpx?: Route): Promise<void> {
  const { map: before } = design();
  const chosen = await askMap(
    { mm: MAP_WIDE, across: BALL_WIDE },
    before ? { name: called(), map: before, ball: design().ball } : undefined,
    gpx,
  );
  if (!chosen) return;
  const { name, piece, ball, flat, about } = chosen;
  const { picture, times, houses } = piece;
  const map = { ...piece.map, about };
  const { labels, layers } = mapLayers(piece.labels, map.sunk);
  const from = step;
  const look = lookOf(map, piece.labels, ball);
  const wide = look.width ?? MAP_WIDE;
  if (!(await opens(() => workOn(picture, name, piece.depth, { ...look, houses, layers })))) return;
  const depth = depthOfMap(map, wide, picture);
  const made = { ...design(), depth };
  complete({ labels, design: { ...made, marks: titleMarks(made, picture) } });
  // In its colours it looks like the map that was chosen, unless somebody was quicker.
  if (step === from) go("colours");
  // Said at once: of two messages only the last would be seen.
  const says = [
    ...(flat ? [t("The roof shapes could not be loaded, so all roofs are flat.")] : []),
    // Nobody could feel a globe to scale.
    ...(!ball && Math.abs(times - 1) > 0.05
      ? [
          t(
            "The heights are {0} times what they would be to scale.",
            times.toFixed(times < 10 ? 1 : 0),
          ),
        ]
      : []),
  ];
  if (says.length > 0) toast(says.join(" "));
}

async function sample(): Promise<Work> {
  const done = busy(t("Opening…"));
  try {
    const { picture, depth } = await sure.ask({ do: "sample" });
    return await workOn(picture, t("Snail"), depth);
  } finally {
    done();
  }
}

/**
 * Crops, turns or mirrors the picture and everything that lies on it, as one step.
 * Says whether it was done.
 */
function rearrange(...all: Rearrange[]): Promise<boolean> {
  const { picture } = work();
  const framed = all.some((how) => how.do === "crop");
  const next = arranging.then(async () => {
    // A frame fits only the picture that it was drawn on.
    return (!framed || work().picture === picture) && (await rearrangeNow(all));
  });
  arranging = next.catch(() => false);
  return next;
}
/** One after the other, as each goes on with what the last one made. */
let arranging: Promise<boolean> = Promise.resolve(true);
const after = (w: Work, all: readonly Rearrange[]) =>
  all.reduce<Work | undefined>((next, how) => next && moved(next, how), w);

async function rearrangeNow(all: readonly Rearrange[]): Promise<boolean> {
  const w = work();
  let next = after(w, all);
  if (!next) {
    toast(t("That would leave too little of the picture."));
    return false;
  }
  const { picture } = next;
  const packed = await pack(picture);
  const now = work();
  // Something else was opened meanwhile.
  if (now.picture !== w.picture) return false;
  // What was set meanwhile stays.
  if (now !== w) next = after(now, all) ?? next;
  // The AI would see the cut picture otherwise: with less around it, it knows less.
  const asked = depths.get(w.picture);
  // One that was opened is not what the AI said, which a reset asks for.
  if (next.depth && next.design.given !== "file") depths.set(picture, Promise.resolve(next.depth));
  else if (asked)
    void depthIs(
      picture,
      asked.then((depth) => after({ ...w, depth }, all)?.depth ?? depth),
    );
  tools.select(undefined);
  change({ ...next, picture, packed });
  view.fitAll();
  const wide = next.design.width;
  const [least, most] = LIMITS.width;
  // Upright it would be wider or narrower than a print can be.
  if (wide !== now.design.width && (wide === least || wide === most)) {
    const limit = t(wide === most ? "At most {0}." : "At least {0}.", exactly(wide));
    toast(`${t("Width")}: ${limit}`);
  }
  return true;
}
function moved(w: Work, how: Rearrange): Work | undefined {
  const { width, height } = w.picture;
  const size = sizeAfter(width, height, how);
  if (size.width < LEAST || size.height < LEAST) return undefined;
  const picture: Pixels = { ...size, data: rearranged(w.picture.data, width, height, how, 4) };
  const depth = w.depth && {
    ...size,
    at: rearranged(resize(w.depth, width, height).at, width, height, how),
  };
  const s = {
    ...w.design,
    houses: movedHouses(w.design.houses, width, height, how),
    map: w.design.map && mapAfter(w.design.map, how, width, height),
  };
  return {
    ...w,
    picture,
    depth,
    labels: rearranged(w.labels, width, height, how),
    edit: rearranged(w.edit, width, height, how),
    design:
      how.do === "turn"
        ? { ...s, width: clamp((s.width * height) / width, ...LIMITS.width) }
        : how.do === "crop" && s.map
          ? { ...s, ...asSteep(s, size.width, width) }
          : s,
  };
}

/** The print of this work, also when it is no longer the one that is open. */
async function printFor(w: Work): Promise<Print> {
  try {
    await makePrint();
  } catch (e) {
    if (!(e instanceof Superseded)) throw e;
  }
  if (print && printed === w && !cardShown) return print;
  const done = busy(t("Building the parts…"));
  try {
    return await sure.ask({ do: "print", from: sourceOf(w), share: { nth: 0, of: 1 } });
  } finally {
    done();
  }
}

async function savePrint(format: Format): Promise<{ filaments: number }> {
  const w = work();
  const name = nameOfFile();
  const print = await printFor(w);
  const done = busy(t("Writing the file…"));
  try {
    saveFile(await sure.ask({ do: "save", format, name, print, design: named(w.design) }));
    return { filaments: filamentsOn(print.built, print.layout) };
  } finally {
    done();
  }
}

/** The preview of this work, also when the one that is shown is of another. */
async function previewFor(w: Work): Promise<Preview> {
  if (preview && previewed === w) return preview;
  const done = busy(t("Shaping…"));
  try {
    return await sure.ask({ do: "preview", from: sourceOf(w) });
  } finally {
    done();
  }
}

/** A small picture of how the print will look. */
function smallPicture(p: Pixels): string {
  const by = Math.min(1, 640 / Math.max(p.width, p.height));
  const to = h("canvas", { width: Math.round(p.width * by), height: Math.round(p.height * by) });
  to.getContext("2d")?.drawImage(canvasWith(p), 0, 0, to.width, to.height);
  return to.toDataURL("image/jpeg", 0.85);
}

const actions: Actions = {
  openMap: () => {
    act(() => openMap());
  },
  openPicture: () => {
    act(async () => {
      const file = await openFile(files.accept());
      if (file) await openAny(file);
    });
  },
  sample: () => {
    act(async () => {
      await opens(sample);
    });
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
    // A frame that is drawn meanwhile fits the picture only as it lies now.
    const drawn = crop.cuts ? [{ do: "crop", ...crop.result } as const] : [];
    if (crop.active) {
      crop.stop();
      tools.choose("move");
    }
    act(async () => {
      await rearrange(...drawn, ...ways[how]);
    });
  },
  crop: toCrop,
  say: toast,
  openDepth: () => {
    act(async () => {
      const file = await openFile(files.accept("picture"));
      if (!file) return;
      const { picture } = work();
      const depth = brightness(await readPicture(file));
      if (work().picture !== picture) return;
      const { width, height } = picture;
      change({
        depth: resize(depth, width, height),
        design: { ...design(), source: "ai", given: "file" },
      });
      if (Math.abs(depth.width / depth.height / (width / height) - 1) > 0.03)
        toast(t("The depth map has other proportions than the picture, so it was stretched."));
    });
  },
  askDepth: () => {
    act(findDepth);
  },
  splitByDepth: (count) => {
    act(async () => {
      const { picture } = work();
      const { shape } = await previewFor(work());
      if (work().picture !== picture) return;
      const labels = byDepth(shape, depthSteps(shape, count));
      const layers = Array.from({ length: count }, (_, i) =>
        plainLayer(i === 0 ? t("Background") : i === count - 1 ? t("Front") : t("Layer {0}", i)),
      );
      chooseLayer(count - 1);
      const had = design().layers.length > 1;
      change({ labels, design: { ...design(), layers } });
      if (had) toast(t("Undo brings your layers back."));
    });
  },
  selectLayer: (index) => {
    tools.flash(work().labels.map((l) => (l === index ? 1 : 0)));
    still(() => {
      rows.sync(settings);
    });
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
        const { picture } = work();
        // What was changed meanwhile takes another length.
        for (let w: Work | undefined; w !== work() && work().picture === picture;) {
          w = work();
          const cutOff = await sure.ask({ do: "cut", from: sourceOf(w), colour });
          if (work() !== w) continue;
          set({ cutOff });
          break;
        }
      } finally {
        done();
      }
    });
  },
  testCard: () => {
    act(async () => {
      const done = busy(t("Building the parts…"));
      try {
        const w = work();
        const card = await sure.ask({ do: "card", design: named(w.design) });
        // It is shown unless somebody goes on meanwhile.
        if (work() === w) {
          show("plates");
          stopPrint();
          cardShown = true;
          print = card;
          printed = w;
          showScene();
          still(showFacts);
        }
        saveFile(
          await sure.ask({
            do: "save",
            format: "3mf",
            name: t("Test card"),
            print: card,
            design: { ...w.design, style: "areas" },
          }),
        );
        const hints = card.built.notes.map(said);
        if (filamentsOn(card.built, card.layout) > 1)
          hints.push(
            t("Filaments missing in the slicer? Open the file with Import, not as a project."),
          );
        toast(hints.join(" "), "lasting");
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

async function exportAs(kind: Kind): Promise<{ filaments: number }> {
  if (kind === "depth") {
    const name = nameOfFile();
    const { heights } = await previewFor(work());
    saveFile(await sure.ask({ do: "depth", heights, name }));
    return { filaments: 0 };
  }
  if (kind !== "instructions") return savePrint(kind);
  const w = work();
  const [name, file] = [called(), nameOfFile()];
  const picture = smallPicture((await previewFor(w)).seen);
  const text = instructions(
    name,
    named(w.design),
    await printFor(w),
    picture,
    price.get(),
    mine.several,
  );
  saveFile({ name: `${file}.html`, bytes: new TextEncoder().encode(text) });
  return { filaments: 0 };
}

// ---- The settings ------------------------------------------------------------------------

const legend = h("div", { id: "legend" });
/** As many rows as the print will need, or everything below would jump when it is made. */
const roomForSlots = (slots: number): void => {
  grams.style.setProperty("--slots", String(slots));
};
function showLegend(): void {
  if (!preview) return;
  const s = design();
  const used = new Set<number | string>(preview.bands.map((b) => b.filament));
  if (preview.bands.length === 0 && preview.along.length === 0)
    preview.tones.forEach((tone, i) => {
      if (preview?.counts[i]) used.add(tone.shares?.join() ?? tone.filament);
    });
  if (s.style !== "bands") used.add(s.bodyFilament);
  const slots = s.style === "one" ? 1 : used.size;
  roomForSlots(slots);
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
          t("{0} from layer {1}", nameOf(s.filaments[b.filament], b.filament), b.from + 1),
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

/** What 1 kg of filament costs belongs to the user, not to a piece of work. */
const price = ownPrice("Sculptix.price", {
  before: undefined,
  changed: () => {
    showFacts();
  },
});

/** A note of the engine, with the names and lengths of the page in it. */
const said = ({ text, values }: Note): string =>
  t(
    text,
    ...values.map((v) =>
      typeof v === "string" ? pieceName(v) : typeof v === "number" ? v : exactly(v.mm),
    ),
  );

/** What it takes of each filament. */
const grams = h("table", { id: "grams" });
function sizeOf(built: Print["built"]): string {
  const { pieces, size } = built;
  const s = printed?.design ?? design();
  if (cardShown) return sizes(size);
  if (!s.ball) return sizes(outerSize(built, s));
  const all = Math.max(...pieces.filter(isHalf).map((p) => p.size[0]));
  return t("Ø {0}, with the relief {1}", length(s.width / Math.PI), length(all));
}
/** Whether the printer may have to change the filament, as far as the settings tell. */
const changesFilament = (s: Design): boolean =>
  s.style === "one" || s.style === "lithophane"
    ? s.frameFilament >= 0 ||
      (hasPockets(s) && s.layers.some((l, i) => isApart(l, i) && l.filament >= 0)) ||
      (s.stand && (s.ball || s.bend === 0) && s.standFilament >= 0) ||
      s.marks.some(
        (m) =>
          (m.side === "stand" ? standTakesMarks : takesMarks)(s) &&
          (m.filament >= 0 || (m.kind === "picture" && m.convert === "colours")),
      )
    : true;

/** Everything in one filament, as one step. */
function toOne(): void {
  const { style, autoBands, bands } = design();
  const byHand = style === "bands" && !autoBands && bands.length > 0;
  filamentsDo.toOne();
  toast(
    byHand
      ? t("Your own filament changes were replaced. Undo brings them back.")
      : t("Done. Undo brings your design back."),
  );
}
/** What is known by now; while a print is made anew, what was known of the last one stays. */
function showFacts(): void {
  if (!isOpen()) return;
  const { picture, design: s } = work();
  if (!print || !(cardShown || printed === work())) {
    if (print && shown !== "relief") return;
    const high = highOf(s, picture);
    area.facts([
      s.ball ? `Ø ${length(s.width / Math.PI)}` : sizes([s.width, high]),
      t("Weight and time: see “{0}”", t("Print")),
    ]);
    area.notes([]);
    return;
  }
  const { built, layout } = print;
  const pieces = built.pieces.reduce((n, p) => n + p.count, 0);
  const many = cardShown ? 1 : s.copies;
  const stops = changesOf(s, built, print.bands);
  const taken = takenBy(built, s, many, layout.plates, stops);
  area.facts([
    sizeText([sizeOf(built)], pieces * many, layout.plates, t),
    takenText(taken.all, price.get(), t),
    cardShown
      ? changesText(print.changes, mine.several, t)
      : changesFact(print.changes, { several: mine.several && !changedByHand(s), t, toOne }),
  ]);
  area.notes([
    ...(s.style === "lithophane" && !cardShown
      ? [{ text: t(...ledNote(materialOf(s.material))), wrong: false }]
      : []),
    ...(layout.tooLarge.length > 0 ? [tooLarge(t, head.toPrinter)] : []),
    ...built.notes.map((n) => ({
      text: said(n),
      wrong: false,
    })),
  ]);
  grams.replaceChildren(
    ...stops.slots.map((slot, i) =>
      h(
        "tr",
        {},
        h("td", {}, h("i", { class: "dot", style: `background:${slot.colour}` }), slot.name),
        h("td", {}, gramsSaid(taken.slots[i])),
      ),
    ),
  );
}

const stepButtons = STEPS.map(([value, name], i) => {
  const b = button(
    h("b", {}, String(i + 1)),
    () => {
      // Who asks for a step wants its settings.
      folding.open();
      go(value);
    },
    { "data-step": value },
  );
  b.append(h("span", {}, name));
  b.title = `${name} (${i + 1})`;
  return b;
});

const STEP = "Sculptix.step";
function go(to: Step): void {
  for (const b of stepButtons) {
    if (b.dataset.step === to) b.setAttribute("aria-current", "step");
    else b.removeAttribute("aria-current");
  }
  step = to;
  keep(STEP, to);
  still(() => {
    for (const [name, panel] of Object.entries(panels)) panel.hidden = name !== to;
    folding.at(to);
  });
  tools.offer(to === "object" || to === "print" ? "none" : to);
  look = to === "picture" ? "picture" : to === "colours" ? "print" : "clay";
  showPaint();
  show(to === "object" ? "object" : to === "print" ? "plates" : "relief");
  tools.showHint();
}

// ---- The head ------------------------------------------------------------------------------

const about = find<HTMLDialogElement>("about");
aboutBox(about, {
  t,
  name: PROGRAM,
  version: VERSION,
  picture: {
    src: aboutPicture,
    alt: t("The snail as a coloured relief in a round frame, made with this program"),
  },
  what: t(
    "Turns pictures into reliefs to print. Everything is computed on this device; your pictures are never sent anywhere.",
  ),
  source: SOURCE,
  more: [[t("Map"), ": ", credits()]],
  licence: ownLicence,
  kernel: apache,
  fonts: FONT_LICENSES,
  others: [
    { name: "ONNX Runtime (MIT)", text: ortLicence },
    { name: "Depth Anything V2 Small (Apache 2.0)", text: apache },
    { name: "Segment Anything, SlimSAM (Apache 2.0)", text: apache },
  ],
});
const printing = printerRows({
  ...{ t, unit: units, bed: mine, ofDesign: design },
  price,
});
onUnit(() => {
  showFacts();
  showCut();
  scale.sync();
  still(() => {
    rows.sync(settings);
  });
  inset.show();
  view.draw();
});
const more = h("div", { class: "tools", id: "more" });
const title = h("h1", {}, PROGRAM);
const nameTab = brand(title, appIcon);
find("head").append(
  title,
  h("nav", { id: "steps", "aria-label": t("Steps") }, ...stepButtons),
  more,
);
const opened = start({
  first: sample,
  decode: unpack,
  lost: () => {
    toast(t("The browser cannot keep your work for the next visit. Use “Save”."), "lasting");
  },
});
const head = headTools(
  more,
  { icons: { icon, does }, t },
  {
    work: opened,
    reset: {
      run: () => {
        const done = isOpen() && resetAll();
        // What was typed and not understood goes all the same.
        if (!done)
          still(() => {
            rows.sync(settings);
          });
        return done;
      },
    },
    open: {
      tip: t("Open a picture, a 3D model, a route or a design"),
      run: () => {
        if (isOpen()) actions.openPicture();
      },
    },
    save: {
      tip: t("Keep the design as a file to open again"),
      run: () => {
        if (!isOpen()) return;
        act(async () => {
          saveFile({ name: `${nameOfFile()}.sculptix`, bytes: await packedWork() });
        });
      },
    },
    language: {
      now: language,
      change: changeLanguage,
    },
    theme: { storedAs: "Sculptix.theme", shown: () => undefined },
    welcome: { storedAs: "Sculptix.welcome", needed: !mine.answered },
    settings: [printing.element],
    more: [],
    keys: [
      tools.infos.map((i) => [shownKey(i.key), i.name] as const),
      [
        ["1 – 5", t("Steps")],
        ["Ctrl+A", t("Select everything")],
        ["Ctrl+D", t("Select nothing")],
        ["I", t("Invert")],
        ["Ctrl+J", t("New layer")],
        ["[  ]", t("Size of the brush")],
        ["{  }", t("Selection smaller, larger")],
        ["0", t("Show all")],
        ["\\", t("Hold to see the picture")],
      ],
    ],
    about,
    say: toast,
  },
);
const panels: Record<Step, HTMLElement> = {
  picture: picturePanel(actions),
  relief: reliefPanel(actions),
  colours: coloursPanel(actions, legend),
  object: objectPanel({
    look: (side) => {
      if (shown !== "object") show("object");
      view.aim(side === "back" ? "below" : side === "stand" ? "top" : "home");
    },
    act,
  }),
  print: printPanel(grams, head.printerButton),
};
settings.setAttribute("aria-label", t("Settings"));
settings.append(...Object.values(panels));
const steady = page.steady(settings);
/**
 * Everything that shows the settings anew goes through this: the control in use stays put,
 * and each step comes back scrolled as it was left.
 */
const still = (made: () => void): void => {
  steady(made, step);
};

document.addEventListener("keydown", (e) => {
  // The view has used it already.
  if (e.defaultPrevented || page.covered() || !isOpen()) return;
  if (e.altKey || isWriting(e.target)) return;
  if (!(e.ctrlKey || e.metaKey)) {
    plainKey(e);
    return;
  }
  const painting = shown === "relief" && step !== "object" && step !== "print";
  const key = e.key.toLowerCase();
  if (key === "a") {
    if (painting) tools.all();
  } else if (key === "d") tools.none();
  else if (key === "j") {
    if (painting) toLayer("new");
  } else return;
  e.preventDefault();
});

/** What the look was before the picture itself was shown, while the key is held. */
let before: Look | undefined;
function plainKey(e: KeyboardEvent): void {
  // With Shift they say where to look from, whatever sign that gives on this keyboard.
  const nth = e.shiftKey ? -1 : Number(/^(?:Digit|Numpad)([1-5])$/.exec(e.code)?.[1] ?? 0) - 1;
  if (nth >= 0) go(STEPS[nth][0]);
  else if (e.key === "+" || e.key === "=") nearer();
  else if (e.key === "-") farther();
  else if (e.key === "0") view.fit();
  else if (e.key === "Home") view.aim(shown === "relief" ? "front" : "home");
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

document.body.dataset.drop = t("Drop a picture, a 3D model, a route or a design");
page.acceptFiles((file) => {
  act(() => openAny(file));
});

// ---- After every change -----------------------------------------------------------------------

let lastPicture: Pixels | undefined;
let buildTimer: ReturnType<typeof setTimeout> | undefined;
onChange((another, amended) => {
  if (!amended) toast.clear();
  if (cardShown) {
    cardShown = false;
    print = printed = undefined;
  }
  const w = work();
  tools.follow();
  // Its frame was drawn on the picture before.
  if (!another && crop.active && w.picture !== lastPicture) crop.start(undefined);
  if (another) {
    crop.stop();
    if (tools.tool === "crop") tools.choose("move");
    // Undo leaves the selection as long as it fits.
    if (w.picture !== lastPicture) {
      tools.select(undefined);
      view.fitAll();
    }
  }
  if (w.picture !== lastPicture) rememberBands([]);
  lastPicture = w.picture;
  tools.showHint();
  // Until the preview says it exactly.
  if (previewed?.picture !== w.picture)
    roomForSlots(w.design.style === "one" ? 1 : w.design.filaments.length);
  // The view keeps its size when it is known how often the filament changes.
  find("status").style.setProperty("--lines", String(changesFilament(w.design) ? 3 : 2));
  showFacts();
  still(() => {
    rows.sync(settings);
  });
  printing.sync();
  area.sync();
  nameTab(w.name);
  head.sync();
  act(showPreview);
  if (w.design.source === "ai" && !w.depth) act(findDepth);
  clearTimeout(buildTimer);
  if (shown !== "relief")
    buildTimer = setTimeout(() => {
      act(makePrint);
    }, 450);
});
rows.sync(settings);
// Also after another language was chosen, which loads the page anew.
go(STEPS.find(([name]) => name === kept(STEP))?.[0] ?? "picture");

act(begun);

page.keepOffline();

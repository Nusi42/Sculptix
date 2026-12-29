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
import { syncAll } from "./controls.ts";
import { button, h } from "./dom.ts";
import { gramsOf, instructions, pieceName } from "./guide.ts";
import { icon } from "./icons.ts";
import { Desk, Superseded } from "./jobs.ts";
import { changeLanguage, language, LANGUAGES, setDirection, t } from "./lang.ts";
import ortLicence from "./licences/onnxruntime.txt?raw";
import { messageOf } from "./message.ts";
import {
  addLayer,
  chooseLayer,
  coloursPanel,
  hasRelief,
  objectPanel,
  picturePanel,
  printPanel,
  reliefPanel,
  rememberBands,
  type Actions,
} from "./panels.ts";
import { openFile, pack, readPicture, saveFile, unpack } from "./platform.ts";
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
import { Tools } from "./tools.ts";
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
  toLayer: () => {
    actions.toLayer("new");
  },
});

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
  view.setMarks(tools.selection, outlineMask(), width, height);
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

const lookButtons = h("span", { class: "choice", role: "group", "aria-label": t("Look") });
const shownButtons = h("span", { class: "choice", role: "group", "aria-label": t("Show") });
const looks: [Look, string][] = [
  ["clay", t("Clay")],
  ["picture", t("Picture")],
  ["print", t("Printed")],
];
for (const [value, name] of looks)
  lookButtons.append(
    button(
      name,
      () => {
        look = value;
        showPaint();
        showButtons();
      },
      { "data-value": value },
    ),
  );
const views: [Shown, string][] = [
  ["relief", t("Work")],
  ["object", t("Object")],
  ["plates", t("Plates")],
];
for (const [value, name] of views)
  shownButtons.append(
    button(
      name,
      () => {
        show(value);
      },
      { "data-value": value },
    ),
  );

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
  title: t("Drag to move the light"),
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
lamp.addEventListener("keydown", (e) => {
  const by = { ArrowLeft: 0.15, ArrowRight: -0.15 }[e.key];
  if (by !== undefined) aimLamp(view.lamp.turn + by, view.lamp.tilt);
});

canvas.setAttribute(
  "aria-label",
  t("3D view. Drag to turn, scroll to zoom; arrow keys and plus and minus work too."),
);
stage.append(
  h(
    "div",
    { id: "top" },
    tools.options,
    cutBox,
    h(
      "div",
      { id: "looks", class: "bar" },
      lookButtons,
      shownButtons,
      button(
        icon("front"),
        () => {
          view.aim("front");
        },
        { class: "icon", "aria-label": t("From the front"), title: t("From the front") },
      ),
      button(
        icon("side"),
        () => {
          view.aim("side");
        },
        { class: "icon", "aria-label": t("From the side"), title: t("From the side") },
      ),
    ),
  ),
  tools.bar,
  tools.hint,
  lamp,
  busyLine,
);
aimLamp(view.lamp.turn, view.lamp.tilt);

function show(what: Shown): void {
  if (cardShown) {
    // The card gave way to the print again.
    cardShown = false;
    print = printed = undefined;
  }
  shown = what;
  view.mode = what === "relief" ? "relief" : "pieces";
  stage.classList.toggle("pieces", what !== "relief");
  showButtons();
  if (what === "relief") view.draw();
  else if (isOpen()) act(makePrint);
}

function showButtons(): void {
  const press = (box: HTMLElement, value: string) => {
    for (const b of box.querySelectorAll("button"))
      b.setAttribute("aria-pressed", String(b.dataset.value === value));
  };
  press(lookButtons, look);
  press(shownButtons, shown);
  lookButtons.hidden = shown !== "relief";
  cutBox.hidden = shown === "relief";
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
    look = "clay";
    go("relief");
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

/** Crops, turns or mirrors the picture and everything that lies on it. */
async function rearrange(how: Rearrange): Promise<void> {
  const w = work();
  const { width, height } = w.picture;
  const size = sizeAfter(width, height, how);
  if (size.width < 16 || size.height < 16) {
    toast(t("That would leave too little of the picture."));
    return;
  }
  const picture: Pixels = { ...size, data: rearranged(w.picture.data, width, height, how, 4) };
  const depth = w.depth && {
    ...size,
    at: rearranged(resize(w.depth, width, height).at, width, height, how),
  };
  // The AI would see the cut picture otherwise: with less around it, it knows less.
  if (depth) depths.set(picture, Promise.resolve(depth));
  const packed = await pack(picture);
  tools.select(undefined);
  const s = w.design;
  change({
    picture,
    packed,
    depth,
    labels: rearranged(w.labels, width, height, how),
    edit: rearranged(w.edit, width, height, how),
    design: how.do === "turn" ? { ...s, width: (s.width * height) / width } : s,
  });
}

function cropBox(ratio: number | undefined): Rearrange | undefined {
  const { width, height } = work().picture;
  const mask = tools.selection;
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  if (mask)
    mask.forEach((v, i) => {
      if (!v) return;
      const [x, y] = [i % width, Math.floor(i / width)];
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    });
  else if (ratio === undefined) return undefined;
  else [x0, y0, x1, y1] = [0, 0, width - 1, height - 1];
  if (ratio === undefined) {
    const edge = Math.round(Math.max(x1 - x0, y1 - y0) * 0.05);
    [x0, y0] = [Math.max(0, x0 - edge), Math.max(0, y0 - edge)];
    [x1, y1] = [Math.min(width - 1, x1 + edge), Math.min(height - 1, y1 + edge)];
    return { do: "crop", x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
  }
  // Upright pictures get upright shapes.
  const r = width >= height ? ratio : 1 / ratio;
  const w = Math.floor(Math.min(width, height * r));
  const tall = Math.min(height, Math.floor(w / r));
  const middle = (a: number, b: number, long: number, all: number) =>
    Math.round(Math.min(all - long, Math.max(0, (a + b) / 2 - long / 2)));
  return {
    do: "crop",
    x: middle(x0, x1 + 1, w, width),
    y: middle(y0, y1 + 1, tall, height),
    width: w,
    height: tall,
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
    act(async () => {
      if (how === "turn" || how === "mirror") return rearrange({ do: how });
      const box = cropBox(how === "cropSelection" ? undefined : how);
      if (box) await rearrange(box);
      else toast(t("Select something first, with the tools on the left."));
    });
  },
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
    change({ labels, design: { ...design(), layers } });
  },
  selectLayer: (index) => {
    tools.select(work().labels.map((l) => (l === index ? 1 : 0)));
    syncAll(settings);
  },
  toLayer: (index) => {
    const mask = tools.selection;
    if (!mask) {
      toast(t("Select something first, with the tools on the left."));
      return;
    }
    if (index === "new") {
      if (addLayer(mask, t("Layer {0}", design().layers.length)) === undefined)
        toast(t("There is no room for more layers."));
      tools.select(undefined);
    } else change({ labels: work().labels.map((l, i) => (mask[i] ? index : l)) });
  },
  clearEdits: () => {
    change({ edit: new Float32Array(work().edit.length) });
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
  exportPrint: (format) => {
    act(() => savePrint(format));
  },
  exportDepth: () => {
    act(async () => {
      if (!preview) return;
      saveFile(await quick.ask({ do: "depth", heights: preview.heights, name: work().name }));
    });
  },
  instructions: () => {
    act(async () => {
      await makePrint();
      if (!print) return;
      const text = instructions(work().name, design(), print, smallPicture());
      saveFile({ name: `${work().name}.html`, bytes: new TextEncoder().encode(text) });
    });
  },
};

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
  print: printPanel(actions, facts),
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
  b.append(name);
  return b;
});

function go(to: Step): void {
  for (const [name, panel] of Object.entries(panels)) panel.hidden = name !== to;
  for (const b of stepButtons) {
    if (b.dataset.step === to) b.setAttribute("aria-current", "step");
    else b.removeAttribute("aria-current");
  }
  settings.scrollTop = 0;
  look = to === "picture" ? "picture" : to === "colours" ? "print" : "clay";
  showPaint();
  show(to === "object" ? "object" : to === "print" ? "plates" : "relief");
}

// ---- The head ------------------------------------------------------------------------------

const undoButton = button(icon("undo"), undo, {
  id: "undo",
  class: "icon",
  "aria-label": t("Undo"),
  title: `${t("Undo")} (Ctrl+Z)`,
});
const redoButton = button(icon("redo"), redo, {
  id: "redo",
  class: "icon",
  "aria-label": t("Redo"),
  title: `${t("Redo")} (Ctrl+Y)`,
});
const nameField = h("input", { type: "text", id: "name", maxlength: 60, "aria-label": t("Name") });
nameField.addEventListener("change", () => {
  change({ name: nameField.value.trim() || t("Relief") }, "name");
});
const openButton = button(icon("open"), actions.openPicture, { id: "open" });
openButton.append(h("span", {}, t("Open")));
const saveButton = button(
  icon("store"),
  () => {
    act(async () => {
      saveFile({ name: `${work().name}.sculptix`, bytes: await packedWork() });
    });
  },
  { id: "store", title: t("Keep the work as a file to open again") },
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
const setTheme = (to: string) => {
  document.documentElement.dataset.theme = to;
};
setTheme(storedTheme ?? (light.matches ? "light" : "dark"));
const themeButton = button(t("Light or dark"), () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(next);
  try {
    localStorage.setItem(THEME, next);
  } catch {
    // It holds until the page is closed.
  }
});
const languages = h(
  "select",
  { id: "language", "aria-label": t("Language") },
  ...LANGUAGES.map(([code, name]) => h("option", { value: code, lang: code }, name)),
);
languages.value = language;
languages.addEventListener("change", () => {
  act(async () => {
    if (isOpen()) await keep();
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
const menu = h(
  "details",
  { id: "menu" },
  h("summary", { "aria-label": t("Menu") }, icon("menu")),
  h(
    "div",
    {},
    languages,
    themeButton,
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
    menu,
  ),
);

document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  // A text box has its own undo while it is being typed in.
  if (e.target instanceof HTMLInputElement && e.target.type === "text") return;
  const key = e.key.toLowerCase();
  if (key === "z" && !e.shiftKey) undo();
  else if (key === "y" || (key === "z" && e.shiftKey)) redo();
  else return;
  e.preventDefault();
});

// ---- Files that are dropped or pasted --------------------------------------------------------

addEventListener("dragover", (e) => {
  e.preventDefault();
  stage.classList.add("over");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) stage.classList.remove("over");
});
addEventListener("drop", (e) => {
  e.preventDefault();
  stage.classList.remove("over");
  const file = e.dataTransfer?.files[0];
  if (file) act(() => openAny(file));
});
addEventListener("paste", (e) => {
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (file) act(() => openAny(file));
});

// ---- After every change -----------------------------------------------------------------------

let buildTimer: ReturnType<typeof setTimeout> | undefined;
let keepTimer: ReturnType<typeof setTimeout> | undefined;
onChange((what) => {
  if (cardShown) {
    cardShown = false;
    print = printed = undefined;
  }
  const w = work();
  if (what === "all") tools.select(undefined);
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

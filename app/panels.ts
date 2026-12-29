// The settings, in the order the work goes: picture, relief, colours, object, print.
import {
  LIMITS,
  DEFAULTS,
  MOST_FILAMENTS,
  MOST_LAYERS,
  type Design,
  type Layer,
} from "../engine/design.ts";
import { guessedDistance, isChanging, plain, SETS, type Filament } from "../engine/filaments.ts";
import { plainLayer } from "../engine/relief.ts";
import { button, h } from "./dom.ts";
import {
  choiceRow,
  colourField,
  follows,
  forget,
  group,
  numberRow,
  row,
  selectRow,
  setting,
  shownWhen,
  switchRow,
  syncAll,
} from "./controls.ts";
import { icon } from "./icons.ts";
import { t } from "./lang.ts";
import { bedOf, printerOf, PRINTERS } from "./printers.ts";
import { change, design, isOpen, set, setLayer, work } from "./state.ts";

export interface Actions {
  openPicture: () => void;
  sample: () => void;
  rearrange: (how: "turn" | "mirror" | "cropSelection" | number) => void;
  openDepth: () => void;
  askDepth: () => void;
  splitByDepth: (count: number) => void;
  selectLayer: (index: number) => void;
  /** Turns the selection into a new layer, or puts it to one there is. */
  toLayer: (index: number | "new") => void;
  clearEdits: () => void;
  cutFor: (colour: string) => void;
  testCard: () => void;
  exportPrint: (format: "3mf" | "stl" | "obj") => void;
  exportDepth: () => void;
  instructions: () => void;
}

/** The layer whose settings are open. */
let current = 0;
export const currentLayer = (): number => Math.min(current, design().layers.length - 1);
export const chooseLayer = (index: number): void => {
  current = index;
};

const PER_CENT = { times: 100, step: 1, unit: "%" };
const d = design;

export function picturePanel(a: Actions): HTMLElement {
  const ratios: [string, number][] = [
    ["1 : 1", 1],
    ["5 : 4", 5 / 4],
    ["4 : 3", 4 / 3],
    ["3 : 2", 3 / 2],
    ["16 : 9", 16 / 9],
    ["A4", Math.SQRT2],
  ];
  return h(
    "div",
    {},
    h(
      "div",
      { class: "buttons" },
      button(t("Open a picture…"), a.openPicture, { class: "main" }),
      button(t("Try the snail"), a.sample),
    ),
    h(
      "p",
      { class: "help" },
      t("Or drop a picture here, or paste one. It stays on your computer."),
    ),
    group(
      t("Adjust"),
      true,
      setting("light", t("Brightness"), 1, PER_CENT),
      setting("contrast", t("Contrast"), 1, PER_CENT),
      setting("saturation", t("Colour strength"), 1, PER_CENT),
    ),
    group(
      t("Turn and crop"),
      true,
      h(
        "div",
        { class: "buttons" },
        button(t("Turn"), () => {
          a.rearrange("turn");
        }),
        button(t("Mirror"), () => {
          a.rearrange("mirror");
        }),
        button(t("Crop to the selection"), () => {
          a.rearrange("cropSelection");
        }),
      ),
      h(
        "div",
        { class: "buttons", role: "group", "aria-label": t("Crop to a shape") },
        ...ratios.map(([label, ratio]) =>
          button(label, () => {
            a.rearrange(ratio);
          }),
        ),
      ),
    ),
  );
}

/** Whether the heights come from the relief, so that sculpting changes something. */
export const hasRelief = (s: Design = d()): boolean =>
  s.style !== "lithophane" && !(s.style === "bands" && s.follow === "picture");

export function reliefPanel(a: Actions): HTMLElement {
  const list = h("div", { class: "layers" });
  let made = "";
  follows(list, () => {
    const { layers } = d();
    const key = JSON.stringify([layers.map((l) => [l.name, l.shown, l.piece]), currentLayer()]);
    if (key === made) return;
    made = key;
    list.replaceChildren(
      ...layers.map((l, i) => {
        const eye = button(
          icon(l.shown ? "eye" : "closed"),
          () => {
            setLayer(i, { shown: !l.shown });
          },
          { class: "icon", "aria-label": l.shown ? t("Hide {0}", l.name) : t("Show {0}", l.name) },
        );
        const name = button(
          l.name,
          () => {
            current = i;
            a.selectLayer(i);
          },
          { class: "name", "aria-pressed": String(i === currentLayer()) },
        );
        const line = h("div", { class: "layer" }, eye, name);
        if (l.piece) line.append(h("span", { class: "tag" }, t("own piece")));
        if (i > 0)
          line.append(
            button(
              icon("bin"),
              () => {
                removeLayer(i);
              },
              { class: "icon", "aria-label": t("Delete {0}", l.name) },
            ),
          );
        return line;
      }),
    );
  });
  const own = <K extends keyof Layer>(key: K) => d().layers[currentLayer()][key];
  const put = (part: Partial<Layer>) => {
    setLayer(currentLayer(), part);
  };
  const name = h("input", { type: "text", maxlength: 60 });
  name.addEventListener("change", () => {
    if (name.value.trim()) put({ name: name.value.trim() });
  });
  const share = (
    label: string,
    key: "lift" | "strength" | "detail" | "round",
    min: number,
    max: number,
    far: number,
    help?: string,
  ) =>
    numberRow(
      label,
      () => own(key),
      (v) => {
        put({ [key]: v });
      },
      { min, max, far, ...PER_CENT, ...(help !== undefined && { help }) },
    );
  const ai = () => d().source === "ai";
  return h(
    "div",
    {},
    shownWhen(
      h(
        "p",
        { class: "note" },
        t(
          "In this way of printing the heights come from the picture's colours, not from the relief.",
        ),
      ),
      () => !hasRelief(),
    ),
    group(
      t("Shape"),
      true,
      choiceRow(
        t("Depth from"),
        [
          ["ai", t("AI")],
          ["brightness", t("Brightness")],
          ["flat", t("Nothing")],
        ],
        () => d().source,
        (source) => {
          set({ source });
          if (source === "ai") a.askDepth();
        },
        {
          help: t(
            "The AI guesses how near everything is. Brightness makes light places high. With nothing you start from a flat plate.",
          ),
        },
      ),
      setting("depth", t("Depth of the relief"), 0.1, { far: 20, unit: "mm" }),
      setting("lean", t("Lean back"), 1, {
        ...PER_CENT,
        when: ai,
        help: t("Takes height from the ground in front, so that what stands on it gets more."),
      }),
      setting("squash", t("Even out"), 1, {
        ...PER_CENT,
        when: ai,
        help: t("Takes height from the gaps between things and gives it to the things."),
      }),
      setting("detail", t("Fine detail"), 1, {
        ...PER_CENT,
        far: 1,
        when: () => d().source !== "brightness",
        help: t("Hair, fur, bark and wrinkles, taken from the picture."),
      }),
      setting("smooth", t("Smooth"), 1, PER_CENT),
      setting("curve", t("Middle heights"), 1, { ...PER_CENT, min: -1, max: 1 }),
      switchRow(
        t("Turn inside out"),
        () => d().invert,
        (invert) => {
          set({ invert });
        },
      ),
      h(
        "div",
        { class: "buttons" },
        button(t("Use a depth map…"), a.openDepth),
        button(t("Undo all sculpting"), a.clearEdits),
      ),
    ),
    group(
      t("Layers"),
      true,
      h(
        "p",
        { class: "help" },
        t(
          "Click a thing with “Pick a thing” in the bar on the left, then make it a layer. Each layer gets a height, strength and roundness of its own.",
        ),
      ),
      h(
        "div",
        { class: "buttons" },
        button(
          t("Selection to a new layer"),
          () => {
            a.toLayer("new");
          },
          { class: "main", id: "to-layer" },
        ),
        button(t("Add it to this layer"), () => {
          a.toLayer(currentLayer());
        }),
      ),
      list,
      row(
        t("Name"),
        follows(name, () => {
          if (document.activeElement !== name) name.value = own("name");
        }),
      ),
      share(t("Raise"), "lift", -1, 1.5, 1),
      share(t("Strength"), "strength", 0, 3, 2),
      share(t("Fine detail"), "detail", 0, 3, 2),
      share(
        t("Roundness"),
        "round",
        0,
        1.5,
        1,
        t("Lets it bulge like a cushion: good for drawings and logos."),
      ),
      switchRow(
        t("Print as a piece of its own"),
        () => own("piece"),
        (piece) => {
          put({ piece });
        },
        {
          when: () => currentLayer() > 0,
          help: t(
            "It is printed separately, in another colour if you like, and sits in a pocket. That gives two colours without a printer that changes them.",
          ),
        },
      ),
      selectRow(
        t("Filament"),
        () => [
          ["-1", t("as the picture says")],
          ...d().filaments.map((f, i) => [String(i), f.name] as const),
        ],
        () => String(own("filament")),
        (v) => {
          put({ filament: Number(v) });
        },
      ),
      h(
        "div",
        { class: "buttons", role: "group", "aria-label": t("Split by depth") },
        h("span", {}, t("Split by depth")),
        ...[2, 3, 4].map((n) =>
          button(String(n), () => {
            a.splitByDepth(n);
          }),
        ),
      ),
    ),
  );
}

function removeLayer(index: number): void {
  const w = work();
  const labels = w.labels.map((l) => (l === index ? 0 : l > index ? l - 1 : l));
  current = 0;
  change({
    labels,
    design: { ...w.design, layers: w.design.layers.filter((_, i) => i !== index) },
  });
}

export function addLayer(mask: Uint8Array, name: string): number | undefined {
  const w = work();
  if (w.design.layers.length >= MOST_LAYERS) return undefined;
  const index = w.design.layers.length;
  const labels = w.labels.map((l, i) => (mask[i] ? index : l));
  // Before the change, which brings the settings up to date.
  current = index;
  change({
    labels,
    design: { ...w.design, layers: [...w.design.layers, plainLayer(name)] },
  });
  return index;
}

const setFilament = (i: number, part: Partial<Filament>) => {
  set(
    { filaments: d().filaments.map((f, k) => (k === i ? { ...f, ...part } : f)) },
    `filament ${i}`,
  );
};

function filamentEditor(f: Filament, i: number): HTMLElement {
  const name = h("input", { type: "text", value: f.name, maxlength: 60, "aria-label": t("Name") });
  name.addEventListener("change", () => {
    setFilament(i, { name: name.value.trim() || t("Filament") });
  });
  const cycle = f.cycle.length > 0 ? f.cycle : [f.colour];
  const colours = isChanging(f)
    ? h(
        "div",
        { class: "cycle" },
        ...cycle.map((c, k) =>
          h(
            "span",
            { class: "step" },
            colourField(t("Colour {0} of {1}", k + 1, f.name), c, (v) => {
              const next = cycle.map((o, n) => (n === k ? v : o));
              setFilament(i, { cycle: next, colour: next[0] });
            }),
            button(
              icon("bin"),
              () => {
                const next = cycle.filter((_, n) => n !== k);
                setFilament(i, { cycle: next.length > 1 ? next : [], colour: next[0] });
              },
              { class: "icon", "aria-label": t("Take this colour out") },
            ),
          ),
        ),
      )
    : colourField(f.name, f.colour, (colour) => {
        setFilament(i, { colour, distance: guessedDistance(colour) });
      });
  const box = h(
    "div",
    { class: "filament" },
    h(
      "div",
      { class: "head" },
      name,
      button(
        icon("bin"),
        () => {
          removeFilament(i);
        },
        {
          class: "icon",
          "aria-label": t("Delete {0}", f.name),
          disabled: d().filaments.length < 2,
        },
      ),
    ),
    colours,
    numberRow(
      t("Hides below"),
      () => d().filaments[i]?.distance ?? 1,
      (distance) => {
        setFilament(i, { distance });
      },
      { min: 0.1, max: 30, far: 10, step: 0.1, unit: "mm" },
    ),
  );
  if (isChanging(f))
    box.append(
      numberRow(
        t("Length of a colour"),
        () => d().filaments[i]?.metres ?? 1,
        (metres) => {
          setFilament(i, { metres });
        },
        { min: 0.05, max: 200, far: 20, step: 0.05, unit: "m" },
      ),
    );
  box.append(
    h(
      "div",
      { class: "buttons" },
      button(isChanging(f) ? t("Add a colour") : t("It changes its colour…"), () => {
        setFilament(i, { cycle: [...cycle, isChanging(f) ? "#ffffff" : "#1f7fd1"].slice(0, 12) });
      }),
    ),
  );
  return box;
}

function removeFilament(i: number): void {
  const s = d();
  const moved = (n: number) => (n === i ? -1 : n > i ? n - 1 : n);
  set({
    filaments: s.filaments.filter((_, k) => k !== i),
    bodyFilament: Math.max(0, moved(s.bodyFilament)),
    frameFilament: moved(s.frameFilament),
    layers: s.layers.map((l) => ({ ...l, filament: moved(l.filament) })),
    bands: s.bands
      .filter((b) => b.filament !== i)
      .map((b) => ({ ...b, filament: moved(b.filament) })),
  });
}

export function coloursPanel(a: Actions, legend: HTMLElement): HTMLElement {
  const filaments = h("div", { class: "filaments" });
  let made = "";
  follows(filaments, () => {
    const all = d().filaments;
    // The sliders follow by themselves; only what changes the form makes it anew.
    const key = JSON.stringify(all.map((f) => [f.name, f.colour, f.cycle]));
    if (key === made) return;
    made = key;
    forget(filaments);
    filaments.replaceChildren(...all.map(filamentEditor));
    syncAll(filaments);
  });
  const names = () => d().filaments.map((f, i) => [String(i), f.name] as const);
  const is = (...styles: Design["style"][]) => styles.includes(d().style);
  const changing = () => {
    const f = d().filaments[d().bodyFilament];
    return is("one") && isChanging(f);
  };
  const wish = h("div", { class: "buttons" });
  follows(wish, () => {
    wish.hidden = !changing();
    if (wish.hidden) return;
    const { cycle } = d().filaments[d().bodyFilament];
    wish.replaceChildren(
      h("span", {}, t("Colour of the upper half")),
      ...cycle.map((c, i) =>
        button(
          "",
          () => {
            a.cutFor(c);
          },
          { class: "swatch", style: `background:${c}`, "aria-label": t("Colour {0}", i + 1) },
        ),
      ),
    );
  });
  const styles: [Design["style"], string, string][] = [
    [
      "one",
      t("One filament"),
      t("The relief lives from light and shadow. Works on every printer."),
    ],
    [
      "areas",
      t("Coloured areas"),
      t(
        "Every part of the picture in the filament that comes closest. For printers that change filaments by themselves.",
      ),
    ],
    [
      "bands",
      t("Filament painting"),
      t(
        "Thin filament layers on each other let the lower ones shine through. The filament changes only at a few heights, so you can do it by hand.",
      ),
    ],
    [
      "layers",
      t("Mixed colours"),
      t(
        "A few thin layers of different filaments at every place make many more colours than you have spools. For printers that change filaments by themselves.",
      ),
    ],
    [
      "nozzle",
      t("Mixing nozzle"),
      t(
        "For printers that melt several filaments into one: every mixture becomes a tool of its own.",
      ),
    ],
    [
      "lithophane",
      t("Lithophane"),
      t("Dark places are thick. It shows its picture when light comes from behind."),
    ],
  ];
  const cards = h(
    "div",
    { class: "styles", role: "group", "aria-label": t("Way of printing") },
    ...styles.map(([style, title, text]) => {
      const b = button(h("b", {}, title), () => {
        const s = d();
        const more: Partial<Design> =
          style === "lithophane" && s.style !== "lithophane"
            ? { base: 0.8, depth: 2.4 }
            : s.style === "lithophane"
              ? { base: DEFAULTS.base, depth: DEFAULTS.depth }
              : {};
        set({ style, ...more });
      });
      b.append(h("small", {}, text));
      return follows(b, () => {
        b.setAttribute("aria-pressed", String(d().style === style));
      });
    }),
  );
  const presets = selectRow(
    t("Start with a set"),
    () => [["", t("Choose…")], ...Object.keys(SETS).map((k) => [k, t(k)] as const)],
    () => "",
    (k) => {
      const filaments = SETS[k]?.map((f) => ({ ...f, name: t(f.name) }));
      if (!filaments) return;
      const layers = d().layers.map((l) => ({ ...l, filament: -1 }));
      set({ filaments, bodyFilament: 0, frameFilament: -1, layers, bands: [], autoBands: true });
    },
  );
  const bands = h("div", { class: "bands" });
  let bandsMade = "";
  follows(bands, () => {
    bands.hidden = !(is("bands") && !d().autoBands);
    const key = JSON.stringify([d().bands, d().filaments.map((f) => f.name)]);
    if (bands.hidden || key === bandsMade) return;
    bandsMade = key;
    forget(bands);
    const put = (next: Design["bands"], tag = "bands") => {
      set({ bands: [...next].sort((x, y) => x.from - y.from) }, tag);
    };
    bands.replaceChildren(
      ...d().bands.map((b, i) => {
        const which = h(
          "select",
          { "aria-label": t("Filament") },
          ...names().map(([value, name]) => h("option", { value }, name)),
        );
        which.value = String(b.filament);
        which.addEventListener("change", () => {
          put(d().bands.map((o, k) => (k === i ? { ...o, filament: Number(which.value) } : o)));
        });
        const from = h("input", {
          type: "number",
          min: i === 0 ? 1 : 2,
          max: 2000,
          value: b.from + 1,
          disabled: i === 0,
          "aria-label": t("From layer"),
        });
        from.addEventListener("change", () => {
          const v = Math.max(1, Math.round(Number(from.value)) - 1);
          put(d().bands.map((o, k) => (k === i ? { ...o, from: v } : o)));
        });
        return h(
          "div",
          { class: "band" },
          h("span", {}, t("From layer")),
          from,
          which,
          button(
            icon("bin"),
            () => {
              put(d().bands.filter((_, k) => k !== i));
            },
            { class: "icon", "aria-label": t("Take this change out"), disabled: i === 0 },
          ),
        );
      }),
      button(t("Add a change"), () => {
        const after = d().bands.at(-1)?.from ?? 0;
        put([...d().bands, { filament: 0, from: after + 4 }]);
      }),
    );
  });
  return h(
    "div",
    {},
    cards,
    group(
      t("How it is made"),
      true,
      legend,
      setting("colours", t("Colours"), 1, {
        when: () => is("areas", "bands", "layers", "nozzle"),
        far: 24,
      }),
      setting("speck", t("Leave out specks"), 1, {
        when: () => is("areas", "bands", "layers", "nozzle"),
      }),
      setting("skin", t("Thickness of the colours"), 0.1, {
        when: () => is("areas", "nozzle"),
        far: 3,
        unit: "mm",
      }),
      setting("stack", t("Thin layers for a colour"), 1, { when: () => is("layers") }),
      choiceRow(
        t("Heights"),
        [
          ["picture", t("from the colours")],
          ["relief", t("from the relief")],
        ],
        () => d().follow,
        (follow) => {
          set({ follow });
        },
        {
          when: () => is("bands"),
          help: t(
            "From the colours the picture looks best; from the relief the bands run around the sculpture.",
          ),
        },
      ),
      choiceRow(
        t("Who changes the filament"),
        [
          ["printer", t("the printer")],
          ["hand", t("I do")],
        ],
        () => d().change,
        (by) => {
          set({ change: by });
        },
        { when: () => is("bands") },
      ),
      switchRow(
        t("Find the best changes"),
        () => d().autoBands,
        (autoBands) => {
          set({ autoBands, ...(!autoBands && lastBands.length > 0 && { bands: lastBands }) });
        },
        { when: () => is("bands") },
      ),
      bands,
      selectRow(
        t("Filament of the base"),
        names,
        () => String(d().bodyFilament),
        (v) => {
          set({ bodyFilament: Number(v) });
        },
        { when: () => !is("bands") },
      ),
      setting("cutOff", t("Cut off before the print"), 0.05, {
        when: changing,
        far: 20,
        unit: "m",
        help: t(
          "The colour on the spool's end decides what comes where. So much of it goes before you start.",
        ),
      }),
      wish,
    ),
    group(
      t("My filaments"),
      true,
      presets,
      filaments,
      h(
        "div",
        { class: "buttons" },
        button(t("Add a filament"), () => {
          if (d().filaments.length < MOST_FILAMENTS)
            set({ filaments: [...d().filaments, plain(t("Filament"), "#8a8f98")] });
        }),
        button(t("Test card"), a.testCard),
      ),
      h(
        "p",
        { class: "help" },
        t(
          "“Hides below” is the transmission distance: how thick a filament must be until a tenth of the light gets through. The test card shows it for yours.",
        ),
      ),
    ),
  );
}

/** The bands of the last preview, to start from when they are set by hand. */
let lastBands: Design["bands"] = [];
export const rememberBands = (bands: Design["bands"]): void => {
  lastBands = bands;
};

export function objectPanel(): HTMLElement {
  const flat = () => d().bend === 0;
  const thick = () => flat() && d().style !== "lithophane";
  return h(
    "div",
    {},
    group(
      t("Size"),
      true,
      setting("width", t("Width"), 1, { far: 600, unit: "mm" }),
      numberRow(
        t("Height"),
        () => (isOpen() ? (d().width * work().picture.height) / work().picture.width : 100),
        (v) => {
          const w = (v * work().picture.width) / work().picture.height;
          set({ width: Math.min(LIMITS.width[1], Math.max(20, w)) }, "height");
        },
        { min: 20, max: LIMITS.width[1], far: 600, step: 1, unit: "mm" },
      ),
      setting("base", t("Thickness of the base"), 0.1, { far: 8, unit: "mm" }),
      setting("depth", t("Depth of the relief"), 0.1, { far: 20, unit: "mm" }),
    ),
    group(
      t("Outline"),
      true,
      selectRow(
        t("Shape"),
        () => [
          ["rectangle", t("Rectangle")],
          ["rounded", t("Rounded")],
          ["circle", t("Circle")],
          ["oval", t("Oval")],
          ["hexagon", t("Hexagon")],
          ["heart", t("Heart")],
          ["arch", t("Arch")],
          ["subject", t("Around my layers")],
        ],
        () => d().shape,
        (shape) => {
          set({ shape });
        },
      ),
      setting("corner", t("Corner radius"), 1, {
        when: () => d().shape === "rounded",
        far: 60,
        unit: "mm",
      }),
      selectRow(
        t("Frame"),
        () => [
          ["none", t("None")],
          ["flat", t("Flat")],
          ["round", t("Round")],
          ["bevel", t("Bevelled")],
          ["stepped", t("Stepped")],
        ],
        () => d().frame,
        (frame) => {
          set({ frame });
        },
      ),
      setting("frameWidth", t("Width of the frame"), 0.5, {
        when: () => d().frame !== "none",
        far: 30,
        unit: "mm",
      }),
      setting("frameHeight", t("Height of the frame"), 0.5, {
        when: () => d().frame !== "none",
        far: 30,
        unit: "mm",
      }),
      selectRow(
        t("Filament of the frame"),
        () => [
          ["-1", t("as the base")],
          ...d().filaments.map((f, i) => [String(i), f.name] as const),
        ],
        () => String(d().frameFilament),
        (v) => {
          set({ frameFilament: Number(v) });
        },
        { when: () => d().frame !== "none" },
      ),
    ),
    group(
      t("Hang it or stand it"),
      true,
      selectRow(
        t("To hang it"),
        () => [
          ["none", t("Nothing")],
          ["keyhole", t("Keyhole for a screw")],
          ["magnets", t("Holes for magnets")],
          ["loop", t("Loop")],
        ],
        () => d().hang,
        (hang) => {
          set({ hang });
        },
        { when: flat },
      ),
      setting("magnetWidth", t("Magnet, across"), 0.1, {
        when: () => flat() && d().hang === "magnets",
        unit: "mm",
      }),
      setting("magnetDepth", t("Magnet, thick"), 0.1, {
        when: () => flat() && d().hang === "magnets",
        unit: "mm",
      }),
      switchRow(
        t("Print a stand"),
        () => d().stand,
        (stand) => {
          set({ stand });
        },
        { when: flat },
      ),
      setting("bend", t("Bend around"), 5, {
        unit: "°",
        help: t(
          "0 is flat, 90 a screen around a lamp, 350 almost a whole cylinder. It is printed upright.",
        ),
      }),
      shownWhen(
        h("p", { class: "help" }, t("Bent objects are not split and have no pieces of their own.")),
        () => !thick() && !flat(),
      ),
    ),
  );
}

export function printPanel(a: Actions, facts: HTMLElement): HTMLElement {
  const flat = () => d().bend === 0 && d().style !== "lithophane";
  return h(
    "div",
    {},
    facts,
    h(
      "div",
      { class: "buttons" },
      button(
        t("Save as 3MF"),
        () => {
          a.exportPrint("3mf");
        },
        { class: "main", id: "save-3mf" },
      ),
      button("STL", () => {
        a.exportPrint("stl");
      }),
      button("OBJ", () => {
        a.exportPrint("obj");
      }),
      button(t("Depth map"), a.exportDepth),
      button(t("Instructions"), a.instructions, { id: "instructions" }),
    ),
    group(
      t("Printer"),
      true,
      selectRow(
        t("Printer"),
        () => [
          ["", t("Not in the list")],
          ...Object.entries(PRINTERS).flatMap(([maker, all]) =>
            all.map((p) => [`${maker} ${p.name}`, p.name, maker] as const),
          ),
        ],
        () => printerOf(d()),
        (printer) => {
          set({ printer, ...bedOf(printer) });
        },
      ),
      setting("bedWidth", t("Print bed width"), 1, { far: 500, unit: "mm" }),
      setting("bedDepth", t("Print bed depth"), 1, { far: 500, unit: "mm" }),
      setting("layer", t("Layer height"), 0.01, { far: 0.32, unit: "mm" }),
      setting("first", t("First layer"), 0.01, { far: 0.4, unit: "mm" }),
      setting("fineness", t("Finest detail"), 0.05, {
        far: 1,
        unit: "mm",
        help: t("Smaller values make larger files. Finer than half the nozzle is of no use."),
      }),
      switchRow(
        t("Room for a prime tower"),
        () => d().tower,
        (tower) => {
          set({ tower });
        },
        {
          when: () => ["areas", "layers", "nozzle", "bands"].includes(d().style),
          help: t("Slicers put one on the bed when colours change. It gets the back 45 mm."),
        },
      ),
    ),
    group(
      t("Plates"),
      true,
      setting("copies", t("How many"), 1, { far: 12 }),
      switchRow(
        t("Every part on a plate of its own"),
        () => d().apart,
        (apart) => {
          set({ apart });
        },
      ),
      selectRow(
        t("Split into tiles"),
        () => [
          ["fit", t("Only if too large")],
          ["own", t("As many as I say")],
          ["none", t("Never")],
        ],
        () => d().split,
        (split) => {
          set({ split });
        },
        { when: () => flat() && !d().upright },
      ),
      setting("across", t("Tiles side by side"), 1, {
        far: 8,
        when: () => flat() && d().split === "own" && !d().upright,
      }),
      setting("down", t("Tiles below each other"), 1, {
        far: 8,
        when: () => flat() && d().split === "own" && !d().upright,
      }),
      selectRow(
        t("Joints"),
        () => [
          ["keys", t("Keys, hidden in the back")],
          ["click", t("Tabs that click in")],
          ["pins", t("Holes for bits of filament")],
          ["none", t("None, just glue")],
        ],
        () => d().joint,
        (joint) => {
          set({ joint });
        },
        { when: () => flat() && d().split !== "none" && !d().upright },
      ),
      setting("play", t("Play in the joints"), 0.01, {
        when: () => flat(),
        unit: "mm",
        help: t("Also around layers that are pieces of their own."),
      }),
      switchRow(
        t("Seams keep off my layers"),
        () => d().hideSeams,
        (hideSeams) => {
          set({ hideSeams });
        },
        { when: () => flat() && d().split !== "none" && !d().upright },
      ),
      switchRow(
        t("Print it upright"),
        () => d().upright,
        (upright) => {
          set({ upright });
        },
        {
          when: () => d().bend === 0,
          help: t("Slower, but slopes get smoother. Best for lithophanes."),
        },
      ),
    ),
  );
}

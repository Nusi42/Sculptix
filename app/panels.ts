// The settings, in the order the work goes: picture, relief, colours, object, print.
import { LIMITS, MOST_FILAMENTS, MOST_LAYERS, type Design, type Layer } from "../engine/design.ts";
import { guessedDistance, isChanging, plain, SETS, type Filament } from "../engine/filaments.ts";
import { stackOf } from "../engine/paint.ts";
import { inOnePiece } from "../engine/plates.ts";
import { plainLayer } from "../engine/relief.ts";
import { readNumber, typed } from "../kit/ui/controls.ts";
import { button, h } from "../kit/ui/dom.ts";
import { choiceRow, colourField, group, iconRow, keyed, rows, setting } from "./controls.ts";
import { does, icon, type IconName } from "./icons.ts";
import { t } from "./lang.ts";
import { bedOf, PRINTERS } from "../kit/print/printers.ts";
import { bed, change, chooseBed, design, isOpen, set, setLayer, work } from "./state.ts";

export interface Actions {
  openPicture: () => void;
  sample: () => void;
  openMap: () => void;
  rearrange: (how: "right" | "left" | "mirror" | "upside") => void;
  crop: () => void;
  toPrinter: () => void;
  openDepth: () => void;
  askDepth: () => void;
  splitByDepth: (count: number) => void;
  selectLayer: (index: number) => void;
  clearEdits: () => void;
  say: (text: string) => void;
  cutFor: (colour: string) => void;
  testCard: () => void;
}

/** The layer whose settings are open. */
let current = 0;
export const currentLayer = (): number => Math.min(current, design().layers.length - 1);
export const chooseLayer = (index: number): void => {
  current = index;
};

const PER_CENT = { times: 100, step: 1, unit: "%" };
const d = design;

/** Mountains are higher than what comes from a picture. */
const depthRows = () => [
  setting("depth", t("Depth of the relief"), 0.1, { far: 20, unit: "mm", when: () => !d().map }),
  setting("depth", t("Depth of the relief"), 0.1, {
    far: 60,
    unit: "mm",
    when: () => d().map !== null,
  }),
];

export function picturePanel(a: Actions): HTMLElement {
  const turn = (glyph: IconName, name: string, how: Parameters<Actions["rearrange"]>[0]) =>
    does(glyph, name, () => {
      a.rearrange(how);
    });
  return h(
    "div",
    {},
    h(
      "div",
      { class: "buttons" },
      button(t("Open a picture…"), a.openPicture),
      button(`${t("Map")}…`, a.openMap),
      button(t("Try the snail"), a.sample),
    ),
    h(
      "p",
      { class: "help" },
      t("Or drop a picture here, or paste one. It stays on your computer."),
    ),
    group(
      "turn-and-crop",
      t("Turn and crop"),
      true,
      h(
        "div",
        { class: "buttons" },
        does("crop", t("Crop"), a.crop, {}, "C"),
        turn("left", t("Turn to the left"), "left"),
        turn("rotate", t("Turn"), "right"),
        turn("mirror", t("Mirror"), "mirror"),
        turn("upside", t("Upside down"), "upside"),
      ),
    ),
    group(
      "adjust",
      t("Adjust"),
      true,
      setting("light", t("Brightness"), 1, PER_CENT),
      setting("contrast", t("Contrast"), 1, PER_CENT),
      setting("saturation", t("Colour strength"), 1, PER_CENT),
    ),
  );
}

/** Why the settings of the relief do nothing, if so. */
const fromColours = (): string | undefined =>
  hasRelief()
    ? undefined
    : t(
        "In this way of printing the heights come from the picture's colours, not from the relief.",
      );
const single = (): string | undefined =>
  d().layers.length > 1 ? undefined : t("There is only one layer.");

/** Whether the heights come from the relief, so that sculpting changes something. */
export const hasRelief = (s: Design = d()): boolean =>
  s.style !== "lithophane" && !(s.style === "bands" && s.follow === "picture");

export function reliefPanel(a: Actions): HTMLElement {
  const list = h("div", { class: "layers" });
  let made = "";
  rows.follows(list, () => {
    const { layers } = d();
    const key = JSON.stringify([
      layers.map((l) => [l.name, l.shown, l.piece, l.filament]),
      d().filaments.map((f) => f.colour),
      currentLayer(),
    ]);
    if (key === made) return;
    made = key;
    list.replaceChildren(
      ...layers.map((l, i) => {
        const eye = button(
          icon(l.shown ? "eye" : "closed"),
          () => {
            setLayer(i, { shown: !l.shown });
          },
          {
            class: "square",
            "aria-label": l.shown ? t("Hide {0}", l.name) : t("Show {0}", l.name),
          },
        );
        const name = button(
          l.name,
          () => {
            current = i;
            a.selectLayer(i);
          },
          {
            class: "name",
            "aria-pressed": String(i === currentLayer()),
            title: t("Double-click to rename"),
          },
        );
        const rename = () => {
          const field = h("input", { type: "text", value: l.name, maxlength: 60 });
          field.setAttribute("aria-label", t("Name"));
          const leave = (keep: boolean) => {
            made = "";
            const text = field.value.trim();
            if (keep && text !== "" && text !== l.name) setLayer(i, { name: text });
            else rows.sync(list);
          };
          field.addEventListener("keydown", (e) => {
            if (e.key === "Escape") field.value = l.name;
            if (e.key === "Enter" || e.key === "Escape") field.blur();
          });
          field.addEventListener("blur", () => {
            leave(true);
          });
          line.querySelector(".name")?.replaceWith(field);
          field.select();
        };
        const colour = d().filaments[l.filament]?.colour;
        const dot = h("i", {
          class: colour === undefined ? "dot any" : "dot",
          style: colour && `background:${colour}`,
        });
        name.prepend(dot);
        const line = h("div", { class: "layer" }, eye, name);
        // The first click of the two has made the list anew.
        line.addEventListener("dblclick", (e) => {
          if (e.target instanceof Element && e.target.closest(".name")) rename();
        });
        name.addEventListener("keydown", (e) => {
          if (e.key === "F2") rename();
        });
        if (l.piece) line.append(h("span", { class: "tag" }, t("own piece")));
        if (i > 0)
          line.append(
            button(
              icon("remove"),
              () => {
                removeLayer(i, a);
              },
              { class: "square", "aria-label": t("Delete {0}", l.name) },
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
  const share = (
    label: string,
    key: "lift" | "strength" | "detail" | "round",
    min: number,
    max: number,
    far: number,
    help?: string,
    blocked = fromColours,
  ) => {
    const row = rows.number(
      label,
      () => own(key),
      (v) => {
        put({ [key]: v });
      },
      { min, max, far, ...PER_CENT, blocked, ...(help !== undefined && { help }) },
    );
    return keyed(key === "detail" ? "layer-detail" : key, row);
  };
  const ai = () => d().source === "ai";
  return h(
    "div",
    {},
    rows.shownWhen(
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
      "layers",
      t("Layers"),
      true,
      h(
        "div",
        { class: "buttons", role: "group", "aria-label": t("Split by depth") },
        icon("split"),
        h("span", {}, t("Split by depth")),
        ...[2, 3, 4].map((n) =>
          button(String(n), () => {
            a.splitByDepth(n);
          }),
        ),
      ),
      list,
      share(t("Raise"), "lift", -1, 1.5, 1, undefined, () => fromColours() ?? single()),
      share(t("Strength"), "strength", 0, 3, 2),
      share(t("Fine detail"), "detail", 0, 3, 2, undefined, () => fromColours() ?? single()),
      share(
        t("Roundness"),
        "round",
        0,
        1.5,
        1,
        t("Lets it bulge like a cushion: good for drawings and logos."),
      ),
      rows.onOff(
        t("Print as a piece of its own"),
        () => own("piece"),
        (piece) => {
          put({ piece });
        },
        {
          when: () => currentLayer() > 0,
          blocked: () =>
            d().ball
              ? t("A ball has no pieces of its own.")
              : d().style === "lithophane"
                ? fromColours()
                : undefined,
          help: t(
            "It is printed separately, in another colour if you like, and sits in a pocket. That gives two colours without a printer that changes them.",
          ),
        },
      ),
      rows.list(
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
    ),
    group(
      "shape",
      t("Shape"),
      true,
      h("div", { class: "buttons" }, does("depthmap", t("Use a depth map…"), a.openDepth)),
      iconRow(
        t("Depth from"),
        [
          ["ai", "ai", t("AI")],
          ["brightness", "light", t("Brightness")],
          ["flat", "flat", t("Nothing")],
        ],
        () => d().source,
        (source) => {
          set({ source });
          if (source === "ai") a.askDepth();
        },
        {
          when: () => !d().map,
          blocked: fromColours,
          help: t(
            "The AI guesses how near everything is. Brightness makes light places high. With nothing you start from a flat plate.",
          ),
        },
      ),
      iconRow(
        t("Depth from"),
        [
          ["ai", "map", t("Map")],
          ["flat", "flat", t("Nothing")],
        ],
        () => d().source,
        (source) => {
          set({ source });
        },
        { when: () => d().map !== null },
      ),
      ...depthRows(),
      setting("lean", t("Lean back"), 1, {
        ...PER_CENT,
        when: ai,
        blocked: fromColours,
        help: t("Takes height from the ground in front, so that what stands on it gets more."),
      }),
      setting("squash", t("Even out"), 1, {
        ...PER_CENT,
        when: ai,
        blocked: fromColours,
        help: t("Takes height from the gaps between things and gives it to the things."),
      }),
      setting("detail", t("Fine detail"), 1, {
        ...PER_CENT,
        far: 1,
        when: () => d().source !== "brightness",
        blocked: fromColours,
        help: t("Hair, fur, bark and wrinkles, taken from the picture."),
      }),
      setting("smooth", t("Smooth"), 1, { ...PER_CENT, blocked: fromColours }),
      setting("curve", t("Middle heights"), 1, {
        ...PER_CENT,
        min: -1,
        max: 1,
        blocked: fromColours,
      }),
      setting("steps", t("Height steps"), 1, {
        far: 20,
        blocked: fromColours,
        help: t("Makes level steps, as if glued from sheets. 0 makes none."),
      }),
      rows.onOff(
        t("Turn inside out"),
        () => d().invert,
        (invert) => {
          set({ invert });
        },
        { blocked: fromColours },
      ),
      h("div", { class: "buttons" }, does("restore", t("Undo all sculpting"), a.clearEdits)),
    ),
  );
}

function removeLayer(index: number, a: Actions): void {
  const w = work();
  const labels = w.labels.map((l) => (l === index ? 0 : l > index ? l - 1 : l));
  current = 0;
  change({
    labels,
    design: { ...w.design, layers: w.design.layers.filter((_, i) => i !== index) },
  });
  a.say(t("Undo brings it back."));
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

/** Whose further settings are open. */
const unfolded = new Set<number>();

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
              icon("remove"),
              () => {
                const next = cycle.filter((_, n) => n !== k);
                setFilament(i, { cycle: next.length > 1 ? next : [], colour: next[0] });
              },
              { class: "square", "aria-label": t("Take this colour out") },
            ),
          ),
        ),
      )
    : colourField(f.name, f.colour, (colour) => {
        setFilament(i, { colour, distance: guessedDistance(colour) });
      });
  const first = isChanging(f)
    ? h("i", { class: "dot", style: `background:linear-gradient(90deg,${cycle.join()})` })
    : h("input", { type: "color", value: f.colour, "aria-label": t("Colour of {0}", f.name) });
  first.addEventListener("change", () => {
    if (!(first instanceof HTMLInputElement)) return;
    setFilament(i, { colour: first.value, distance: guessedDistance(first.value) });
  });
  const more = does(
    "more",
    t("More about {0}", f.name),
    () => {
      if (!unfolded.delete(i)) unfolded.add(i);
      rest.hidden = !unfolded.has(i);
      more.setAttribute("aria-expanded", String(unfolded.has(i)));
    },
    { "aria-expanded": String(unfolded.has(i)) },
  );
  const rest = h("div", { class: "rows", hidden: !unfolded.has(i) });
  const box = h(
    "div",
    { class: "filament" },
    h(
      "div",
      { class: "head" },
      first,
      name,
      more,
      button(
        icon("remove"),
        () => {
          removeFilament(i);
        },
        {
          class: "square",
          "aria-label": t("Delete {0}", f.name),
          disabled: d().filaments.length < 2,
        },
      ),
    ),
    rest,
  );
  rest.append(
    colours,
    rows.number(
      t("Hides below"),
      () => d().filaments[i]?.distance ?? 1,
      (distance) => {
        setFilament(i, { distance });
      },
      { min: 0.1, max: 30, far: 10, step: 0.1, unit: "mm" },
    ),
  );
  if (isChanging(f))
    rest.append(
      rows.number(
        t("Length of a colour"),
        () => d().filaments[i]?.metres ?? 1,
        (metres) => {
          setFilament(i, { metres });
        },
        { min: 0.05, max: 200, far: 20, step: 0.05, unit: "m" },
      ),
    );
  rest.append(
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
  unfolded.clear();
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

const STYLE_ICONS: Record<Design["style"], IconName> = {
  one: "one",
  areas: "areas",
  bands: "bands",
  layers: "layers",
  nozzle: "nozzle",
  lithophane: "lithophane",
};

export function coloursPanel(a: Actions, legend: HTMLElement): HTMLElement {
  const filaments = h("div", { class: "filaments" });
  let made = "";
  rows.follows(filaments, () => {
    const all = d().filaments;
    // The sliders follow by themselves; only what changes the form makes it anew.
    const key = JSON.stringify(all.map((f) => [f.name, f.colour, f.cycle]));
    if (key === made) return;
    made = key;
    rows.forget(filaments);
    filaments.replaceChildren(...all.map(filamentEditor));
    rows.sync(filaments);
  });
  const names = () => d().filaments.map((f, i) => [String(i), f.name] as const);
  const is = (...styles: Design["style"][]) => styles.includes(d().style);
  const changing = () => {
    const f = d().filaments[d().bodyFilament];
    return is("one") && isChanging(f);
  };
  const wish = h("div", { class: "buttons" });
  rows.follows(wish, () => {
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
  const about = h("p", { class: "help" });
  const cards = h(
    "div",
    { class: "styles", role: "group", "aria-label": t("Way of printing") },
    ...styles.map(([style, title, text]) => {
      const b = button(
        icon(STYLE_ICONS[style]),
        () => {
          const s = d();
          const [to, from] = [style === "lithophane", s.style === "lithophane"];
          if (to === from) {
            set({ style });
            return;
          }
          // Light shines through thin prints only; the usual thickness comes back afterwards.
          const thick = to
            ? { base: 0.8, depth: 2.4, solidBase: s.base, solidDepth: s.depth }
            : { base: s.solidBase, depth: s.solidDepth };
          set({ style, ...thick });
          const said = [
            [t("Thickness of the base"), thick.base],
            [t("Depth of the relief"), thick.depth],
          ];
          a.say(said.map(([name, v]) => `${name}: ${v} mm`).join(" · "));
        },
        { title: text },
      );
      b.append(h("span", {}, title));
      return rows.follows(b, () => {
        b.setAttribute("aria-pressed", String(d().style === style));
        if (d().style === style) about.textContent = text;
      });
    }),
  );
  const hides = rows.explained(
    t("Test card"),
    t(
      "“Hides below” is the transmission distance: how thick a filament must be until a tenth of the light gets through. The test card shows it for yours.",
    ),
  );
  const presets = rows.list(
    t("Start with a set"),
    () => [["", t("Choose…")], ...Object.keys(SETS).map((k) => [k, t(k)] as const)],
    () => "",
    (k) => {
      const filaments = SETS[k]?.map((f) => ({ ...f, name: t(f.name) }));
      if (!filaments) return;
      const layers = d().layers.map((l) => ({ ...l, filament: -1 }));
      const byHand = !d().autoBands && d().style === "bands";
      set({ filaments, bodyFilament: 0, frameFilament: -1, layers, bands: [], autoBands: true });
      if (byHand) a.say(t("Your own filament changes were replaced. Undo brings them back."));
    },
  );
  const bands = h("div", { class: "bands" });
  let bandsMade = "";
  rows.follows(bands, () => {
    bands.hidden = !(is("bands") && !d().autoBands);
    const key = JSON.stringify([d().bands, d().filaments.map((f) => f.name)]);
    if (bands.hidden || key === bandsMade) return;
    bandsMade = key;
    rows.forget(bands);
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
        const { element: from, show } = typed({
          id: `band${i}`,
          text: () => String((d().bands[i]?.from ?? 0) + 1),
          read: readNumber,
          put: (n) => {
            const v = Math.min(1999, Math.max(1, Math.round(n) - 1));
            put(d().bands.map((o, k) => (k === i ? { ...o, from: v } : o)));
          },
        });
        from.setAttribute("aria-label", t("From layer"));
        from.disabled = i === 0;
        show();
        return h(
          "div",
          { class: "band" },
          h("span", {}, t("From layer")),
          from,
          which,
          button(
            icon("remove"),
            () => {
              put(d().bands.filter((_, k) => k !== i));
            },
            { class: "square", "aria-label": t("Take this change out"), disabled: i === 0 },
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
    about,
    group(
      "my-filaments",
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
        hides.mark,
      ),
      hides.more,
    ),
    group(
      "how-it-is-made",
      t("How it is made"),
      true,
      setting("colours", t("Colours"), 1, {
        when: () => is("areas", "bands", "layers", "nozzle"),
        far: 24,
        // Of single or melted filaments there are only so many.
        used: () => {
          const most = is("areas") ? d().filaments.length : is("nozzle") ? 16 : Infinity;
          return d().colours > most ? String(most) : undefined;
        },
      }),
      setting("smallest", t("Leave out specks"), 0.1, {
        far: 5,
        unit: "mm",
        when: () => is("areas", "bands", "layers", "nozzle"),
      }),
      setting("skin", t("Thickness of the colours"), 0.1, {
        when: () => is("areas", "nozzle"),
        far: 3,
        unit: "mm",
      }),
      setting("stack", t("Thin layers for a colour"), 1, {
        when: () => is("layers"),
        used: () => (stackOf(d()) < d().stack ? String(stackOf(d())) : undefined),
      }),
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
      rows.onOff(
        t("Find the best changes"),
        () => d().autoBands,
        (autoBands) => {
          set({ autoBands, ...(!autoBands && lastBands.length > 0 && { bands: lastBands }) });
        },
        { when: () => is("bands") },
      ),
      bands,
      rows.list(
        t("Filament of the base"),
        names,
        () => String(d().bodyFilament),
        (v) => {
          set({ bodyFilament: Number(v) });
        },
        { when: () => !is("bands") },
      ),
      wish,
      setting("cutOff", t("Cut off before the print"), 0.05, {
        when: changing,
        far: 20,
        unit: "m",
        help: t(
          "The colour on the spool's end decides what comes where. So much of it goes before you start.",
        ),
      }),
      // Its height follows the preview, so nothing lies below it.
      legend,
    ),
  );
}

/** The bands of the last preview, to start from when they are set by hand. */
let lastBands: Design["bands"] = [];
export const rememberBands = (bands: Design["bands"]): void => {
  lastBands = bands;
};

export function objectPanel(): HTMLElement {
  const plain = () => !d().ball;
  const flat = () => d().bend === 0 && plain();
  /** A map has to be the whole world for a ball. */
  const partial = () => {
    const { map, ball } = d();
    return map && !ball && !(map.projection === "plate" && map.wide > 0.99 && map.tall < 0.51)
      ? t("Choose the ball in the map for this.")
      : undefined;
  };
  return h(
    "div",
    {},
    group(
      "size",
      t("Size"),
      true,
      // First, as it decides about nearly all that follows.
      iconRow(
        t("Form"),
        [
          ["flat", "plate", t("Flat")],
          ["ball", "way-ball", t("Ball")],
        ],
        () => (d().ball ? "ball" : "flat"),
        (form) => {
          const ball = form === "ball";
          if (ball === d().ball) return;
          // The width goes all around the ball then, and it is seen from close by.
          const by = ball ? 2 : 0.5;
          const { width, depth } = d();
          set({
            ball,
            width: Math.min(LIMITS.width[1], Math.max(LIMITS.width[0], width * by)),
            depth: Math.min(LIMITS.depth[1], Math.max(LIMITS.depth[0], depth / by)),
          });
        },
        {
          blocked: partial,
          help: t(
            "A ball is printed as two halves. It suits pictures twice as wide as high that show all of a planet or moon.",
          ),
        },
      ),
      rows.number(
        t("Diameter"),
        () => d().width / Math.PI,
        (v) => {
          set({ width: v * Math.PI }, "width");
        },
        { min: 20, max: 900, far: 300, step: 1, unit: "mm", when: () => d().ball },
      ),
      setting("width", t("Width"), 1, { far: 600, unit: "mm", when: plain }),
      rows.number(
        t("Height"),
        () => (isOpen() ? (d().width * work().picture.height) / work().picture.width : 100),
        (v) => {
          const w = (v * work().picture.width) / work().picture.height;
          set({ width: Math.min(LIMITS.width[1], Math.max(20, w)) }, "height");
        },
        { min: 20, max: LIMITS.width[1], far: 600, step: 1, unit: "mm", when: plain },
      ),
      setting("base", t("Thickness of the base"), 0.1, {
        far: 8,
        unit: "mm",
        when: () => plain() || d().style === "lithophane",
      }),
      ...depthRows(),
    ),
    rows.shownWhen(
      group(
        "outline",
        t("Outline"),
        true,
        iconRow(
          t("Shape"),
          [
            ["rectangle", "rectangle", t("Rectangle")],
            ["rounded", "rounded", t("Rounded")],
            ["circle", "circle", t("Circle")],
            ["oval", "oval", t("Oval")],
            ["hexagon", "hexagon", t("Hexagon")],
            ["heart", "heart", t("Heart")],
            ["arch", "arch", t("Arch")],
            ["subject", "subject", t("Around my layers")],
          ],
          () => d().shape,
          (shape) => {
            set({ shape });
          },
          { when: plain },
        ),
        setting("corner", t("Corner radius"), 1, {
          when: () => plain() && d().shape === "rounded",
          far: 60,
          unit: "mm",
          used: () => {
            if (!isOpen()) return undefined;
            const { width, height } = work().picture;
            const most = (d().width * Math.min(1, height / width)) / 2;
            return d().corner > most ? `${Math.round(most * 10) / 10} mm` : undefined;
          },
        }),
        iconRow(
          t("Frame"),
          [
            ["none", "frame-none", t("None")],
            ["flat", "frame-flat", t("Flat")],
            ["round", "frame-round", t("Round")],
            ["bevel", "frame-bevel", t("Bevelled")],
            ["stepped", "frame-stepped", t("Stepped")],
          ],
          () => d().frame,
          (frame) => {
            set({ frame });
          },
          { when: plain },
        ),
        setting("frameWidth", t("Width of the frame"), 0.5, {
          when: () => plain() && d().frame !== "none",
          far: 30,
          unit: "mm",
        }),
        setting("frameHeight", t("Height of the frame"), 0.5, {
          when: () => plain() && d().frame !== "none",
          far: 30,
          unit: "mm",
        }),
        rows.list(
          t("Filament of the frame"),
          () => [
            ["-1", t("as the base")],
            ...d().filaments.map((f, i) => [String(i), f.name] as const),
          ],
          () => String(d().frameFilament),
          (v) => {
            set({ frameFilament: Number(v) });
          },
          { when: () => plain() && d().frame !== "none" },
        ),
      ),
      plain,
    ),
    group(
      "hang-it-or-stand-it",
      t("Hang it or stand it"),
      true,
      // First, as it rules out what follows.
      setting("bend", t("Bend around"), 5, {
        unit: "°",
        when: plain,
        help: t(
          "0 is flat, 90 a screen around a lamp, 350 almost a whole cylinder. It is printed upright.",
        ),
      }),
      rows.shownWhen(
        h("p", { class: "help" }, t("Bent objects are not split and have no pieces of their own.")),
        () => plain() && !flat(),
      ),
      keyed(
        "hang",
        iconRow(
          t("To hang it"),
          [
            ["none", "none", t("Nothing")],
            ["keyhole", "keyhole", t("Keyhole for a screw")],
            ["magnets", "magnets", t("Holes for magnets")],
            ["loop", "loop", t("Loop")],
          ],
          () => d().hang,
          (hang) => {
            set({ hang });
          },
          { when: flat },
        ),
      ),
      setting("magnetWidth", t("Magnet, across"), 0.1, {
        when: () => flat() && d().hang === "magnets",
        unit: "mm",
      }),
      setting("magnetDepth", t("Magnet, thick"), 0.1, {
        when: () => flat() && d().hang === "magnets",
        unit: "mm",
      }),
      rows.onOff(
        t("Print a stand"),
        () => d().stand,
        (stand) => {
          set({ stand });
        },
        { when: () => flat() || d().ball },
      ),
    ),
  );
}

/** The printer and its bed, which belong to the user like the language: they lie in the menu. */
export function printerRows(): HTMLElement {
  const size = (key: "bedWidth" | "bedDepth", label: string) =>
    rows.number(
      label,
      () => bed()[key],
      (v) => {
        chooseBed({ [key]: v });
      },
      { min: LIMITS[key][0], max: LIMITS[key][1], far: 500, step: 1, unit: "mm" },
    );
  return h(
    "div",
    { class: "rows", id: "printing" },
    rows.list(
      t("Printer"),
      () => [
        ["", t("Not in the list")],
        ...Object.entries(PRINTERS).flatMap(([maker, all]) =>
          all.map((p) => [`${maker} ${p.name}`, p.name, maker] as const),
        ),
      ],
      () => bed().printer,
      (printer) => {
        chooseBed({ printer, ...bedOf(printer) });
      },
    ),
    size("bedWidth", t("Print bed width")),
    size("bedDepth", t("Print bed depth")),
  );
}

/** How far apart the points of the printed surface really are, in mm. */
let finest = 0;
export const rememberStep = (step: number): void => {
  finest = step;
};

export function printPanel(facts: HTMLElement, notes: HTMLElement, a: Actions): HTMLElement {
  // It says which printer all this is for, and leads to it in the menu.
  const which = button("", a.toPrinter, { class: "to-printer" });
  const toPrinter = rows.row(
    t("Printer"),
    rows.follows(which, () => {
      const { printer, bedWidth, bedDepth } = bed();
      which.textContent = printer || `${bedWidth} × ${bedDepth} mm`;
      which.setAttribute("aria-label", `${t("Printer")}: ${which.textContent}`);
    }),
  );
  const flat = () => d().bend === 0 && !d().ball;
  const whole = () => {
    if (!isOpen()) return undefined;
    const { width, height } = work().picture;
    return inOnePiece(d(), (d().width * height) / width)
      ? t("The print is in one piece.")
      : undefined;
  };
  // A lithophane is too thin for joints, and light would show them.
  const thick = () => flat() && d().style !== "lithophane";
  return h(
    "div",
    {},
    facts,
    group(
      "printer",
      t("Printer"),
      true,
      toPrinter,
      setting("layer", t("Layer height"), 0.01, { far: 0.32, unit: "mm" }),
      setting("first", t("First layer"), 0.01, { far: 0.4, unit: "mm" }),
      setting("fineness", t("Finest detail"), 0.05, {
        used: () => {
          const shown = Math.round(finest * 100) / 100;
          return shown > d().fineness ? `${shown} mm` : undefined;
        },
        far: 1,
        unit: "mm",
        help: t("Smaller values make larger files. Finer than half the nozzle is of no use."),
      }),
      rows.onOff(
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
      "plates",
      t("Plates"),
      true,
      rows.shownWhen(
        h("p", { class: "help" }, t("Bent objects are not split and have no pieces of their own.")),
        () => d().bend !== 0 && !d().ball,
      ),
      rows.shownWhen(
        h("p", { class: "help" }, t("The halves lie on their flat sides.")),
        () => d().ball,
      ),
      rows.list(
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
        { when: () => flat() },
      ),
      setting("across", t("Tiles side by side"), 1, {
        far: 8,
        when: () => flat() && d().split === "own",
      }),
      setting("down", t("Tiles below each other"), 1, {
        far: 8,
        when: () => flat() && d().split === "own",
      }),
      iconRow(
        t("Joints"),
        [
          ["keys", "joint-keys", t("Keys, hidden in the back")],
          ["click", "joint-click", t("Tabs that click in")],
          ["pins", "joint-pins", t("Holes for bits of filament")],
          ["none", "joint-none", t("None, just glue")],
        ],
        () => d().joint,
        (joint) => {
          set({ joint });
        },
        { when: () => thick() && d().split !== "none", blocked: whole },
      ),
      iconRow(
        t("Joints"),
        [
          ["pins", "pin", t("Printed pins")],
          ["filament", "joint-pins", t("Holes for bits of filament")],
          ["none", "joint-none", t("None, just glue")],
        ],
        () => d().halves,
        (halves) => {
          set({ halves });
        },
        { when: () => d().ball && d().style !== "lithophane" },
      ),
      setting("play", t("Play in the joints"), 0.01, {
        when: () => thick() || (d().ball && d().style !== "lithophane" && d().halves === "pins"),
        // Pieces of their own need it, too.
        blocked: () => (d().ball || d().layers.some((l) => l.piece) ? undefined : whole()),
        unit: "mm",
        help: t("Also around layers that are pieces of their own."),
      }),
      rows.onOff(
        t("Seams keep off my layers"),
        () => d().hideSeams,
        (hideSeams) => {
          set({ hideSeams });
        },
        { when: () => flat() && d().split !== "none", blocked: whole },
      ),
      setting("copies", t("Copies"), 1, { far: 12 }),
      rows.onOff(
        t("Every part on a plate of its own"),
        () => d().apart,
        (apart) => {
          set({ apart });
        },
      ),
      rows.onOff(
        t("Print it upright"),
        () => d().upright,
        (upright) => {
          set({ upright });
        },
        {
          when: flat,
          help: t("Slower, but slopes get smoother. Best for lithophanes."),
        },
      ),
    ),
    // They come and go with what is computed, so nothing lies below them.
    notes,
  );
}

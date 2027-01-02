// The settings, in the order the work goes: picture, relief, colours, object, print.
import {
  changedByHand,
  highOf,
  standing,
  LAST_LAYER,
  LIMITS,
  MOST_CHANGES,
  MOST_FILAMENTS,
  MOST_LAYERS,
  NAME_LIMITS,
  PART_LIMITS,
  tidyBands,
  type Design,
  type Layer,
  thicknessIn,
} from "../engine/design.ts";
import { hasPockets, isApart } from "../engine/build.ts";
import { wrapsBall } from "../engine/map.ts";
import { isChanging } from "../kit/print/spool.ts";
import { SETS } from "../engine/filaments.ts";
import { dotsOf, layersIn, MOST_MIXTURES, stackOf } from "../engine/paint.ts";
import { clamp } from "../engine/raster.ts";
import { inOnePiece, needsTower } from "../engine/plates.ts";
import { plainLayer } from "../engine/relief.ts";
import { otherObject, readNumber, typed } from "../kit/ui/controls.ts";
import { filamentChoice, filamentList } from "../kit/ui/filaments.ts";
import { button, h } from "../kit/ui/dom.ts";
import type { RowOptions } from "../kit/ui/rows.ts";
import { group, iconRow, keyed, rows, sets, setting } from "./controls.ts";
import { does, icon, type IconName } from "./icons.ts";
import { marksGroup, type MarkActions } from "./marks.ts";
import { t } from "./lang.ts";
import { exactly, length, sizes, unit } from "./units.ts";
import { chooseNext, filamentsDo } from "./begin.ts";
import { bed, change, design, isOpen, set, setLayer, work } from "./state.ts";

export interface Actions {
  openPicture: () => void;
  sample: () => void;
  openMap: () => void;
  rearrange: (how: "right" | "left" | "mirror" | "upside") => void;
  crop: () => void;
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
  // What was typed for another one, and not understood, goes.
  if (index !== current) otherObject();
  current = index;
};

const PER_CENT = { times: 100, step: 1, unit: "%" };
const d = design;

/** Mountains are higher than what comes from a picture. */
const depthRows = () => [
  setting("depth", t("Depth of the relief"), 0.1, { far: 20, length: unit, when: () => !d().map }),
  setting("depth", t("Depth of the relief"), 0.1, {
    far: 60,
    length: unit,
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
    h("p", { class: "help" }, t("Or drop a picture here, or paste one. It stays on your device.")),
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

/** A button that stands alone: a finger, which gets no tooltip, reads its name beside the icon. */
function worded(glyph: IconName, name: string, act: () => void): HTMLButtonElement {
  const b = does(glyph, name, act, { class: "square worded" });
  b.append(h("span", {}, name));
  return b;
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

/** What the heights come from: `known` is what stands first, for which `asked` runs when it is chosen. */
const depthFrom = (
  [glyph, known]: readonly [IconName, string],
  o: RowOptions,
  asked?: () => void,
): HTMLElement =>
  sets(
    "source",
    iconRow(
      t("Depth from"),
      [
        ["ai", glyph, known],
        // How light a map is says nothing about its heights.
        ...(glyph === "map" ? [] : ([["brightness", "light", t("Brightness")]] as const)),
        ["flat", "flat", t("Nothing")],
      ],
      () => d().source,
      (source) => {
        set({ source });
        if (source === "ai") asked?.();
      },
      o,
    ),
  );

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
            chooseLayer(i);
            a.selectLayer(i);
          },
          {
            class: "name",
            "aria-pressed": String(i === currentLayer()),
            title: t("Double-click to rename"),
          },
        );
        const rename = () => {
          const field = h("input", { type: "text", value: l.name, maxlength: NAME_LIMITS.layer });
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
    far: number,
    help?: string,
    blocked = fromColours,
  ) => {
    const [min, max] = PART_LIMITS[`layer.${key}`];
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
      share(t("Raise"), "lift", 1, undefined, () => fromColours() ?? single()),
      share(t("Strength"), "strength", 2),
      share(t("Fine detail"), "detail", 2, undefined, () => fromColours() ?? single()),
      share(
        t("Roundness"),
        "round",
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
                : d().bend > 0
                  ? t("Bent objects are not split and have no pieces of their own.")
                  : changedByHand(d())
                    ? t("The filament is changed for the whole print at once.")
                    : undefined,
          help: t(
            "It is printed separately, in another colour if you like, and sits in a pocket. That gives two colours without a printer that changes them.",
          ),
        },
      ),
      rows.filament(t("Filament"), {
        id: "layer-filament",
        all: () => d().filaments,
        none: { label: t("as the picture says"), icon: () => icon("picture"), colours: () => [] },
        get: () => own("filament"),
        put: (filament) => {
          put({ filament });
        },
        blocked: () => {
          const { style, layers } = d();
          if (style === "bands") return t("The filament is changed for the whole print at once.");
          if (style !== "one" && style !== "lithophane") return undefined;
          const i = currentLayer();
          return hasPockets(d()) && isApart(layers[i], i)
            ? undefined
            : t(
                "Here all is in one filament: only a layer that is a piece of its own can have another.",
              );
        },
      }),
    ),
    group(
      "shape",
      t("Shape"),
      true,
      h("div", { class: "buttons" }, worded("depthmap", t("Use a depth map…"), a.openDepth)),
      depthFrom(
        ["ai", t("AI")],
        {
          when: () => !d().map && d().given === "no",
          blocked: fromColours,
          help: t(
            "The AI guesses how near everything is. Brightness makes light places high. With nothing you start from a flat plate.",
          ),
        },
        a.askDepth,
      ),
      depthFrom(["map", t("Map")], { when: () => d().map !== null, blocked: fromColours }),
      depthFrom(["depthmap", t("Depth map")], {
        when: () => !d().map && d().given === "file",
        blocked: fromColours,
      }),
      depthFrom(["house", t("3D model")], {
        when: () => !d().map && d().given === "model",
        blocked: fromColours,
      }),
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
      sets(
        "invert",
        rows.onOff(
          t("Turn inside out"),
          () => d().invert,
          (invert) => {
            set({ invert });
          },
          { blocked: fromColours },
        ),
      ),
      h("div", { class: "buttons" }, worded("restore", t("Undo all sculpting"), a.clearEdits)),
    ),
  );
}

function removeLayer(index: number, a: Actions): void {
  const w = work();
  const labels = w.labels.map((l) => (l === index ? 0 : l > index ? l - 1 : l));
  chooseLayer(0);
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
  chooseLayer(index);
  change({
    labels,
    design: { ...w.design, layers: [...w.design.layers, plainLayer(name)] },
  });
  return index;
}

/** What only this program knows of a filament, made anew with the list. */
const further = new Map<number, HTMLElement>();
function moreOf(i: number): HTMLElement[] {
  const before = further.get(i);
  if (before) rows.forget(before);
  const [min, max] = PART_LIMITS["filament.distance"];
  const all = h(
    "div",
    {},
    rows.number(
      t("Hides below"),
      () => d().filaments[i]?.distance ?? 1,
      (distance) => {
        const filaments = d().filaments.map((f, k) => (k === i ? { ...f, distance } : f));
        set({ filaments }, `distance ${i}`);
      },
      { min, max, far: 10, step: 0.1, unit: "mm" },
    ),
  );
  further.set(i, all);
  rows.sync(all);
  return [all];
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
  const mine = filamentList({
    id: "filament",
    label: t("Filaments in the printer"),
    icons: { icon },
    t,
    ...filamentsDo,
    say: a.say,
    most: MOST_FILAMENTS,
    more: moreOf,
    // The slider follows by itself.
    form: () => "",
  });
  const filaments = rows.follows(mine.element, mine.sync);
  const is = (...styles: Design["style"][]) => styles.includes(d().style);
  const changing = () => {
    const f = d().filaments[d().bodyFilament];
    return is("one") && isChanging(f);
  };
  /** Why the layers cannot have colours of their own. */
  const noOrder = () =>
    d().ball
      ? t("Colours that come from the order of the layers do not work on a ball.")
      : standing(d())
        ? t("Colours that come from the order of the layers do not work in an upright print.")
        : undefined;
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
          {
            class: "wish",
            style: `background:${c}`,
            "aria-label": t("Colour {0}", i + 1),
            disabled: d().ball,
          },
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
          if (style === s.style) {
            // Nothing changes here, but it holds for the next picture now.
            chooseNext({ nextStyle: style });
            return;
          }
          const thick = thicknessIn(style, s);
          // Each click is a step of its own, however quickly they follow.
          set({ style, nextStyle: style, ...thick }, "");
          if (style !== "lithophane" && s.style !== "lithophane") return;
          const said: [string, number][] = [
            [t("Thickness of the base"), thick.base],
            [t("Depth of the relief"), thick.depth],
          ];
          a.say(said.map(([name, v]) => `${name}: ${exactly(v)}`).join(" · "));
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
      const marks = d().marks.map((m) =>
        m.filament < filaments.length ? m : { ...m, filament: -1 },
      );
      const byHand = !d().autoBands && d().style === "bands";
      set(
        {
          ...{ filaments, bodyFilament: 0, frameFilament: -1, standFilament: -1, layers, marks },
          ...{ bands: [], autoBands: true },
        },
        "",
      );
      a.say(
        byHand
          ? t("Your own filament changes were replaced. Undo brings them back.")
          : t("Done. Undo brings your design back."),
      );
    },
  );
  const bands = h("div", { class: "bands" });
  let bandsMade = "";
  rows.follows(bands, () => {
    bands.hidden = !(is("bands") && !d().autoBands);
    // A field stays in use while its number changes.
    const key = String(d().bands.length);
    if (bands.hidden || key === bandsMade) return;
    bandsMade = key;
    rows.forget(bands);
    const put = (next: Design["bands"]) => {
      // One more or less is a step of its own.
      const tag = next.length === d().bands.length ? "bands" : "";
      set({ bands: [...next].sort((x, y) => x.from - y.from) }, tag);
    };
    /** Between which layers a change can be: it stays between its neighbours. */
    const room = (i: number): [number, number] => {
      const all = d().bands;
      const least = (all[i - 1]?.from ?? 0) + 2;
      return [least, Math.max(least, all[i + 1]?.from ?? LAST_LAYER)];
    };
    bands.replaceChildren(
      ...d().bands.map((b, i) => {
        const which = filamentChoice({
          id: `band-filament${i}`,
          label: t("Filament"),
          t,
          all: () => d().filaments,
          none: undefined,
          get: () => d().bands[i]?.filament ?? b.filament,
          put: (filament) => {
            put(d().bands.map((o, k) => (k === i ? { ...o, filament } : o)));
          },
          narrow: true,
        });
        const { element: from, show } = typed({
          t,
          id: `band${i}`,
          text: () => String((d().bands[i]?.from ?? 0) + 1),
          read: readNumber,
          moved: (n) => {
            const [least, most] = room(i);
            if (n < least) return t("At least {0}.", least);
            return n > most ? t("At most {0}.", most) : undefined;
          },
          put: (n) => {
            const v = clamp(Math.round(n), ...room(i)) - 1;
            put(d().bands.map((o, k) => (k === i ? { ...o, from: v } : o)));
          },
        });
        from.setAttribute("aria-label", t("From layer"));
        from.disabled = i === 0;
        show();
        const above = h("p", { class: "used" });
        const tell = () => {
          const layers = layersIn(d().base + d().depth, d());
          const beyond = (d().bands[i]?.from ?? 0) >= layers;
          above.textContent = beyond ? t("The object has about {0} layers.", layers) : "";
        };
        return h(
          "div",
          { class: "band" },
          h("span", {}, t("From layer")),
          rows.follows(from, () => {
            show();
            tell();
          }),
          rows.follows(which.element, which.sync),
          button(
            icon("remove"),
            () => {
              put(tidyBands(d().bands.filter((_, k) => k !== i)));
            },
            { class: "square", "aria-label": t("Take this change out"), disabled: i === 0 },
          ),
          above,
        );
      }),
      button(
        t("Add a change"),
        () => {
          const { from = 0, filament = 0 } = d().bands.at(-1) ?? {};
          const next = { filament: (filament + 1) % d().filaments.length, from: from + 4 };
          put([...d().bands, { ...next, from: Math.min(next.from, LAST_LAYER - 1) }]);
        },
        d().bands.length < MOST_CHANGES
          ? {}
          : { disabled: true, title: t("At most {0}.", MOST_CHANGES) },
      ),
    );
  });
  return h(
    "div",
    {},
    cards,
    about,
    group(
      "my-filaments",
      t("Filaments in the printer"),
      true,
      sets(
        "material",
        rows.material(
          () => d().material,
          (material) => {
            set({ material, nextMaterial: material });
          },
        ),
      ),
      presets,
      filaments,
      h("div", { class: "buttons" }, button(t("Test card"), a.testCard), hides.mark),
      hides.more,
    ),
    group(
      "how-it-is-made",
      t("How it is made"),
      true,
      setting("colours", t("At most this many colours"), 1, {
        count: true,
        when: () => is("areas", "bands", "layers", "nozzle"),
        far: 24,
        // Of single or melted filaments there are only so many.
        used: () => {
          const most = is("areas") ? d().filaments.length : is("nozzle") ? MOST_MIXTURES : Infinity;
          return d().colours > most ? String(most) : undefined;
        },
      }),
      setting("dots", t("Distance of the dots"), 0.1, {
        far: 8,
        length: unit,
        when: () => is("areas"),
        used: () => {
          if (d().dots === 0 || !isOpen()) return undefined;
          const real = dotsOf(d(), work().picture.width);
          return real > d().dots + 0.005 ? exactly(real) : undefined;
        },
        help: t(
          "As in a newspaper: dots of one filament on another make the tones between them. 0 is plain areas; 2.5 mm suits most pictures.",
        ),
      }),
      setting("smallest", t("Leave out specks"), 0.1, {
        far: 5,
        length: unit,
        when: () => is("areas", "bands", "layers", "nozzle"),
        blocked: () =>
          is("areas") && d().dots > 0 ? t("In dots there are no specks to leave out.") : undefined,
      }),
      setting("skin", t("Thickness of the colours"), 0.1, {
        when: () => is("areas", "nozzle"),
        far: 3,
        length: unit,
      }),
      setting("stack", t("Thin layers for a colour"), 1, {
        count: true,
        when: () => is("layers"),
        used: () => (stackOf(d()) < d().stack ? String(stackOf(d())) : undefined),
      }),
      sets(
        "follow",
        iconRow(
          t("Heights"),
          [
            ["picture", "picture", t("from the colours")],
            ["relief", "contours", t("from the relief")],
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
      ),
      sets(
        "change",
        iconRow(
          t("Who changes the filament"),
          [
            ["printer", "printed", t("the printer")],
            ["hand", "person", t("I do")],
          ],
          () => d().change,
          (by) => {
            set({ change: by, nextChange: by });
          },
          { when: () => is("bands"), blocked: noOrder },
        ),
      ),
      sets(
        "autoBands",
        rows.onOff(
          t("Find the best changes"),
          () => d().autoBands,
          (autoBands) => {
            set({ autoBands, ...(!autoBands && lastBands.length > 0 && { bands: lastBands }) });
          },
          { when: () => is("bands") },
        ),
      ),
      bands,
      sets(
        "bodyFilament",
        rows.filament(t("Filament of the base"), {
          id: "base-filament",
          all: () => d().filaments,
          none: undefined,
          get: () => d().bodyFilament,
          put: (bodyFilament) => {
            set({ bodyFilament });
          },
          when: () => !is("bands"),
        }),
      ),
      wish,
      setting("cutOff", t("Cut off before the print"), 0.05, {
        when: changing,
        blocked: () => (d().ball ? noOrder() : undefined),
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

/** The filament of a part that usually has that of the base. */
function ownFilament(part: "frame" | "stand", label: string, when: () => boolean): HTMLElement {
  const key = `${part}Filament` as const;
  return rows.filament(label, {
    id: `${part}-filament`,
    all: () => d().filaments,
    none: {
      label: t("as the base"),
      icon: () => icon("plate"),
      colours: () => {
        const f = d().filaments[d().bodyFilament];
        // Painted, it has the colours of the bands.
        return d().style === "bands" ? [] : isChanging(f) ? f.cycle : [f.colour];
      },
    },
    get: () => d()[key],
    put: (filament) => {
      set({ [key]: filament });
    },
    when,
    blocked: () =>
      changedByHand(d()) ? t("The filament is changed for the whole print at once.") : undefined,
  });
}

export function objectPanel(a: MarkActions): HTMLElement {
  const plain = () => !d().ball;
  const flat = () => d().bend === 0 && plain();
  /** A map has to be the whole world for a ball. */
  const partial = () => {
    const { map, ball } = d();
    return map && !ball && !wrapsBall(map) ? t("Choose the ball in the map for this.") : undefined;
  };
  return h(
    "div",
    {},
    group(
      "size",
      t("Size"),
      true,
      // First, as it decides about nearly all that follows.
      sets(
        "ball",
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
              width: clamp(width * by, ...LIMITS.width),
              depth: clamp(depth / by, ...LIMITS.depth),
            });
          },
          {
            blocked: partial,
            help: t(
              "A ball is printed as two halves. It suits pictures twice as wide as high that show all of a planet or moon.",
            ),
          },
        ),
      ),
      sets(
        "width",
        rows.number(
          t("Diameter"),
          () => d().width / Math.PI,
          (v) => {
            set({ width: v * Math.PI }, "width");
          },
          { min: 20, max: 900, far: 300, step: 1, digits: 1, length: unit, when: () => d().ball },
        ),
      ),
      setting("width", t("Width"), 1, { far: 600, digits: 1, length: unit, when: plain }),
      rows.number(
        t("Height"),
        () => (isOpen() ? highOf(d(), work().picture) : 100),
        (v) => {
          const w = (v * work().picture.width) / work().picture.height;
          set({ width: clamp(w, ...LIMITS.width) }, "height");
        },
        {
          min: LIMITS.width[0],
          max: LIMITS.width[1],
          far: 600,
          step: 1,
          digits: 1,
          length: unit,
          when: plain,
        },
      ),
      setting("base", t("Thickness of the base"), 0.1, {
        far: 8,
        length: unit,
        when: () => plain() || d().style === "lithophane",
      }),
      ...depthRows(),
    ),
    rows.shownWhen(
      group(
        "outline",
        t("Outline"),
        true,
        sets(
          "shape",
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
        ),
        setting("corner", t("Corner radius"), 1, {
          when: () => plain() && d().shape === "rounded",
          far: 60,
          length: unit,
          used: () => {
            if (!isOpen()) return undefined;
            const { width, height } = work().picture;
            const most = (d().width * Math.min(1, height / width)) / 2;
            return d().corner > most ? length(most) : undefined;
          },
        }),
        sets(
          "frame",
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
        ),
        setting("frameWidth", t("Width of the frame"), 0.5, {
          when: () => plain() && d().frame !== "none",
          far: 30,
          length: unit,
        }),
        setting("frameHeight", t("Height of the frame"), 0.5, {
          when: () => plain() && d().frame !== "none",
          far: 30,
          length: unit,
        }),
        sets(
          "frameFilament",
          ownFilament("frame", t("Filament of the frame"), () => plain() && d().frame !== "none"),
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
        sets(
          "hang",
          iconRow(
            t("To hang it"),
            [
              ["none", "none", t("None")],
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
      ),
      setting("magnetWidth", t("Magnet, across"), 0.1, {
        when: () => flat() && d().hang === "magnets",
        length: unit,
      }),
      setting("magnetDepth", t("Magnet, thick"), 0.1, {
        when: () => flat() && d().hang === "magnets",
        length: unit,
      }),
      sets(
        "stand",
        rows.onOff(
          t("Print a stand"),
          () => d().stand,
          (stand) => {
            set({ stand });
          },
          { when: () => flat() || d().ball },
        ),
      ),
      sets(
        "standFilament",
        ownFilament("stand", t("Filament of the stand"), () => (flat() || d().ball) && d().stand),
      ),
    ),
    marksGroup(a),
  );
}

/** How far apart the points of the printed surface really are, in mm. */
let finest = 0;
export const rememberStep = (step: number): void => {
  finest = step;
};

export function printPanel(
  grams: HTMLElement,
  leading: (says: () => string) => { element: HTMLElement; sync: () => void },
): HTMLElement {
  // It says which printer all this is for, and leads to it in the menu.
  const which = leading(() => {
    const { printer, bedWidth, bedDepth } = bed();
    return printer || sizes([bedWidth, bedDepth]);
  });
  const toPrinter = rows.row(t("Printer"), rows.follows(which.element, which.sync));
  const flat = () => d().bend === 0 && !d().ball;
  const whole = () => {
    if (!isOpen()) return undefined;
    return inOnePiece(d(), highOf(d(), work().picture))
      ? `${t("The print is in one piece.")}${d().split === "fit" ? ` ${t("Choose “{0}” above for tiles.", t("As many as I say"))}` : ""}`
      : undefined;
  };
  // A lithophane is too thin for joints, and light would show them.
  const thick = () => flat() && d().style !== "lithophane";
  return h(
    "div",
    {},
    grams,
    group(
      "printer",
      t("Printer"),
      true,
      toPrinter,
      setting("layer", t("Layer height"), 0.01, { far: 0.32, unit: "mm" }),
      setting("first", t("First layer"), 0.01, { far: 0.4, unit: "mm" }),
      setting("fineness", t("Finest detail"), 0.05, {
        used: () => {
          return finest > d().fineness + 0.005 ? exactly(finest) : undefined;
        },
        far: 1,
        length: unit,
        help: t("Smaller values make larger files. Finer than half the nozzle is of no use."),
      }),
      sets(
        "tower",
        rows.onOff(
          t("Room for a prime tower"),
          () => d().tower,
          (tower) => {
            set({ tower });
          },
          {
            when: () => needsTower(d()),
            help: t("Slicers put one on the bed when colours change. It gets a strip at the back."),
          },
        ),
      ),
    ),
    group(
      "plates",
      t("Print bed"),
      true,
      rows.shownWhen(
        h("p", { class: "help" }, t("Bent objects are not split and have no pieces of their own.")),
        () => d().bend !== 0 && !d().ball,
      ),
      rows.shownWhen(
        h("p", { class: "help" }, t("The halves lie on their flat sides.")),
        () => d().ball,
      ),
      sets(
        "split",
        iconRow(
          t("Split into tiles"),
          [
            ["fit", "split-fit", t("Only if too large")],
            ["own", "split-own", t("As many as I say")],
            ["none", "split-none", t("Never")],
          ],
          () => d().split,
          (split) => {
            set({ split });
          },
          { when: () => flat() },
        ),
      ),
      setting("across", t("Tiles side by side"), 1, {
        count: true,
        far: 8,
        when: () => flat() && d().split === "own",
      }),
      setting("down", t("Tiles below each other"), 1, {
        count: true,
        far: 8,
        when: () => flat() && d().split === "own",
      }),
      sets(
        "joint",
        iconRow(
          t("Joints"),
          [
            ["keys", "joint-keys", t("Keys, hidden in the back")],
            ["click", "joint-click", t("Tabs that click in")],
            ["pins", "joint-pins", t("Holes for bits of filament")],
            ["puzzle", "joint-puzzle", t("Puzzle pieces")],
            ["none", "joint-none", t("None, just glue")],
          ],
          () => d().joint,
          (joint) => {
            set({ joint });
          },
          { when: () => thick() && d().split !== "none", blocked: whole },
        ),
      ),
      sets(
        "tray",
        rows.onOff(
          t("Tray for the puzzle"),
          () => d().tray,
          (tray) => {
            set({ tray });
          },
          {
            when: () => thick() && d().split !== "none" && d().joint === "puzzle",
            blocked: whole,
          },
        ),
      ),
      sets(
        "halves",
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
      ),
      setting("play", t("Clearance"), 0.01, {
        when: () => thick() || (d().ball && d().style !== "lithophane" && d().halves === "pins"),
        // Pieces of their own need it, too.
        blocked: () => (d().ball || hasPockets(d()) ? undefined : whole()),
        length: unit,
        help: t("Also around layers that are pieces of their own."),
      }),
      sets(
        "hideSeams",
        rows.onOff(
          t("Seams keep off my layers"),
          () => d().hideSeams,
          (hideSeams) => {
            set({ hideSeams });
          },
          { when: () => flat() && d().split !== "none", blocked: whole },
        ),
      ),
      setting("copies", t("Copies"), 1, { count: true, far: 12 }),
      sets(
        "apart",
        rows.onOff(
          t("Every part on a print bed of its own"),
          () => d().apart,
          (apart) => {
            set({ apart });
          },
        ),
      ),
      sets(
        "upright",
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
    ),
  );
}

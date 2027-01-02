// What to do at the printer, as a page to print or keep beside it.
import { sizes } from "./units.ts";
import { credits } from "./map.ts";
import { changedByHand, standing, type Design } from "../engine/design.ts";
import { EXTRAS, outerSize, PARTS } from "../engine/build.ts";
import { changesOf } from "../engine/files.ts";
import { changesAlong, layersIn, topOf } from "../engine/paint.ts";
import { h } from "../kit/ui/dom.ts";
import { language, t } from "./lang.ts";
import type { Print } from "./worker.ts";
import { takenBy } from "../engine/amounts.ts";
import { materialOf, type Estimate } from "../kit/print/estimate.ts";
import { ledNote } from "../kit/print/film.ts";
import { changesText, takenText } from "../kit/ui/filament.ts";

const STYLE = `body{font:15px/1.5 system-ui,sans-serif;max-width:820px;margin:32px auto;padding:0 20px;color:#22252a}
h1{margin:0 0 4px}h2{margin:28px 0 8px;font-size:18px}img{max-width:100%;max-height:300px;border-radius:8px}
table{border-collapse:collapse}td,th{border:1px solid #d9d4cb;padding:4px 10px;text-align:start}
i.s{display:inline-block;width:1em;height:1em;border-radius:3px;border:1px solid #888;vertical-align:-2px;margin-inline-end:6px}
pre{background:#f4f2ee;padding:10px;border-radius:6px;overflow:auto}li{margin:4px 0}`;

const mm = (v: number) => String(Math.round(v * 100) / 100);

/** Rounded as the sum is, but nothing is said to take none. */
export const gramsSaid = ({ weight }: Estimate): string => `≈ ${Math.max(1, Math.round(weight))} g`;

/** How tiles with these joints are put together. */
const JOINING: Readonly<Record<Design["joint"], () => string>> = {
  keys: () =>
    t(
      "Lay the tiles face down on something flat and press the keys of each into the gaps of the next, from above.",
    ),
  click: () =>
    t(
      "Lay the tiles face down on something flat. Push the tiles of each row together until the tabs click, then the rows.",
    ),
  pins: () =>
    t("Cut 1.75 mm filament into bits of 15 mm and put them into the holes in the edges."),
  puzzle: () => t("Put the pieces together on something flat, or in their tray."),
  none: () => t("Lay the tiles face down on something flat."),
};

/** The words on a part's name are the engine's; the page's language comes in here. */
export function pieceName(name: string): string {
  const part = Object.values(PARTS).find((p) => name === p || name.startsWith(`${p} `));
  return part ? t(part) + name.slice(part.length) : name;
}

export function instructions(
  name: string,
  s: Design,
  print: Print,
  picture: string,
  price: number,
  /** Whether the printer changes the filament by itself. */
  several: boolean,
): string {
  const { built, layout, bands } = print;
  const stops = changesOf(s, built, bands);
  const taken = takenBy(built, s, s.copies, layout.plates, stops);
  const swatch = (colour: string) => h("i", { class: "s", style: `background:${colour}` });
  const table = (head: string[], rows: (string | Node)[][]) =>
    h(
      "table",
      {},
      h("tr", {}, ...head.map((x) => h("th", {}, x))),
      ...rows.map((r) => h("tr", {}, ...r.map((x) => h("td", {}, x)))),
    );
  const part = (title: string, ...inside: (HTMLElement | undefined)[]) => [
    h("h2", {}, title),
    ...inside.filter((x) => x !== undefined),
  ];
  const list = (...items: string[]) => h("ul", {}, ...items.map((i) => h("li", {}, i)));

  const thin = s.style === "layers" || s.style === "bands";
  const tips = [
    t("Layer height {0} mm, first layer {1} mm.", mm(s.layer), mm(s.first)),
    s.style === "lithophane"
      ? t("Infill 100 %, at least 6 walls: gaps inside show in the light.")
      : t("Infill 15 % is enough, with 3 walls and 5 solid layers on top."),
    ...(thin
      ? [
          t(
            "Infill 100 % where the colours are: the thin layers count on what lies below them. No ironing.",
          ),
        ]
      : []),
    ...(standing(s)
      ? [t("Add a brim: it stands on a narrow edge.")]
      : [t("No supports. It lies on its back.")]),
    ...(s.style === "one"
      ? [t("A variable layer height makes gentle slopes smoother.")]
      : [t("Keep the layer height the same all the way: the colours depend on it.")]),
  ];
  const own = (i: number) => built.slots[i];
  // Whoever changes the spool from bed to bed has to know which one each needs.
  const sorted = s.oneFilament && s.style !== "nozzle" && built.slots.length > 1;
  const filamentsOn = (plate: number) => {
    const things = layout.items.filter((p) => p.plate === plate).map((p) => p.thing);
    const slots = new Set(things.flatMap((i) => built.pieces[i].parts.map((x) => x.slot)));
    return h("span", {}, ...[...slots].flatMap((i) => [swatch(own(i).colour), `${own(i).name} `]));
  };
  // Where the layers cross the relief, a band is at no height of the print.
  const changes = (s.ball || standing(s) ? [] : bands)
    .slice(1)
    .map((b, i) => [
      String(b.from + 1),
      `${mm(topOf(b.from - 1, s))} mm`,
      s.filaments[bands[i].filament].name,
      h("span", {}, swatch(s.filaments[b.filament].colour), s.filaments[b.filament].name),
    ]);
  const mixing = built.slots.some((x) => x.shares);
  /** How much of a mixture, or of a plain one, is this filament. */
  const shareOf = ({ shares, filament }: (typeof built.slots)[number], k: number) =>
    shares ? (shares[k] ?? 0) : k === filament ? 1 : 0;
  const joint = built.tiles?.joint;
  const tile = new RegExp(`^${PARTS.relief} (\\d+)-(\\d+)$`);
  const tiles = built.pieces.filter((p) => !p.layer && tile.test(p.name));
  const grid = tiles.map((p) => (tile.exec(p.name) ?? []).slice(1).map(Number));
  const rows = Math.max(0, ...grid.map(([r]) => r));
  const cols = Math.max(0, ...grid.map(([, c]) => c));

  // As its pieces stand on the bed, without what is only for them.
  const tallest = Math.max(
    ...built.pieces.filter((p) => p.layer || !EXTRAS.includes(p.name)).map((p) => p.size[2]),
  );

  const main = h(
    "body",
    {},
    h("h1", {}, name),
    h("p", {}, sizes(outerSize(built, s))),
    h("img", { src: picture, alt: "" }),
    ...(s.style === "lithophane" ? [h("p", {}, t(...ledNote(materialOf(s.material))))] : []),
    ...part(t("Settings of the slicer"), list(...tips)),
    ...part(
      t("Filaments"),
      table(
        [t("No."), t("Filament"), "", ""],
        stops.slots.map((x, i) => [
          String(i + 1),
          h("span", {}, swatch(x.colour), x.name),
          gramsSaid(taken.slots[i]),
          `≈ ${Math.ceil(taken.slots[i].metres)} m`,
        ]),
      ),
      h("p", {}, takenText(taken.all, price, t)),
      h("p", {}, changesText(print.changes, several && !changedByHand(s), t)),
    ),
    ...(changes.length > 0
      ? part(
          t("Changes of the filament"),
          table([t("Before layer"), t("Height"), t("Take out"), t("Put in")], changes),
          h(
            "p",
            {},
            changedByHand(s)
              ? t(
                  "Start with {0}. In the slicer, add a pause or a filament change at each of these layers. The 3MF holds them for PrusaSlicer.",
                  s.filaments[bands[0].filament].name,
                )
              : t(
                  "They are in the 3MF: every band is a body with its own filament. Only check that each has the right one.",
                ),
          ),
        )
      : []),
    ...(changesAlong(s)
      ? part(
          t("The changing filament"),
          list(
            t("Find the place on the spool where the first colour begins."),
            t("Cut off {0} m from there.", mm(s.cutOff)),
            t("Print nothing else before, and the skirt as short as you can."),
            t("Use solid infill (100 %): that is what the colours are worked out with."),
          ),
        )
      : []),
    ...(mixing
      ? part(
          t("Mixtures"),
          table(
            [t("Tool"), t("Colour"), ...s.filaments.map((f) => f.name)],
            built.slots.map((x, i) => [
              `T${i}`,
              h("span", {}, swatch(x.colour), x.name),
              ...s.filaments.map((_, k) => `${Math.round(shareOf(x, k) * 100)} %`),
            ]),
          ),
          h("p", {}, t("For Marlin with a mixing extruder, put this into the start G-code:")),
          h(
            "pre",
            {},
            built.slots
              .map((x, i) =>
                [
                  ...s.filaments.map((_, k) => `M163 S${k} P${shareOf(x, k).toFixed(3)}`),
                  `M164 S${i}`,
                ].join("\n"),
              )
              .join("\n"),
          ),
        )
      : []),
    ...part(
      t("Print bed"),
      table(
        [t("No."), t("Parts"), ...(sorted ? [t("Filament")] : [])],
        Array.from({ length: layout.plates }, (_, n) => [
          String(n + 1),
          layout.items
            .filter((p) => p.plate === n)
            .map((p) => pieceName(built.pieces[p.thing].name))
            .join(", "),
          ...(sorted ? [filamentsOn(n)] : []),
        ]),
      ),
    ),
    ...(tiles.length > 1
      ? part(
          t("Putting it together"),
          h(
            "p",
            {},
            built.tiles?.numbered
              ? t(
                  "This is how the tiles lie, seen from the front. The number is on the back of each; the arrow points up.",
                )
              : t(
                  "This is how the tiles lie, seen from the front. They have no numbers: mark each one when it comes off its plate.",
                ),
          ),
          table(
            ["", ...Array.from({ length: cols }, (_, c) => String(c + 1))],
            Array.from({ length: rows }, (_, r) => [
              String(r + 1),
              ...Array.from({ length: cols }, (_, c) => `${r + 1}-${c + 1}`),
            ]),
          ),
          list(
            JOINING[joint ?? "none"](),
            ...(joint === "puzzle" ? [] : [t("A little glue in the seams holds it for good.")]),
          ),
        )
      : []),
    ...(s.ball
      ? part(
          t("Putting it together"),
          list(
            ...(s.style === "lithophane" || s.halves === "none"
              ? []
              : [
                  t(
                    "Put the pins, or bits of 1.75 mm filament, into the holes of one half and set the other half on them. It fits in one way only.",
                  ),
                ]),
            t("A little glue in the seams holds it for good."),
          ),
        )
      : []),
    ...(own(0) && built.pieces.some((p) => p.layer)
      ? [h("p", {}, t("Glue the layers that are pieces of their own into their pockets."))]
      : []),
    h("p", {}, t("The object has about {0} layers.", layersIn(tallest, s))),
    // Whoever shows a map has to say whose data it is.
    ...(s.map ? [h("p", {}, t("Map"), ": ", credits())] : []),
  );
  const dir = document.documentElement.dir;
  const page = h(
    "html",
    { lang: language, dir },
    h("head", {}, h("meta", { charset: "utf-8" }), h("title", {}, name), h("style", {}, STYLE)),
    main,
  );
  return `<!doctype html>\n${page.outerHTML}`;
}

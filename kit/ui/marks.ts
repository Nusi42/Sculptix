// A picture or text on an object: whether it stands out or is cut in, and in which filament;
// the same two rows in every program.
import type { PictureOptions } from "../print/picture.ts";
import type { Choice } from "./controls.ts";
import { button, h } from "./dom.ts";
import type { Say } from "./filament.ts";
import { filamentChoice, type FilamentChoice } from "./filaments.ts";
import { openFile } from "./files.ts";
import { draw } from "./icons.ts";
import { keptPicture } from "./pictures.ts";
import type { RowOptions, Rows } from "./rows.ts";

export type Look = "raised" | "engraved";

/** What a picture can be turned into, in words. */
export const convertWords = (t: Say): Record<PictureOptions["convert"], string> => ({
  shape: t("Shape: dark parts"),
  edges: t("Lines: where it changes"),
  dots: t("Dots: larger where darker"),
  steps: t("Relief: deeper where darker"),
  colours: t("Colours: a part for each"),
});

/** What a picture on an object is, as far as these rows set it. */
export interface PictureChoice extends Pick<PictureOptions, "convert" | "colours" | "invert"> {
  /** Its `data:` address; empty for none. */
  picture: string;
}

export interface PictureRows {
  rows: Rows;
  t: Say;
  /** Asked every time, so that it may be another one of several. */
  get: () => PictureChoice;
  put: (to: Partial<PictureChoice>) => void;
  /** Runs what may fail, and tells it. */
  act: (work: () => Promise<void>) => void;
  /** The longer side of a picture that is kept, in pixels. */
  side: number;
  colours: { min: number; max: number };
  /** How many filaments there are for its colours. */
  filaments: () => number;
  /** Where a program lets the colours come from the picture itself, too. */
  colourFrom?: {
    get: () => PictureOptions["colourFrom"];
    put: (to: PictureOptions["colourFrom"]) => void;
  };
}

/** The rows of a picture, by name, so that a program can count them or put its own between. */
export interface PictureRowsMade {
  picture: HTMLElement;
  convert: HTMLElement;
  colourFrom?: HTMLElement;
  colours: HTMLElement;
  invert: HTMLElement;
}

/** A picture to choose and to take away, and what it is turned into. */
export function pictureRows(o: PictureRows): PictureRowsMade {
  const { rows, t, get, put, colourFrom } = o;
  const there = () => get().picture !== "";
  const split = () => there() && get().convert === "colours";
  const pick = button(t("Choose a picture…"), () => {
    o.act(async () => {
      const file = await openFile("image/*,.svg");
      if (file) put({ picture: await keptPicture(file, o.side) });
    });
  });
  const shown = h("img", { alt: t("Picture") });
  const remove = button(t("Remove"), () => {
    put({ picture: "" });
    // It goes away itself, and the keyboard would be nowhere. A program may take all rows away.
    if (pick.checkVisibility()) pick.focus();
  });
  return {
    picture: rows.follows(h("div", { class: "picked-picture" }, pick, shown, remove), () => {
      const { picture } = get();
      shown.hidden = remove.hidden = picture === "";
      if (picture === "") shown.removeAttribute("src");
      else if (shown.getAttribute("src") !== picture) shown.src = picture;
    }),
    convert: rows.list(
      t("Turn it into"),
      () => Object.entries(convertWords(t)) as [PictureOptions["convert"], string][],
      () => get().convert,
      (convert) => {
        put({ convert });
      },
      { when: there },
    ),
    ...(colourFrom && {
      colourFrom: rows.list<PictureOptions["colourFrom"]>(
        t("Colours come from"),
        () => [
          ["filaments", t("My filaments")],
          ["picture", t("The picture itself")],
        ],
        colourFrom.get,
        colourFrom.put,
        { when: split },
      ),
    }),
    colours: rows.number(
      t("At most this many colours"),
      () => get().colours,
      (colours) => {
        put({ colours });
      },
      {
        ...o.colours,
        step: 1,
        count: true,
        when: split,
        used: () => {
          const most = colourFrom?.get() === "picture" ? Infinity : o.filaments();
          return most < get().colours ? String(most) : undefined;
        },
      },
    ),
    invert: rows.onOff(
      t("Swap dark and light"),
      () => get().invert,
      (invert) => {
        put({ invert });
      },
      { when: () => there() && !split() },
    ),
  };
}

export interface MarkLook<More extends string> {
  rows: Rows;
  t: Say;
  /** The field for the first filament has this id with `-0` behind it. */
  id: string;
  /** All there is to choose from, as for `filamentChoice`. */
  all: FilamentChoice["all"];
  /** "As the pot", with an icon and its colour: -1 in `filament`. */
  object: NonNullable<FilamentChoice["none"]>;
  get: () => { look: Look | More; filament: number };
  put: (to: { look: Look | More } | { filament: number }) => void;
  /** Further looks of the program, with their pictures; `why` tells why one cannot be chosen now. */
  more: readonly (Choice<More> & { inside: Node })[];
  /** Why it cannot stand out now, if it cannot: what lies on the bed has no room for that. */
  raised?: { why: () => string | undefined };
  /** Why its filament cannot be chosen, if there is a reason of the program's own. */
  blocked: () => string | undefined;
  /** `when` is for both rows, the others for the look alone. */
  row: Pick<RowOptions, "when" | "blocked" | "help">;
}

/** Two rows: how it stands out, and its filament. Engraved in a filament of its own is flush. */
export function markLook<More extends string = never>(o: MarkLook<More>): HTMLElement[] {
  const { rows, t, get, put } = o;
  const choice = filamentChoice({
    id: o.id,
    label: t("Filament"),
    t,
    all: o.all,
    none: o.object,
    get: () => get().filament,
    put: (filament) => {
      put({ filament });
    },
    narrow: false,
  });
  const looks = rows.choice<Look | More>(
    t("Look"),
    [
      {
        value: "raised",
        label: t("Raised"),
        inside: draw({ d: "M2 17h20", fill: "M7 8h10v9H7Z" }),
        ...o.raised,
      },
      {
        value: "engraved",
        label: t("Engraved"),
        inside: draw({ d: "M2 8h5v8h10V8h5" }),
      },
      ...o.more,
    ],
    () => get().look,
    (look) => {
      put({ look });
    },
    o.row,
  );
  // What fills the cut up to the surface is neither raised nor engraved any more.
  const word = looks.querySelector(".word");
  const cut = looks.querySelector('input[value="engraved"]');
  rows.follows(looks, () => {
    const { look, filament } = get();
    const name = look === "engraved" && filament >= 0 ? t("Flush") : t("Engraved");
    cut?.setAttribute("aria-label", name);
    cut?.closest("label")?.setAttribute("title", name);
    if (word && look === "engraved") word.textContent = name;
  });
  return [
    looks,
    rows.row(t("Filament"), rows.follows(choice.element, choice.sync), {
      ...(o.row.when && { when: o.row.when }),
      blocked: () =>
        o.blocked() ??
        (o.all().length < 2 && !(get().filament >= 0)
          ? t("Add a second filament first.")
          : undefined),
    }),
  ];
}

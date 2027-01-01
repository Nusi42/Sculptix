// A picture or text on an object: whether it stands out or is cut in, and in which filament;
// the same two rows in every program.
import type { PictureOptions } from "../print/picture.ts";
import type { Say } from "./filament.ts";
import { filamentChoice, type FilamentChoice } from "./filaments.ts";
import { draw } from "./icons.ts";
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
  /** Further looks of the program, with their pictures. */
  more: readonly { value: More; label: string; inside: Node }[];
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

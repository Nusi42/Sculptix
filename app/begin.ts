// What new work begins with; what a file lacks is in engine/design.ts and stays as it was.
import { DEFAULTS, holder, type Design } from "../engine/design.ts";
import { guessedDistance } from "../kit/print/film.ts";
import { plain, type Filament } from "../engine/filaments.ts";
import { filamentActions } from "../kit/ui/filaments.ts";
import { same } from "../kit/work/saved.ts";
import { t } from "./lang.ts";
import { change, complete, design, mine } from "./state.ts";

/** The filaments of a first visit: pictures are made of them, and the light one is the base. */
export const usualFilaments = (): Filament[] => [
  plain(t("Stone"), "#cfc8bb", 4),
  plain(t("Black"), "#161616", 0.6),
  plain(t("Terracotta"), "#c4622d", 1.8),
  plain(t("Leaf green"), "#5a9136", 1.7),
  plain(t("Sky blue"), "#86b1dc", 3),
  plain(t("White"), "#f4f4f0", 5),
];

/** What is said once all filaments of this design are others: changes of one's own are gone with them. */
export const replacedSaid = ({ style, autoBands, bands }: Design): string =>
  style === "bands" && !autoBands && bands.length > 0
    ? t("Your own filament changes were replaced. Undo brings them back.")
    : t("Done. Undo brings your design back.");

type Way = Pick<Design, "style" | "change" | "material">;
/** How a picture is printed until somebody chooses, and who changes the filament if it is painted. */
export const usualWay = (): Way => ({
  ...(mine.several
    ? ({ style: "areas", change: "printer" } as const)
    : ({ style: "one", change: "hand" } as const)),
  material: "petg",
});

/** What somebody has chosen for the next picture, too. */
export const choiceOf = ({ nextStyle, nextChange, nextMaterial }: Design) => ({
  ...{ nextStyle, nextChange, nextMaterial },
});
/** Notes such a choice where nothing else changes, which is no step to undo. */
export function chooseNext(choice: Partial<ReturnType<typeof choiceOf>>): void {
  const s = design();
  const next = { ...s, ...choice };
  if (!same(choiceOf(next), choiceOf(s))) complete({ design: next });
}
/** How the next picture is printed: what somebody chose stays, all else is as usual by now. */
export function nextWay(now: Design): Way {
  const usual = usualWay();
  return {
    style: now.nextStyle || usual.style,
    change: now.nextChange || usual.change,
    material: now.nextMaterial || usual.material,
  };
}

export const usualDesign = (): Design => ({
  ...DEFAULTS,
  filaments: usualFilaments(),
  ...usualWay(),
});

/** What the list of filaments does, and the button that puts everything into one. */
export const filamentsDo = filamentActions({
  holder,
  now: design,
  put: (next, tag, usual) => {
    // With the usual ones it is printed in the same way as before.
    change({ design: usual ? { ...next, style: design().style } : next }, tag);
  },
  usual: usualFilaments,
  made: (colour) => plain("", colour),
  changed: (f, to) =>
    to.colour !== undefined && !("cycle" in to)
      ? { ...f, distance: guessedDistance(f.colour, f.finish) }
      : f,
});

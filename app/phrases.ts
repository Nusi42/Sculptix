// What the page says in more than one place.
import type { Design } from "../engine/design.ts";
import { materialOf } from "../kit/print/estimate.ts";
import { ledNote } from "../kit/print/film.ts";
import { t } from "./lang.ts";

/** Which light may be behind or in a lithophane of this material. */
export const ledSays = (s: Pick<Design, "material">): string =>
  t(...ledNote(materialOf(s.material)));
/** Why the settings of the relief do nothing where its heights are those of the colours. */
export const fromColoursSays = (): string =>
  t("In this way of printing the heights come from the picture's colours, not from the relief.");
/** Why nothing can have a filament of its own where somebody changes it by hand. */
export const allAtOnceSays = (): string =>
  t("The filament is changed for the whole print at once.");

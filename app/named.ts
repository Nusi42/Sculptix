// Filaments without a name go by their number, in the page's language.
import type { Design } from "../engine/design.ts";
import type { Filament } from "../engine/filaments.ts";
import { t } from "./lang.ts";

export const nameOf = (f: Filament, i: number): string => f.name || t("Filament {0}", i + 1);

/** The design as it is built and told of: every filament has a name. */
export const named = (s: Design): Design => ({
  ...s,
  filaments: s.filaments.map((f, i) => ({ ...f, name: nameOf(f, i) })),
});

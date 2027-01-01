// What new work begins with; what a file lacks is in engine/design.ts and stays as it was.
import { DEFAULTS, type Design } from "../engine/design.ts";
import { plain, type Filament } from "../engine/filaments.ts";
import { keep, kept, keptJson } from "../kit/work/store.ts";
import { t } from "./lang.ts";
import { mine } from "./state.ts";

/** The filaments of a first visit: pictures are made of them, and the light one is the base. */
export const usualFilaments = (): Filament[] => [
  plain(t("Stone"), "#cfc8bb", 4),
  plain(t("Black"), "#161616", 0.6),
  plain(t("Terracotta"), "#c4622d", 1.8),
  plain(t("Leaf green"), "#5a9136", 1.7),
  plain(t("Sky blue"), "#86b1dc", 3),
  plain(t("White"), "#f4f4f0", 5),
];

/** How a picture is printed until somebody chooses, and who changes the filament if it is painted. */
export const usualWay = (): Pick<Design, "style" | "change"> =>
  mine.several ? { style: "areas", change: "printer" } : { style: "one", change: "hand" };

const BEGAN = "Sculptix.began";
/** How the next picture is printed: what somebody chose stays, what was usual is asked anew. */
export function nextWay({ style, change, map }: Design): Pick<Design, "style" | "change"> {
  const usual = usualWay();
  const before = keptJson(BEGAN) as Partial<typeof usual> | null | undefined;
  return {
    style: map || style === (before?.style ?? "one") ? usual.style : style,
    change: change === (before?.change ?? "printer") ? usual.change : change,
  };
}
/** Remembers what was usual when work began, also for the next visit. */
export const rememberWay = (): void => {
  keep(BEGAN, JSON.stringify(usualWay()));
};

const USUAL_MATERIAL = "petg";
const MATERIAL = "Sculptix.material";
/** Also holds where the browser keeps nothing. */
let material = kept(MATERIAL);
/** Somebody has chosen what the filaments are made of. */
export const chooseMaterial = (chosen: Design["material"]): void => {
  material = chosen;
  keep(MATERIAL, chosen);
};
/** That of the next work: a choice stays, but what only a file brought along does not. */
export const nextMaterial = (now: Design): Design["material"] =>
  now.material === material ? now.material : USUAL_MATERIAL;

export const usualDesign = (): Design => ({
  ...DEFAULTS,
  filaments: usualFilaments(),
  material: USUAL_MATERIAL,
  ...usualWay(),
});

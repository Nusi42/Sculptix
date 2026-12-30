// The page's language. Texts are written in English in the code and go through
// `t`, which puts another language's words in their place: t("Layer {0}", n).
import { pageLanguage, type Words } from "../kit/ui/words.ts";

export const { language, t, changeLanguage } = pageLanguage(
  "Sculptix.language",
  import.meta.glob<Words>("./lang/*.json", { eager: true, import: "default" }),
);

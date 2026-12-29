// The page's language. Texts are written in English in the code and go through
// `t`, which puts another language's words in their place: t("Layer {0}", n).
import * as kit from "../kit/ui/lang.ts";

export { LANGUAGES } from "../kit/ui/lang.ts";

/** What the choice is stored under in the browser. */
const KEY = "Sculptix.language";

const files = import.meta.glob<Record<string, string>>("./lang/*.json", {
  eager: true,
  import: "default",
});

export const language = kit.languageOf(KEY);
export const t = kit.translator(language, files[`./lang/${language}.json`] ?? {});

export const setDirection = (): void => {
  kit.setDirection(language);
};
/** Keeps the choice and starts the page again in it; the work is kept anyway. */
export const changeLanguage = (to: string): void => {
  kit.changeLanguage(KEY, to);
};

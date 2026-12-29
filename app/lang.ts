// The page's language. Texts are written in English in the code and go through
// `t`, which puts another language's words in their place: t("Layer {0}", n).
import * as kit from "../kit/ui/lang.ts";

export { LANGUAGES } from "../kit/ui/lang.ts";

/** What the choice is stored under in the browser. */
const KEY = "Sculptix.language";

type Words = Record<string, string>;
const own = import.meta.glob<Words>("./lang/*.json", { eager: true, import: "default" });
/** What the kit says itself, and the words that every program has. */
const common = import.meta.glob<Words>("../kit/words/*.json", { eager: true, import: "default" });

export const language = kit.languageOf(KEY);
export const t = kit.translator(language, {
  ...common[`../kit/words/${language}.json`],
  ...own[`./lang/${language}.json`],
});

export const setDirection = (): void => {
  kit.setDirection(language);
};
/** Keeps the choice and starts the page again in it; the work is kept anyway. */
export const changeLanguage = (to: string): void => {
  kit.changeLanguage(KEY, to);
};

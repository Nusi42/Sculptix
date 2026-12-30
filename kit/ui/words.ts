/// <reference types="vite/client" />
// The language of a page that Vite builds, with its words and those every page has.
import * as lang from "./lang.ts";

export type Words = Readonly<Record<string, string>>;

const common = import.meta.glob<Words>("../words/*.json", { eager: true, import: "default" });

/**
 * `storedAs` is the name the choice is kept under in the browser; `own` are the page's words:
 *
 *     import.meta.glob<Words>("./lang/*.json", { eager: true, import: "default" })
 */
export function pageLanguage(storedAs: string, own: Readonly<Record<string, Words>>) {
  const language = lang.languageOf(storedAs);
  const words: Words = {
    ...common[`../words/${language}.json`],
    ...own[`./lang/${language}.json`],
  };
  return {
    language,
    words,
    /** Puts the text in the page's language: `t("Layer {0}", n)`. */
    t: lang.translator(language, words),
    /** Keeps the choice and starts the page again in it; the work has to be kept by then. */
    changeLanguage: (to: string): void => {
      lang.changeLanguage(storedAs, to);
    },
  };
}

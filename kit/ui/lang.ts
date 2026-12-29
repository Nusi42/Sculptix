// The languages of a page. Its code is written in English, and the English text
// is the key of its translation. The app hands in its words and the name its
// choice is stored under: all apps of one website share the browser's storage.

/** Each language by its own name. */
export const LANGUAGES = [
  ["en", "English"],
  ["id", "Bahasa Indonesia"],
  ["cs", "Čeština"],
  ["de", "Deutsch"],
  ["es", "Español"],
  ["fr", "Français"],
  ["it", "Italiano"],
  ["nl", "Nederlands"],
  ["pl", "Polski"],
  ["pt", "Português"],
  ["sv", "Svenska"],
  ["vi", "Tiếng Việt"],
  ["tr", "Türkçe"],
  ["ru", "Русский"],
  ["uk", "Українська"],
  ["ar", "العربية"],
  ["ur", "اردو"],
  ["hi", "हिन्दी"],
  ["bn", "বাংলা"],
  ["zh-Hans", "简体中文"],
  ["zh-Hant", "繁體中文"],
  ["ja", "日本語"],
  ["ko", "한국어"],
] as const;
export type Language = (typeof LANGUAGES)[number][0];

const RIGHT_TO_LEFT = new Set<string>(["ar", "ur"]);
/** Marks every text that can be translated, so that a test finds those that cannot. */
export const PSEUDO = "test";

/** The first of the browser's languages there is. */
export function languageFor(wanted: readonly string[]): Language {
  for (const tag of wanted) {
    const lower = tag.toLowerCase();
    if (/^zh\b/.test(lower)) return /hant|tw|hk|mo/.test(lower) ? "zh-Hant" : "zh-Hans";
    const found = LANGUAGES.find(([code]) => code === lower.split("-")[0]);
    if (found) return found[0];
  }
  return "en";
}

/** The language chosen before, or the browser's. */
export function languageOf(storedAs: string): string {
  let chosen: string | null = null;
  try {
    chosen = localStorage.getItem(storedAs);
  } catch {
    // Without storage the browser's language it is.
  }
  return chosen !== null && (chosen === PSEUDO || LANGUAGES.some(([code]) => code === chosen))
    ? chosen
    : languageFor(navigator.languages);
}

/** Looks texts up and puts the values in their places: `t("{0} parts", 3)`. */
export function translator(language: string, words: Readonly<Record<string, string>>) {
  return (text: string, ...values: (string | number)[]): string => {
    const own = language === PSEUDO ? `⟦${text}⟧` : (words[text] ?? text);
    return own.replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)] ?? ""));
  };
}

/** Tells the browser the page's language and the direction to read in. */
export function setDirection(language: string): void {
  const root = document.documentElement;
  root.lang = language === PSEUDO ? "en" : language;
  root.dir = RIGHT_TO_LEFT.has(language) ? "rtl" : "ltr";
}

/** Keeps the choice and starts the page again in it. The app must have kept the work. */
export function changeLanguage(storedAs: string, to: string): void {
  try {
    localStorage.setItem(storedAs, to);
  } catch {
    // Without storage the work would be lost, so all stays as it is.
    return;
  }
  location.reload();
}

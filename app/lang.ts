// The page's language. Texts are written in English in the code and go through
// `t`, which puts another language's words in their place: t("Layer {0}", n).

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
const KEY = "Sculptix.language";
/** Marks every text that goes through `t`, so that a test finds those that do not. */
const PSEUDO = "test";

const files = import.meta.glob<Record<string, string>>("./lang/*.json", {
  eager: true,
  import: "default",
});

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

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

const chosen = stored();
export const language: string =
  chosen === PSEUDO || LANGUAGES.some(([code]) => code === chosen)
    ? (chosen ?? "en")
    : languageFor(navigator.languages);

const words = files[`./lang/${language}.json`] ?? {};

/** The text in the page's language, with the values in their places. */
export function t(text: string, ...values: (string | number)[]): string {
  const own = language === PSEUDO ? `⟦${text}⟧` : (words[text] ?? text);
  return own.replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)] ?? ""));
}

/** Sets the direction to read in. */
export function setDirection(): void {
  const root = document.documentElement;
  root.lang = language === PSEUDO ? "en" : language;
  root.dir = RIGHT_TO_LEFT.has(language) ? "rtl" : "ltr";
}

/** Keeps the choice and starts the page again in it; the work is kept anyway. */
export function changeLanguage(to: string): void {
  try {
    localStorage.setItem(KEY, to);
  } catch {
    // Without storage the work would be lost, so all stays as it is.
    return;
  }
  location.reload();
}

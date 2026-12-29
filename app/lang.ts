// The page's language. Everything is written in English in the code; `t` puts
// another language's words in its place where the elements are made (dom.ts).
// A text with values in it is found by its pattern: `{0} parts`.
import { allTexts } from "./texts.ts";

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
/** Marks every text that can be translated, so that a test finds those that cannot. */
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

const words = new Map(
  language === PSEUDO
    ? allTexts().map((text) => [text, `⟦${text}⟧`])
    : Object.entries(files[`./lang/${language}.json`] ?? {}),
);

/** Texts with values, those with the most words of their own first. */
const patterns = [...words]
  .filter(([text]) => text.includes("{0}"))
  .map(([text, to]) => ({
    to,
    own: text.replace(/\{\d\}/g, "").length,
    find: new RegExp(
      `^${text.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d\}/g, "([^]+?)")}$`,
    ),
  }))
  .sort((a, b) => b.own - a.own);

function known(text: string): string | undefined {
  const same = words.get(text);
  if (same !== undefined) return same;
  for (const { find, to } of patterns) {
    const values = find.exec(text)?.slice(1).map(value);
    if (values) return to.replace(/\{(\d)\}/g, (_, i: string) => values[Number(i)] ?? "");
  }
  return undefined;
}

/** A value may be a text, or several with commas between them; each is looked up by itself first. */
function value(text: string): string {
  const parts = text.split(", ").map((part) => known(part));
  if (parts.length > 1 && parts.every((part) => part !== undefined)) return parts.join(", ");
  return known(text) ?? text;
}

/** The text in the page's language; as it is when it has no translation. */
export const t = (text: string): string => (words.size === 0 ? text : (known(text) ?? text));

/** The attributes of an element that people read or hear. */
export const SPOKEN: ReadonlySet<string> = new Set(["aria-label", "title", "alt", "data-word"]);

/** Translates what index.html itself holds, and sets the direction to read in. */
export function translatePage(): void {
  const root = document.documentElement;
  root.lang = language === PSEUDO ? "en" : language;
  root.dir = RIGHT_TO_LEFT.has(language) ? "rtl" : "ltr";
  const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = all.nextNode(); n; n = all.nextNode()) {
    const text = n.textContent?.trim().replace(/\s+/g, " ") ?? "";
    if (text !== "" && n.parentElement?.tagName !== "SCRIPT") n.textContent = t(text);
  }
  for (const e of document.body.querySelectorAll("*"))
    for (const name of SPOKEN) {
      const text = e.getAttribute(name);
      if (text !== null) e.setAttribute(name, t(text));
    }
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

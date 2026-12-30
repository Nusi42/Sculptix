// Buttons that the header of a page has, with their icons and words.
import type { iconSet } from "./icons.ts";
import { h } from "./dom.ts";
import { LANGUAGES } from "./lang.ts";
import { languageEntries, nextTheme, theming, type Theme } from "./page.ts";
import { keep, kept } from "../work/store.ts";

/** The page's own icons, and `t` of its language. */
export interface Dress {
  icons: Pick<ReturnType<typeof iconSet<Record<never, never>>>, "icon" | "does">;
  t: (text: string) => string;
}

/**
 * Goes through the colours: like the system, light, dark. The page follows at once, and
 * the choice is kept under `storedAs`. `shown` runs whenever the colours changed.
 */
export function themeButton(
  { icons: { icon, does }, t }: Dress,
  storedAs: string,
  shown: () => void,
): HTMLButtonElement {
  const names: Record<Theme, string> = {
    auto: t("Colours: like the system"),
    light: t("Colours: light"),
    dark: t("Colours: dark"),
  };
  const before = kept(storedAs);
  let theme: Theme = before === "light" || before === "dark" ? before : "auto";
  const say = () => {
    button.replaceChildren(icon(theme));
    button.title = names[theme];
    button.setAttribute("aria-label", names[theme]);
  };
  const button = does(theme, names[theme], () => {
    theme = nextTheme(theme);
    keep(storedAs, theme);
    follow(theme);
    say();
  });
  const follow = theming(theme, shown);
  return button;
}

/** The list of all languages; `change` gets the one that was chosen. */
export function languageList(
  t: Dress["t"],
  language: string,
  change: (to: string) => void,
): HTMLSelectElement {
  const list = h(
    "select",
    { id: "language", "aria-label": t("Language") },
    ...languageEntries(LANGUAGES),
  );
  list.value = language;
  list.addEventListener("change", () => {
    change(list.value);
  });
  return list;
}

/** Undo and redo; `sync` greys out what there is no step for. */
export function undoButtons(
  { icons: { does }, t }: Dress,
  work: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean },
): { undo: HTMLButtonElement; redo: HTMLButtonElement; sync: () => void } {
  const undo = does("undo", t("Undo"), () => {
    work.undo();
  });
  const redo = does("redo", t("Redo"), () => {
    work.redo();
  });
  return {
    undo,
    redo,
    sync: () => {
      undo.disabled = !work.canUndo;
      redo.disabled = !work.canRedo;
    },
  };
}

// The list of keys, behind "?" and in the menu.
import { button, h } from "./dom.ts";
import { covered, showFromTop } from "./page.ts";

export type Key = readonly [key: string, does: string];

/** Those that every program has; `t` says them in the page's language. */
const common = (t: (text: string) => string): Key[] => [
  ["← → ↑ ↓", t("Turn the view")],
  ["+  −", t("Zoom")],
  ["Shift+1–4", t("Look from")],
  ["Ctrl+O", t("Open")],
  ["Ctrl+S", t("Save")],
  ["Ctrl+Z", t("Undo")],
  ["Ctrl+Y", t("Redo")],
];

/** Keys that do the same share one line, where it is said first. */
export function sharedLines(tables: readonly (readonly Key[])[]) {
  const lines = new Map<string, string[]>();
  return tables.map((rows) =>
    rows.flatMap(([key, does]) => {
      const there = lines.get(does);
      if (there) {
        if (!there.includes(key)) there.push(key);
        return [];
      }
      const keys = [key];
      lines.set(does, keys);
      return [{ keys, does }];
    }),
  );
}

/** `own` are the program's, in one or more columns, their names in the page's language. */
export function keysBox(t: (text: string) => string, own: readonly (readonly Key[])[]) {
  const table = (rows: ReturnType<typeof sharedLines>[number]) =>
    h(
      "table",
      {},
      ...rows.map(({ keys, does }) =>
        h(
          "tr",
          {},
          h("td", {}, ...keys.flatMap((key, i) => [...(i > 0 ? [" "] : []), h("kbd", {}, key)])),
          h("td", {}, does),
        ),
      ),
    );
  const box = h(
    "dialog",
    { id: "keys", "aria-labelledby": "keys-title" },
    h("h2", { id: "keys-title" }, t("Keyboard shortcuts")),
    h("div", { class: "columns" }, ...sharedLines([...own, common(t)]).map(table)),
    button(
      t("Close"),
      () => {
        box.close();
      },
      { class: "main" },
    ),
  );
  document.body.append(box);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "?" || e.defaultPrevented || covered()) return;
    const { target } = e;
    if (target instanceof HTMLInputElement && /^(text|number|search)$/.test(target.type)) return;
    if (target instanceof HTMLTextAreaElement) return;
    showFromTop(box);
  });
  return box;
}

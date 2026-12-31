// The list of keys, behind "?" and in the menu.
import { button, h } from "./dom.ts";
import { covered } from "./page.ts";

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

/** `own` are the program's, in one or more columns, their names in the page's language. */
export function keysBox(t: (text: string) => string, own: readonly (readonly Key[])[]) {
  const table = (rows: readonly Key[]) =>
    h(
      "table",
      {},
      ...rows.map(([key, does]) => h("tr", {}, h("td", {}, h("kbd", {}, key)), h("td", {}, does))),
    );
  const box = h(
    "dialog",
    { id: "keys", "aria-labelledby": "keys-title" },
    h("h2", { id: "keys-title" }, t("Keyboard shortcuts")),
    h("div", { class: "columns" }, ...own.map(table), table(common(t))),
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
    box.showModal();
  });
  return box;
}

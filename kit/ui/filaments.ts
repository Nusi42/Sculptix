// The list of the user's filaments, each with its colour and a name: the same in every
// program. It holds no filaments: the app hands in what there is and hears what is wanted.
import { colourField } from "./controls.ts";
import { button, h } from "./dom.ts";
import type { Say } from "./filament.ts";
import type { iconSet } from "./icons.ts";

export interface FilamentList {
  /** The field with the colour of the first has this id with `-0` behind it. */
  id: string;
  label: string;
  icons: Pick<ReturnType<typeof iconSet<Record<never, never>>>, "icon">;
  t: Say;
  /** What there is now. One without a name is called by its number. */
  all: () => readonly { name: string; colour: string }[];
  change: (i: number, to: { name?: string; colour?: string }) => void;
  add: () => void;
  /** What refers to the later ones by number has to move, see `afterRemoval`. */
  remove: (i: number) => void;
  least: number;
  most: number;
  /**
   * What else the program knows of a filament, opened by a button; it is made anew
   * whenever `form` says something else. Undefined where there is nothing.
   */
  more: ((i: number) => readonly HTMLElement[]) | undefined;
  form: (i: number) => string;
  /** The colours of one that changes them along the spool; else it has the one that is picked. */
  cycle: (i: number) => readonly string[];
}

/** The number of a filament once another is gone; `instead` if it was that one. */
export const afterRemoval = (n: number, gone: number, instead: number): number =>
  n === gone ? instead : n > gone ? n - 1 : n;

export function filamentList(o: FilamentList) {
  const { t } = o;
  const list = h("ol", { class: "filament-list" });
  const add = button(
    t("Add a filament"),
    () => {
      o.add();
      sync();
      list.querySelector<HTMLInputElement>("li:last-child .filament-name")?.focus();
    },
    { id: o.id },
  );
  const element = h("div", { class: "filaments", role: "group", "aria-label": o.label }, list, add);
  /** Those whose further settings are open. */
  let open = new Set<number>();
  let made = "";
  let shows: (() => void)[] = [];

  const row = (i: number): HTMLElement => {
    const usual = t("Filament {0}", i + 1);
    const now = () => o.all()[i] ?? { name: "", colour: "" };
    const called = () => now().name || usual;
    const name = h("input", {
      type: "text",
      class: "filament-name",
      maxlength: 60,
      placeholder: usual,
      "aria-label": t("Name"),
    });
    name.addEventListener("change", () => {
      o.change(i, { name: name.value.trim() });
    });
    const cycle = o.cycle(i);
    const colour = colourField({
      id: `${o.id}-${i}`,
      names: () => ({
        pick: t("Colour of {0}", called()),
        text: t("{0} as hex, RGB or CMYK", called()),
      }),
      now: () => now().colour,
      none: undefined,
      put: (to) => {
        o.change(i, { colour: to });
      },
    });
    const rest = h("div", { class: "filament-more", hidden: !open.has(i) });
    const more =
      o.more &&
      button(
        o.icons.icon("menu"),
        () => {
          if (!open.delete(i)) open.add(i);
          rest.hidden = !open.has(i);
          more?.setAttribute("aria-expanded", String(open.has(i)));
        },
        { class: "square", "aria-expanded": String(open.has(i)) },
      );
    const remove = button(
      o.icons.icon("remove"),
      () => {
        // The later ones move up, and so does what is open.
        open = new Set([...open].filter((n) => n !== i).map((n) => afterRemoval(n, i, -1)));
        o.remove(i);
        sync();
        (list.children[Math.min(i, list.children.length - 1)] ?? element)
          .querySelector("button")
          ?.focus();
      },
      { class: "square" },
    );
    const first =
      cycle.length > 1
        ? h("i", { class: "cycle", style: `background:linear-gradient(90deg,${cycle.join()})` })
        : colour.picker;
    const item = h(
      "li",
      { role: "group" },
      h(
        "div",
        { class: "filament-head" },
        first,
        name,
        ...(more ? [more] : cycle.length > 1 ? [] : [colour.text]),
        remove,
      ),
    );
    if (o.more) {
      if (cycle.length <= 1) rest.append(colour.text);
      rest.append(...o.more(i));
      item.append(rest);
    }
    shows.push(() => {
      if (document.activeElement !== name) name.value = now().name;
      colour.show();
      item.setAttribute("aria-label", called());
      for (const [b, says] of [
        [more, t("More about {0}", called())],
        [remove, t("Delete {0}", called())],
      ] as const) {
        b?.setAttribute("aria-label", says);
        b?.setAttribute("title", says);
      }
      remove.disabled = o.all().length <= o.least;
    });
    return item;
  };

  /** Shows what there is now. What is being typed stays. */
  const sync = () => {
    const all = o.all();
    const form = JSON.stringify(all.map((_, i) => [o.cycle(i), o.more ? o.form(i) : ""]));
    if (form !== made) {
      made = form;
      shows = [];
      list.replaceChildren(...all.map((_, i) => row(i)));
    }
    for (const show of shows) show();
    add.disabled = all.length >= o.most;
  };
  sync();
  return { element, sync };
}

// The list of the user's filaments, each with its colour and a name: the same in every
// program, and the choice of one of them by its colour. It holds no filaments: the app hands
// in what there is and hears what is wanted.
import { addedColour, FINISHES, SPOOL_LIMITS, type Finish, type Spool } from "../print/colour.ts";
import { begun, inOne, removed, type Filament, type Holder } from "../work/filaments.ts";
import { colourField, number } from "./controls.ts";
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
  /** Puts one with this colour behind the others. */
  added: (colour: string) => void;
  /** What refers to the later ones by number has to move, see `afterRemoval`. */
  remove: (i: number) => void;
  /**
   * In place of that for the only one: puts in the usual list, `usualFilaments`, for the page's
   * colours of now, with the object in the first of them, as one step to undo.
   */
  usual: () => void;
  /** Says something to the user, already in the page's language. */
  say: (text: string) => void;
  most: number;
  /**
   * What else the program knows of a filament, opened by a button; it is made anew
   * whenever `form` says something else. Undefined where there is nothing.
   */
  more: ((i: number) => readonly HTMLElement[]) | undefined;
  form: (i: number) => string;
  /**
   * For filaments that change their colour along the spool: what they have, and what is
   * wanted. `colour` is the first of them. Undefined where every one has one colour.
   */
  turns:
    { of: (i: number) => Omit<Spool, "colour">; put: (i: number, to: Turns) => void } | undefined;
  /** What the surface of each is like. Undefined where the program shows no difference. */
  finishes: { of: (i: number) => Finish; put: (i: number, to: Finish) => void } | undefined;
}
export type Turns =
  | { cycle: string[]; colour: string }
  | { metres: number }
  | { cycle: string[]; colour: string; metres: number };

/** Spools to begin with, as they are sold. */
const SPOOLS = [
  {
    name: "Rainbow",
    cycle: ["#e03a3e", "#f58220", "#fdd017", "#4cb648", "#1f7fd1", "#7a3fa0"],
    metres: 4,
  },
  { name: "Sunset", cycle: ["#2c1e5c", "#a8326e", "#f2683c", "#fbc55b"], metres: 6 },
  { name: "Ocean", cycle: ["#0b2545", "#13708a", "#4fb7b3", "#d9efe4"], metres: 6 },
  { name: "Forest", cycle: ["#23391f", "#5b7d3a", "#b4b765", "#7a5a3a"], metres: 6 },
] as const;
/** The number of a filament once another is gone; `instead` if it was that one. */
export const afterRemoval = (n: number, gone: number, instead: number): number =>
  n === gone ? instead : n > gone ? n - 1 : n;

/**
 * What `filamentList` does to a design, each as the step of undo it is: spread it into the
 * options of the list. `toOne` is for the button "One filament".
 */
export function filamentActions<D, F extends Filament>(o: {
  holder: Holder<D, F>;
  now: () => D;
  /**
   * One step, or a part of the last one with the same `tag`. `untouched` is true for the usual
   * list, which then goes on following the page, and else undefined.
   */
  put: (d: D, tag: string, untouched?: true) => void;
  /** The usual list for the page's colours of now. */
  usual: () => readonly F[];
  /** A new one of this colour. */
  made: (colour: string) => F;
  /** What else follows when one is changed to this, such as a guess from its colour. */
  changed?: (f: F, to: Partial<Filament>) => F;
}) {
  const { holder, now, put, usual, made } = o;
  const all = () => holder.list(now());
  const listed = (list: readonly F[], tag: string) => {
    put(
      holder.put(now(), list, (use) => use),
      tag,
    );
  };
  const change = (i: number, to: Partial<Filament>) => {
    listed(
      all().map((f, k) => {
        if (k !== i) return f;
        const next = { ...f, ...to };
        return o.changed?.(next, to) ?? next;
      }),
      `filament ${i} ${Object.keys(to).join()}`,
    );
  };
  const of = (i: number) => all()[i] ?? made("#ffffff");
  return {
    all,
    change,
    added: (colour: string) => {
      listed([...all(), made(colour)], "");
    },
    remove: (i: number) => {
      put(removed(holder, now(), i), "");
    },
    usual: () => {
      put(begun(holder, now(), usual()), "", true);
    },
    turns: { of, put: change },
    finishes: {
      of: (i: number) => of(i).finish,
      put: (i: number, finish: Finish) => {
        change(i, { finish });
      },
    },
    toOne: () => {
      put(inOne(holder, now()), "");
    },
  };
}

export function filamentList(o: FilamentList) {
  const { t } = o;
  const list = h("ol", { class: "filament-list" });
  const add = button(
    t("Add a filament"),
    () => {
      o.added(addedColour(o.all().map((f) => f.colour)));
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

  const cycleOf = (i: number) => o.turns?.of(i).cycle ?? [];

  /** The colours along a spool, one after the other, and how long each is. */
  const inTurn = (i: number, called: () => string, turns: NonNullable<FilamentList["turns"]>) => {
    const { of, put } = turns;
    const cycle = cycleOf(i);
    const changes = cycle.length > 1;
    const set = (to: readonly string[]) => {
      put(i, { cycle: to.length > 1 ? [...to] : [], colour: to[0] ?? "" });
      sync();
    };
    const steps = cycle.map((_, k) => {
      const colour = colourField({
        t,
        id: `${o.id}-${i}-turn-${k}`,
        names: () => {
          const pick = t("Colour {0} of {1}", k + 1, called());
          return { pick, text: t("{0} as hex, RGB or CMYK", pick) };
        },
        now: () => of(i).cycle[k] ?? "",
        none: undefined,
        put: (to) => {
          set(of(i).cycle.map((c, n) => (n === k ? to : c)));
        },
      });
      shows.push(colour.show);
      const says = t("Take this colour out");
      const out = button(
        o.icons.icon("remove"),
        () => {
          set(of(i).cycle.filter((_, n) => n !== k));
        },
        { class: "square", "aria-label": says, title: says },
      );
      return h("li", {}, colour.element(), out);
    });
    const add = button(changes ? t("Add a colour") : t("It changes its colour…"), () => {
      const { cycle: now } = of(i);
      set(now.length > 1 ? [...now, "#ffffff"] : [o.all()[i]?.colour ?? "", "#1f7fd1"]);
    });
    add.disabled = cycle.length >= SPOOL_LIMITS.colours;
    const buttons = h("div", { class: "buttons" }, add);
    const ready = h(
      "div",
      { class: "buttons spools", role: "group", "aria-label": t("Ready spools") },
      ...SPOOLS.map(({ name, cycle: colours, metres }) => {
        const pick = button(t(name), () => {
          put(i, { cycle: [...colours], colour: colours[0], metres });
          sync();
        });
        pick.prepend(h("i", { class: "spool", style: `background:${look(colours)}` }));
        return pick;
      }),
    );
    if (!changes) return [buttons, ready];
    const label = t("Length of a colour");
    const id = `${o.id}-${i}-metres`;
    const long = number({
      t,
      id,
      label,
      min: SPOOL_LIMITS.metres[0],
      max: SPOOL_LIMITS.metres[1],
      far: 20,
      step: 0.05,
      unit: () => "m",
      get: () => of(i).metres,
      put: (metres) => {
        put(i, { metres });
        sync();
      },
    });
    shows.push(long.show);
    return [
      h("ol", { class: "in-turn" }, ...steps),
      buttons,
      h(
        "div",
        { class: "row" },
        h("div", { class: "name" }, h("label", { for: id }, label)),
        long.element,
      ),
      ready,
    ];
  };

  /** What its surface is like. */
  const finish = (i: number, { of, put }: NonNullable<FilamentList["finishes"]>) => {
    const words: Record<Finish, string> = {
      matt: t("Matt"),
      glossy: t("Slightly glossy"),
      silk: t("Silk"),
      translucent: t("Translucent"),
    };
    const id = `${o.id}-${i}-finish`;
    const select = h("select", { id }, ...FINISHES.map((f) => h("option", { value: f }, words[f])));
    select.addEventListener("change", () => {
      put(i, select.value as Finish);
      sync();
    });
    shows.push(() => (select.value = of(i)));
    const name = h("div", { class: "name" }, h("label", { for: id }, t("Finish")));
    return h("div", { class: "row" }, name, select);
  };

  const row = (i: number): HTMLElement => {
    const usual = t("Filament {0}", i + 1);
    const now = () => o.all()[i] ?? { name: "", colour: "" };
    const called = () => now().name || usual;
    const name = h("input", {
      type: "text",
      class: "filament-name",
      maxlength: SPOOL_LIMITS.name,
      placeholder: usual,
      "aria-label": t("Name"),
    });
    name.addEventListener("change", () => {
      o.change(i, { name: name.value.trim() });
    });
    const changes = cycleOf(i).length > 1;
    const colour = colourField({
      t,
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
      (o.more ?? o.turns ?? o.finishes) &&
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
        if (o.all().length > 1) o.remove(i);
        else {
          o.usual();
          o.say(t("The usual filaments are back. Undo brings yours back."));
        }
        sync();
        (list.children[Math.min(i, list.children.length - 1)] ?? element)
          .querySelector("button")
          ?.focus();
      },
      { class: "square" },
    );
    const band = h("i", { class: "cycle" });
    const item = h(
      "li",
      { role: "group" },
      h(
        "div",
        { class: "filament-head" },
        changes ? band : colour.picker,
        name,
        more ?? colour.text,
        remove,
      ),
    );
    if (more) {
      if (!changes) rest.append(colour.text);
      if (o.finishes) rest.append(finish(i, o.finishes));
      if (o.turns) rest.append(...inTurn(i, called, o.turns));
      rest.append(...(o.more?.(i) ?? []));
      item.append(rest);
    }
    shows.push(() => {
      if (document.activeElement !== name) name.value = now().name;
      colour.show();
      if (changes) band.style.background = look(cycleOf(i));
      item.setAttribute("aria-label", called());
      for (const [b, says] of [
        [more, t("More about {0}", called())],
        [remove, t("Delete {0}", called())],
      ] as const) {
        b?.setAttribute("aria-label", says);
        b?.setAttribute("title", says);
      }
    });
    return item;
  };

  /** Shows what there is now. What is being typed stays. */
  const sync = () => {
    const all = o.all();
    const form = JSON.stringify(all.map((_, i) => [cycleOf(i).length, o.more ? o.form(i) : ""]));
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

/** What a filament looks like: its colour, or its colours in turn. */
const look = (colours: readonly string[]) =>
  colours.length > 1 ? `linear-gradient(90deg,${colours.join()})` : (colours[0] ?? "");

export interface FilamentChoice {
  /** The field for the first filament has this id with `-0` behind it. */
  id: string;
  label: string;
  t: Say;
  /** What there is now; `cycle` is empty where a filament has one colour. */
  all: () => readonly { name: string; colour: string; cycle: readonly string[] }[];
  /**
   * What can be chosen in place of a filament, as -1: "as the base", say. It has an icon,
   * and the colours it stands for, if there are any to say.
   */
  none: { label: string; icon: () => Node; colours: () => readonly string[] } | undefined;
  get: () => number;
  put: (i: number) => void;
  /** One field with what is chosen, which opens the others below it: for a line with more in it. */
  narrow: boolean;
}

/**
 * Chooses a filament by its colour; the name is for the tooltip and for screen readers.
 * In a row of settings: `rows.row(label, rows.follows(choice.element, choice.sync), …)`.
 */
export function filamentChoice(o: FilamentChoice) {
  const { t, none } = o;
  const group = h("div", { class: "filament-picks", role: "radiogroup", "aria-label": o.label });
  // A browser that cannot open them above the page shows them all.
  const narrow = o.narrow && "popover" in HTMLElement.prototype;
  const field = h("button", { type: "button", class: "filament-face" });
  const element = narrow ? h("span", { class: "filament-pick" }, field, group) : group;
  const least = none ? -1 : 0;

  /** The name of a filament, and how to show it in a field. */
  const at = (i: number) => {
    if (none && i < 0) return { name: none.label, colours: none.colours(), icon: none.icon() };
    const f = o.all()[i];
    return {
      name: (f?.name ?? "") || t("Filament {0}", i + 1),
      colours: f ? (f.cycle.length > 1 ? f.cycle : [f.colour]) : [],
      icon: undefined,
    };
  };
  const fill = (into: HTMLElement, i: number) => {
    const { name, colours, icon } = at(i);
    into.replaceChildren(
      h("i", { style: `background:${look(colours)}` }),
      ...(icon ? [h("b", { class: colours.length > 0 ? "filament-badge" : "" }, icon)] : []),
    );
    return name;
  };

  let fields: { input: HTMLInputElement; face: HTMLElement; label: HTMLElement }[] = [];
  const make = (count: number) => {
    const had = fields.findIndex((f) => f.input === document.activeElement);
    fields = Array.from({ length: count }, (_, n) => {
      const i = n + least;
      const input = h("input", { type: "radio", name: o.id, id: `${o.id}-${i}`, value: String(i) });
      input.addEventListener("change", () => {
        o.put(i);
        sync();
      });
      const face = h("span", { class: "filament-face" });
      return { input, face, label: h("label", {}, input, face) };
    });
    group.replaceChildren(...fields.map((f) => f.label));
    if (had >= 0) fields[Math.min(had, count - 1)]?.input.focus();
  };

  /** Shows what there is now. */
  const sync = () => {
    const count = o.all().length - least;
    if (fields.length !== count) make(count);
    const chosen = o.get();
    fields.forEach(({ input, face, label }, n) => {
      const name = fill(face, n + least);
      input.checked = n + least === chosen;
      input.setAttribute("aria-label", name);
      label.title = name;
    });
    if (!narrow) return;
    const name = fill(field, chosen);
    field.title = name;
    field.setAttribute("aria-label", `${o.label}: ${name}`);
  };

  if (narrow) {
    group.popover = "auto";
    field.popoverTargetElement = group;
    field.setAttribute("aria-haspopup", "true");
    const place = () => {
      const { left, right, top, bottom } = field.getBoundingClientRect();
      const { offsetWidth: wide, offsetHeight: high } = group;
      const rtl = getComputedStyle(field).direction === "rtl";
      const x = Math.min(Math.max(8, rtl ? right - wide : left), innerWidth - wide - 8);
      const below = bottom + 4 + high <= innerHeight;
      group.style.left = `${x}px`;
      group.style.top = `${below ? bottom + 4 : Math.max(8, top - 4 - high)}px`;
    };
    const close = () => {
      group.hidePopover();
    };
    group.addEventListener("toggle", (e) => {
      const open = e.newState === "open";
      field.setAttribute("aria-expanded", String(open));
      if (open) {
        place();
        fields.find((f) => f.input.checked)?.input.focus();
        // It would stay where it is while its button moves away.
        addEventListener("scroll", close, { capture: true, passive: true });
        addEventListener("resize", close);
      } else {
        removeEventListener("scroll", close, { capture: true });
        removeEventListener("resize", close);
      }
    });
    // A click has chosen; the arrow keys go on looking until Enter.
    let pointed = false;
    group.addEventListener("pointerdown", () => (pointed = true));
    group.addEventListener("keydown", (e) => {
      pointed = false;
      if (e.key !== "Enter") return;
      e.preventDefault();
      close();
    });
    group.addEventListener("click", (e) => {
      if (pointed && e.target instanceof HTMLInputElement) close();
    });
    field.setAttribute("aria-expanded", "false");
  }
  sync();
  return { element, sync };
}

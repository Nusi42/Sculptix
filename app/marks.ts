// Texts and pictures of one's own on the object: their settings, and their outlines over the
// view, which can be pulled to another place.
import { groundOf, settled, takesMarks } from "../engine/build.ts";
import { changedByHand, holder, type Design } from "../engine/design.ts";
import {
  depthOf,
  isEmpty,
  MARK_LETTERS,
  MARK_LIMITS,
  MOST_MARKS,
  NEW_MARK,
  onObject,
  placeOfMark,
  type Mark,
} from "../engine/marks.ts";
import type { Art } from "../kit/print/outline.ts";
import { FONTS } from "../kit/print/text.ts";
import { otherObject } from "../kit/ui/controls.ts";
import { button, h } from "../kit/ui/dom.ts";
import { convertWords, markLook } from "../kit/ui/marks.ts";
import { AS_OBJECT, newIn } from "../kit/work/filaments.ts";
import type { NumberRow } from "../kit/ui/rows.ts";
import { group, iconRow, keyed, rows } from "./controls.ts";
import { does, icon } from "./icons.ts";
import { t } from "./lang.ts";
import { design, isOpen, mine, set, work } from "./state.ts";
import { length, unit } from "./units.ts";
import type { View } from "./view.ts";

/** The one whose settings are open. */
let current = 0;
/** What the engine made of each, for the work it was made from. */
let arts: readonly (Art | undefined)[] = [];
export const rememberArts = (all: readonly (Art | undefined)[]): void => {
  arts = all;
};

const marks = (): readonly Mark[] => design().marks;
const now = (): Mark => marks()[current] ?? NEW_MARK;
const put = (part: Partial<Mark>, tag = Object.keys(part).join()): void => {
  const all = marks().map((m, i) => (i === current ? { ...m, ...part } : m));
  set({ marks: all }, `mark ${current} ${tag}`);
};
/** How wide and high the picture is printed, in mm. */
const sizeOf = (s: Design): [number, number] => {
  const { width, height } = work().picture;
  return [s.width, (s.width * height) / width];
};

/** The filament for something new on the front: in that of the relief it would hardly be seen. */
const standingOut = (): number =>
  changedByHand(design()) ? AS_OBJECT : newIn(holder, design(), { several: mine.several });

/** Why nothing can be put on it now. */
const closed = (): string | undefined =>
  takesMarks(design())
    ? undefined
    : design().ball
      ? t("A ball has no flat side for texts and pictures.")
      : t("Light would show texts and pictures in a lithophane.");

export interface MarkActions {
  /** Turns the object so that this side is seen. */
  look: (side: Mark["side"]) => void;
  /** A picture that somebody chooses, as an address that can be kept. */
  picture: (put: (address: string) => void) => void;
}

export function marksGroup(a: MarkActions): HTMLElement {
  const choose = (i: number) => {
    // What was typed for another one, and not understood, goes.
    if (i !== current) otherObject();
    current = i;
  };
  const add = (part: Partial<Mark>) => {
    const all = marks();
    const [, high] = sizeOf(design());
    const size = part.kind === "picture" ? high * 0.4 : Math.min(12, high * 0.1);
    const before = all[current];
    const side = before?.side ?? NEW_MARK.side;
    const filament = side === "front" ? standingOut() : AS_OBJECT;
    choose(all.length);
    set({ marks: [...all, { ...NEW_MARK, side, look: "raised", size, filament, ...part }] }, "");
    a.look(side);
  };
  const list = h("div", { class: "marks" });
  let made = "";
  rows.follows(list, () => {
    current = Math.max(0, Math.min(current, marks().length - 1));
    const key = JSON.stringify([
      current,
      marks().map((m) => [m.side, m.kind, m.text, m.picture.length]),
    ]);
    if (key === made) return;
    made = key;
    list.replaceChildren(
      ...marks().map((m, i) => {
        const name = m.kind === "text" ? m.text.trim().split("\n")[0] || t("Text") : t("Picture");
        const side = m.side === "front" ? t("Front") : t("Back");
        return button(
          h(
            "span",
            {},
            icon(m.side === "front" ? "side-front" : "side-back"),
            m.kind === "picture" && m.picture !== ""
              ? h("img", { src: m.picture, alt: "" })
              : h("span", {}, name),
          ),
          () => {
            choose(i);
            rows.sync(box);
            a.look(m.side);
          },
          { "aria-pressed": String(i === current), "aria-label": `${name}, ${side}`, title: name },
        );
      }),
    );
  });

  const some = () => marks().length > 0;
  const text = h("textarea", { rows: 3, maxlength: MARK_LETTERS, spellcheck: "false" });
  text.addEventListener("input", () => {
    put({ text: text.value });
  });
  const isPicture = () => some() && now().kind === "picture";
  const pick = () => {
    a.picture((picture) => {
      put({ picture }, "");
    });
  };
  const shown = h("img", { alt: t("Picture") });
  const number = (
    key: keyof typeof MARK_LIMITS,
    label: string,
    step: number,
    o: Partial<NumberRow>,
  ) =>
    rows.number(
      label,
      () => now()[key],
      (v) => {
        put({ [key]: v });
      },
      { min: MARK_LIMITS[key][0], max: MARK_LIMITS[key][1], step, when: some, ...o },
    );
  /** What is really used, where it is less than what is set. */
  const less = (set: number, really: number | undefined) =>
    really !== undefined && Math.abs(really - set) > 0.045 ? length(really) : undefined;
  const placed = () => {
    const art = arts[current];
    return art && isOpen() ? placeOfMark(now(), art, ...sizeOf(design())) : undefined;
  };
  const PER_CENT = { times: 100, unit: "%" };
  const box = group(
    "marks",
    t("Texts and pictures"),
    true,
    keyed(
      "add-mark",
      rows.row(
        t("Add"),
        h(
          "div",
          { class: "buttons" },
          does("text", t("Text"), () => {
            add({ kind: "text" });
            text.focus();
          }),
          does("picture", t("Picture"), () => {
            a.picture((picture) => {
              add({ kind: "picture", picture });
            });
          }),
        ),
        {
          blocked: () =>
            closed() ??
            (marks().length >= MOST_MARKS ? t("There are as many as there can be.") : undefined),
          help: t("For a dedication on the back, say, or a signature on the front."),
        },
      ),
    ),
    list,
    iconRow(
      t("Side"),
      [
        ["front", "side-front", t("Front")],
        ["back", "side-back", t("Back")],
      ],
      () => now().side,
      (side) => {
        const m = now();
        const fresh = side === "front" && m.look === "raised" && m.filament < 0;
        put({ side, ...(fresh && { filament: standingOut() }) });
        a.look(side);
      },
      { when: some, blocked: closed },
    ),
    rows.row(
      t("Text"),
      rows.follows(text, () => {
        if (text.value !== now().text) text.value = now().text;
      }),
      { when: () => some() && !isPicture() },
    ),
    rows.list(
      t("Font"),
      () => FONTS.map((f) => [f.value, t(f.label)] as const),
      () => now().font,
      (font) => {
        put({ font });
      },
      { when: () => some() && !isPicture() },
    ),
    rows.shownWhen(
      rows.follows(
        h("div", { class: "own-picture" }, shown, button(t("Another picture…"), pick)),
        () => {
          if (isPicture() && shown.getAttribute("src") !== now().picture) shown.src = now().picture;
        },
      ),
      isPicture,
    ),
    rows.list(
      t("Turn it into"),
      () => Object.entries(convertWords(t)) as [Mark["convert"], string][],
      () => now().convert,
      (convert) => {
        put({ convert });
      },
      { when: isPicture },
    ),
    number("colours", t("At most this many colours"), 1, {
      when: () => isPicture() && now().convert === "colours",
      count: true,
    }),
    rows.onOff(
      t("Swap dark and light"),
      () => now().invert,
      (invert) => {
        put({ invert });
      },
      { when: () => isPicture() && now().convert !== "colours" },
    ),
    ...markLook<never>({
      ...{ rows, t, id: "mark-filament", more: [] },
      all: () => design().filaments,
      object: { label: t("as what it is on"), icon: () => icon("plate"), colours: () => [] },
      get: () => {
        const { side, look, filament } = now();
        return { look: side === "back" ? "engraved" : look, filament };
      },
      put,
      blocked: () =>
        closed() ??
        (changedByHand(design())
          ? t("The filament is changed for the whole print at once.")
          : isPicture() && now().convert === "colours"
            ? t("Each colour has its own filament.")
            : undefined),
      row: {
        when: some,
        blocked: () =>
          closed() ??
          (now().side === "back"
            ? t("The back lies on the print bed, so nothing can stand out of it.")
            : undefined),
      },
    }),
    number("size", t("Size"), 0.5, {
      far: 60,
      length: unit,
      help: t(
        "The height of a capital letter, or of the picture. It gets smaller where there is less room.",
      ),
      used: () => {
        const at = placed();
        return less(now().size, at && at.share * now().size);
      },
    }),
    number("depth", t("Depth"), 0.05, {
      length: unit,
      used: () => {
        const s = design();
        return some() && takesMarks(s)
          ? less(now().depth, depthOf(now(), s.marks, groundOf(settled(s).design)))
          : undefined;
      },
    }),
    number("x", t("To the right"), 1, PER_CENT),
    number("y", t("Up"), 1, PER_CENT),
    number("turn", t("Turn"), 1, { unit: "°" }),
    rows.shownWhen(
      h(
        "div",
        { class: "buttons" },
        does("trash", t("Remove"), () => {
          set({ marks: marks().filter((_, i) => i !== current) }, "");
        }),
      ),
      some,
    ),
  );
  return rows.counted(
    box,
    () => marks().length,
    () => 0,
  );
}

const NS = "http://www.w3.org/2000/svg";
/** Within so much of the middle, as a share, it snaps to it. */
const SNAP = 0.015;

/** The outlines of the marks on the side that is seen; the chosen one is framed. */
export class MarkFrames {
  readonly element = document.createElementNS(NS, "svg");
  private readonly view: View;
  private readonly heights: (x: number, y: number) => number;
  private readonly chosen: () => void;
  /** Whether the object is seen with the settings of its marks. */
  private readonly shown: () => boolean;
  /** Where the one in the hand is, until it is let go. */
  private held: { x: number; y: number } | undefined;

  constructor(o: {
    view: View;
    /** How high the relief is, in mm. */
    heights: (x: number, y: number) => number;
    shown: () => boolean;
    chosen: () => void;
  }) {
    this.view = o.view;
    this.heights = o.heights;
    this.shown = o.shown;
    this.chosen = o.chosen;
    this.element.id = "mark-frames";
    this.element.setAttribute("aria-hidden", "true");
  }

  draw(): void {
    const s = design();
    const side = this.view.fromBelow ? "back" : "front";
    const all =
      isOpen() && this.shown() && takesMarks(s) && s.bend === 0
        ? s.marks.flatMap((m, i) => {
            const art = arts[i];
            return art && m.side === side && !isEmpty(m) ? [{ m, i, art }] : [];
          })
        : [];
    this.element.toggleAttribute("hidden", all.length === 0);
    const have = [...this.element.children];
    while (have.length > all.length) have.pop()?.remove();
    const [wide, high] = all.length > 0 ? sizeOf(s) : [0, 0];
    all.forEach(({ m: kept, i, art }, n) => {
      const m = i === current && this.held ? { ...kept, ...this.held } : kept;
      const place = placeOfMark(m, art, wide, high);
      const x = side === "back" ? wide - place.x : place.x;
      const at = this.view.onPage(side === "back" ? 0 : this.heights(x, place.y));
      const path = (lines: readonly (readonly [number, number])[][]) =>
        lines
          .map(
            (line) =>
              `M${line
                .map(([x, y]) =>
                  at(x, y)
                    .map((v) => v.toFixed(1))
                    .join(" "),
                )
                .join("L")}Z`,
          )
          .join("");
      const { x0, x1, y0, y1 } = art;
      const frame = [
        {
          depth: 1,
          polygons: [
            [
              [x0, y0],
              [x1, y0],
              [x1, y1],
              [x0, y1],
            ] as [number, number][],
          ],
        },
      ];
      let g = have[n] as SVGGElement | undefined;
      if (!g) {
        g = document.createElementNS(NS, "g");
        g.append(document.createElementNS(NS, "path"), document.createElementNS(NS, "path"));
        this.element.append(g);
        this.pulled(g);
      }
      g.dataset.mark = String(i);
      g.classList.toggle("chosen", i === current);
      g.children[0].setAttribute(
        "d",
        path(onObject(m, { ...art, layers: frame }, place, wide)[0].polygons),
      );
      // The letters themselves only while they are moved: then the print does not show them yet.
      g.children[1].setAttribute(
        "d",
        i === current && this.held
          ? onObject(m, art, place, wide)
              .map((l) => path(l.polygons))
              .join("")
          : "",
      );
    });
  }

  private pulled(g: SVGGElement): void {
    let from: { x: number; y: number; mark: Mark; z: number } | undefined;
    const there = (e: PointerEvent, z: number) => this.view.onPlane(e.clientX, e.clientY, z);
    g.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const i = Number(g.dataset.mark);
      if (i !== current) {
        current = i;
        this.chosen();
      }
      const [wide, high] = sizeOf(design());
      const m = now();
      const z = m.side === "back" ? 0 : this.heights(m.x * wide, m.y * high);
      const p = there(e, z);
      if (!p) return;
      e.stopPropagation();
      g.setPointerCapture(e.pointerId);
      from = { ...p, mark: m, z };
    });
    g.addEventListener("pointermove", (e) => {
      const p = from && there(e, from.z);
      if (!from || !p) return;
      const [wide, high] = sizeOf(design());
      const art = arts[current];
      if (!art) return;
      // From where it really is: near an edge that is not where it was set.
      const was = placeOfMark(from.mark, art, wide, high);
      const back = from.mark.side === "back" ? -1 : 1;
      const middle = (v: number) =>
        Math.abs(v - 0.5) < SNAP ? 0.5 : Math.min(1, Math.max(0, Math.round(v * 1000) / 1000));
      this.held = {
        x: middle((was.x + (p.x - from.x) * back) / wide),
        y: middle((was.y + p.y - from.y) / high),
      };
      this.draw();
    });
    const end = (keep: boolean) => () => {
      const { held } = this;
      from = this.held = undefined;
      // Each pull is a step of its own, however soon the next one follows.
      if (held && keep) put(held, "");
      this.draw();
    };
    g.addEventListener("pointerup", end(true));
    g.addEventListener("pointercancel", end(false));
  }
}

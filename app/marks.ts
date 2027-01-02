// Texts and pictures of one's own on the object: their settings, and their outlines over the
// view, which can be pulled to another place.
import { groundOf, settled, standTakesMarks, takesMarks } from "../engine/build.ts";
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
  sideOf,
  type Mark,
  type Written,
} from "../engine/marks.ts";
import type { Vec2 } from "../kit/print/outline.ts";
import { FONTS } from "../kit/print/text.ts";
import { otherObject } from "../kit/ui/controls.ts";
import { button, h } from "../kit/ui/dom.ts";
import { markLook, pictureRows, type MarkLook } from "../kit/ui/marks.ts";
import { AS_OBJECT, newIn } from "../kit/work/filaments.ts";
import { openFile } from "../kit/ui/files.ts";
import { keptPicture } from "../kit/ui/pictures.ts";
import type { NumberRow } from "../kit/ui/rows.ts";
import { group, iconRow, keyed, rows } from "./controls.ts";
import { does, icon } from "./icons.ts";
import { t } from "./lang.ts";
import { design, isOpen, mine, set, work } from "./state.ts";
import { length, unit } from "./units.ts";
import { level, type View } from "./view.ts";

/** The longer side of a picture that is put on, in points. */
const MARK_SIDE = 800;
/** The one whose settings are open. */
let current = 0;
/** What the engine made of each, for the work it was made from. */
let arts: readonly (Written | undefined)[] = [];
export const rememberArts = (all: readonly (Written | undefined)[]): void => {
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
/** The same of the side that a mark lies on. */
const plateOf = (side: Mark["side"]): [number, number] => sideOf(side, ...sizeOf(design()));

/** The filament for something new: on the back that of the object, elsewhere one that is seen. */
const standingOut = (side: Mark["side"]): number => {
  const s = design();
  if (side === "back" || changedByHand(s)) return AS_OBJECT;
  const on = side === "stand" && s.standFilament >= 0 ? [s.standFilament] : [];
  return newIn(holder, s, { several: mine.several, on });
};

/** The facts of a route, along the lower edge of its map. */
export const routeTitle = (text: string, wide: number, high: number): Mark => {
  const size = Math.max(3, Math.min(wide, high) * 0.032);
  const filament = standingOut("front");
  return {
    ...{ ...NEW_MARK, side: "front", look: "level", text, size, filament },
    ...{ x: 0.5, y: (2.6 * size) / high },
  };
};

/** Why nothing can be put on this side now. */
function closed(side = now().side): string | undefined {
  const s = design();
  if (s.ball) return t("A ball has no flat side for texts and pictures.");
  if (side !== "stand")
    return takesMarks(s) ? undefined : t("Light would show texts and pictures in a lithophane.");
  if (standTakesMarks(s)) return undefined;
  return s.bend > 0
    ? t("A bent object stands by itself and has no stand.")
    : t("Switch on “Print a stand” first.");
}
const SIDES = ["front", "back", "stand"] as const;
/** The side for something new: that of the one in use, or the next that takes it. */
const sideForNew = (): Mark["side"] | undefined =>
  [marks()[current]?.side ?? NEW_MARK.side, NEW_MARK.side, ...SIDES].find((one) => !closed(one));

const nameOf = (side: Mark["side"]): string =>
  side === "front" ? t("Front") : side === "back" ? t("Back") : t("Stand");

/** On the slope of a stand all that is raised is level. */
const flat = (look: Mark["look"]): Mark["look"] => (look === "level" ? "raised" : look);
/** One height, whatever the relief does below it. */
const LEVEL: MarkLook<"level">["more"][number] = {
  value: "level",
  label: t("Raised, flat on top"),
  inside: icon("level"),
  why: () =>
    now().side === "back"
      ? t("On the back everything is cut in, so that it stays flat.")
      : now().side === "stand"
        ? t("The front of the stand is flat anyway.")
        : undefined,
};

export interface MarkActions {
  /** Turns the object so that this side is seen. */
  look: (side: Mark["side"]) => void;
  /** Runs what may fail, and tells it. */
  act: (work: () => Promise<void>) => void;
}

export function marksGroup(a: MarkActions): HTMLElement {
  const choose = (i: number) => {
    // What was typed for another one, and not understood, goes.
    if (i !== current) otherObject();
    current = i;
  };
  const add = (part: Partial<Mark>) => {
    const all = marks();
    const side = sideForNew() ?? NEW_MARK.side;
    const [, high] = plateOf(side);
    const size =
      side === "stand"
        ? high * (part.kind === "picture" ? 0.8 : 0.4)
        : part.kind === "picture"
          ? high * 0.4
          : Math.min(12, high * 0.1);
    const filament = standingOut(side);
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
        const side = nameOf(m.side);
        return button(
          h(
            "span",
            {},
            icon(`side-${m.side}`),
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
  const remove = () => {
    set({ marks: marks().filter((_, i) => i !== current) }, "");
    // Its button goes too, and the keyboard would be nowhere.
    const left = list.querySelector<HTMLElement>("[aria-pressed=true]");
    (left ?? box.querySelector<HTMLElement>("[data-key=add-mark] .buttons button"))?.focus();
  };
  const text = h("textarea", { rows: 3, maxlength: MARK_LETTERS, spellcheck: "false" });
  text.addEventListener("input", () => {
    put({ text: text.value });
  });
  const isPicture = () => some() && now().kind === "picture";
  const ofPicture = pictureRows({
    ...{ rows, t, act: a.act, side: MARK_SIDE },
    get: () => (isPicture() ? now() : NEW_MARK),
    put: (part) => {
      // Without its picture nothing is left of it.
      if (part.picture === "") remove();
      else put(part, "");
    },
    colours: { min: MARK_LIMITS.colours[0], max: MARK_LIMITS.colours[1] },
    filaments: () => design().filaments.filter((f) => f.cycle.length < 2).length,
  });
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
    return art && isOpen() ? placeOfMark(now(), art, ...plateOf(now().side)) : undefined;
  };
  /** In the middle of the way that is left at the edges, or there. */
  const share = (key: "x" | "y") => ({
    ...{ times: 100, unit: "%" },
    used: () => {
      const at = placed();
      if (!at) return undefined;
      const really = at[key] / plateOf(now().side)[key === "x" ? 0 : 1];
      return Math.abs(really - now()[key]) > 0.005 ? `${Math.round(really * 100)} %` : undefined;
    },
  });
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
            a.act(async () => {
              const file = await openFile("image/*,.svg");
              if (file) add({ kind: "picture", picture: await keptPicture(file, MARK_SIDE) });
            });
          }),
        ),
        {
          blocked: () =>
            (sideForNew() ? undefined : closed("front")) ??
            (marks().length >= MOST_MARKS ? t("There are as many as there can be.") : undefined),
          help: t("For a dedication on the back, say, or a signature on the front."),
        },
      ),
    ),
    list,
    iconRow(
      t("Side"),
      [
        ["front", "side-front", nameOf("front"), () => closed("front")],
        ["back", "side-back", nameOf("back"), () => closed("back")],
        ["stand", "side-stand", nameOf("stand"), () => closed("stand")],
      ],
      () => now().side,
      (side) => {
        const m = now();
        const fresh = side !== "back" && m.look !== "engraved" && m.filament < 0;
        put({ side, ...(fresh && { filament: standingOut(side) }) });
        a.look(side);
      },
      { when: some, blocked: () => (sideForNew() ? undefined : closed("front")) },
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
    rows.shownWhen(ofPicture.picture, isPicture),
    ofPicture.convert,
    ofPicture.colours,
    ofPicture.invert,
    ...markLook<"level">({
      ...{ rows, t, id: "mark-filament", more: [LEVEL] },
      all: () => design().filaments,
      object: { label: t("as what it is on"), icon: () => icon("plate"), colours: () => [] },
      get: () => {
        const { side, look, filament } = now();
        return {
          look: side === "back" ? "engraved" : side === "stand" ? flat(look) : look,
          filament,
        };
      },
      put,
      blocked: () =>
        closed() ??
        (changedByHand(design())
          ? t("The filament is changed for the whole print at once.")
          : isPicture() && now().convert === "colours"
            ? t("Each colour has its own filament.")
            : undefined),
      raised: {
        why: () =>
          now().side === "back"
            ? t("On the back everything is cut in, so that it stays flat.")
            : undefined,
      },
      row: { when: some, blocked: () => closed() },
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
        return some() && !closed()
          ? less(now().depth, depthOf(now(), s.marks, groundOf(settled(s).design, sizeOf(s)[1])))
          : undefined;
      },
    }),
    number("x", t("To the right"), 1, share("x")),
    number("y", t("Up"), 1, share("y")),
    number("turn", t("Turn"), 1, { unit: "°" }),
    rows.shownWhen(
      h(
        "div",
        { class: "buttons" },
        does("trash", t("Remove"), () => {
          remove();
        }),
      ),
      () => some() && !isPicture(),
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
  private readonly top: (mark: number) => number | undefined;
  private readonly slope: () => readonly number[] | undefined;
  private readonly chosen: () => void;
  /** Whether the object is seen with the settings of its marks. */
  private readonly shown: () => boolean;
  /** Where the one in the hand is, until it is let go. */
  private held: { x: number; y: number } | undefined;

  constructor(o: {
    view: View;
    /** How high the relief is, in mm. */
    heights: (x: number, y: number) => number;
    /** How high a mark ends that is level, once it is made. */
    top: (mark: number) => number | undefined;
    /** Where the slope of the stand is, once one is made. */
    slope: () => readonly number[] | undefined;
    shown: () => boolean;
    chosen: () => void;
  }) {
    this.view = o.view;
    this.heights = o.heights;
    this.slope = o.slope;
    this.top = o.top;
    this.shown = o.shown;
    this.chosen = o.chosen;
    this.element.id = "mark-frames";
    this.element.setAttribute("aria-hidden", "true");
  }

  /** Where the sheet is that a mark lies on, seen from the front; undefined if there is none. */
  private sheet(m: Mark, i: number): readonly number[] | undefined {
    if (m.side === "back") return level(0);
    if (m.side === "stand") return this.slope();
    const top = m.look === "level" ? this.top(i) : undefined;
    const [wide, high] = sizeOf(design());
    return level(top ?? this.heights(m.x * wide, m.y * high));
  }

  /** Whether one looks at the side that a mark is on. */
  private sees({ side }: Mark): boolean {
    if (closed(side) !== undefined) return false;
    if (side !== "stand") return this.view.fromBelow === (side === "back");
    const slope = this.slope();
    return slope !== undefined && this.view.faces(slope);
  }

  draw(): void {
    const s = design();
    const all =
      isOpen() && this.shown() && s.bend === 0
        ? s.marks.flatMap((m, i) => {
            const art = arts[i];
            return art && !isEmpty(m) && this.sees(m) ? [{ m, i, art }] : [];
          })
        : [];
    this.element.toggleAttribute("hidden", all.length === 0);
    const have = [...this.element.children];
    while (have.length > all.length) have.pop()?.remove();
    all.forEach(({ m: kept, i, art }, n) => {
      const m = i === current && this.held ? { ...kept, ...this.held } : kept;
      const [wide, high] = plateOf(m.side);
      const place = placeOfMark(m, art, wide, high);
      const at = this.view.onSheet(
        this.sheet({ ...m, x: place.x / wide, y: place.y / high }, i) ?? level(0),
      );
      const move = onObject(m, art, place, wide);
      const path = (lines: readonly (readonly Vec2[])[]) =>
        lines
          .map((line) => {
            const points = line.map((p) =>
              at(...move([p[0], p[1]]))
                .map((v) => v.toFixed(1))
                .join(" "),
            );
            return `M${points.join("L")}Z`;
          })
          .join("");
      const { x0, x1, y0, y1 } = art;
      const frame: Vec2[] = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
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
      g.children[0].setAttribute("d", path([frame]));
      // The letters themselves only while they are moved: then the print does not show them yet.
      g.children[1].setAttribute(
        "d",
        i === current && this.held ? art.layers.map((l) => path(l.polygons)).join("") : "",
      );
    });
  }

  private pulled(g: SVGGElement): void {
    let from: { x: number; y: number; mark: Mark; sheet: readonly number[] } | undefined;
    const there = (e: PointerEvent, sheet: readonly number[]) =>
      this.view.underPointer(e.clientX, e.clientY, sheet);
    g.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const i = Number(g.dataset.mark);
      if (i !== current) {
        current = i;
        this.chosen();
      }
      const m = now();
      const sheet = this.sheet(m, i);
      const p = sheet && there(e, sheet);
      if (!p) return;
      e.stopPropagation();
      g.setPointerCapture(e.pointerId);
      from = { ...p, mark: m, sheet };
    });
    g.addEventListener("pointermove", (e) => {
      const p = from && there(e, from.sheet);
      if (!from || !p) return;
      const [wide, high] = plateOf(from.mark.side);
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

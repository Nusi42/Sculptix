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
  type Written,
} from "../engine/marks.ts";
import type { Vec2 } from "../kit/print/outline.ts";
import { FONTS } from "../kit/print/text.ts";
import { otherObject } from "../kit/ui/controls.ts";
import { button, h } from "../kit/ui/dom.ts";
import { markLook, pictureRows } from "../kit/ui/marks.ts";
import { AS_OBJECT, newIn } from "../kit/work/filaments.ts";
import { openFile } from "../kit/ui/files.ts";
import { keptPicture } from "../kit/ui/pictures.ts";
import type { NumberRow } from "../kit/ui/rows.ts";
import { group, iconRow, keyed, rows } from "./controls.ts";
import { does, icon } from "./icons.ts";
import { t } from "./lang.ts";
import { design, isOpen, mine, set, work } from "./state.ts";
import { length, unit } from "./units.ts";
import type { View } from "./view.ts";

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
    return art && isOpen() ? placeOfMark(now(), art, ...sizeOf(design())) : undefined;
  };
  /** In the middle of the way that is left at the edges, or there. */
  const share = (key: "x" | "y") => ({
    ...{ times: 100, unit: "%" },
    used: () => {
      const at = placed();
      if (!at) return undefined;
      const really = at[key] / sizeOf(design())[key === "x" ? 0 : 1];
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
    rows.shownWhen(ofPicture.picture, isPicture),
    ofPicture.convert,
    ofPicture.colours,
    ofPicture.invert,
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
      raised: {
        why: () =>
          now().side === "back"
            ? t("On the back everything is cut in, so that it stays flat.")
            : undefined,
      },
      row: { when: some, blocked: closed },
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

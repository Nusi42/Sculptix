// Icons drawn on a square of 24. `fill` is solid, `d` a line. The kit has those
// that every app needs; an app adds its own with `iconSet`.
import { button, svg, type Attributes } from "./dom.ts";

export interface Icon {
  d?: string;
  fill?: string;
  /** Drawn as a dashed line. */
  dash?: true;
}

const CUBE = "M12 3l8 4.5v9L12 21l-8-4.5v-9ZM4 7.5l8 4.5 8-4.5M12 12v9";

export const COMMON = {
  undo: { d: "M9 14L4 9l5-5M4 9h10a5.5 5.5 0 0 1 0 11h-3" },
  redo: { d: "M15 14l5-5-5-5M20 9H10a5.5 5.5 0 0 0 0 11h3" },
  reset: { d: "M4 4v6h6M4.6 10a8 8 0 1 1-.4 4" },
  menu: { fill: "M3 10h4v4H3ZM10 10h4v4h-4ZM17 10h4v4h-4Z" },
  open: { d: "M3 19V5h6l2 3h8v3M3 19l3-8h15l-3 8Z" },
  store: { d: "M4 4h12l4 4v12H4ZM8 4v5h7V4M8 20v-6h8v6" },
  remove: { d: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" },
  language: {
    d: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18",
  },
  help: { d: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5.5M12 7.5v.01" },
  /** The settings get out of the way, or come back. */
  fold: { d: "M8 10l4-4 4 4M8 14l4 4 4-4" },
  /** An eye. */
  look: { d: "M2 12c5-8 15-8 20 0-5 8-15 8-20 0ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" },
  // The page's colours: like the system, light, dark.
  auto: { d: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z", fill: "M12 3a9 9 0 0 1 0 18Z" },
  light: {
    d: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8",
  },
  dark: { d: "M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5Z" },
  // Where a 3D view looks from: that face is solid.
  cube: { d: CUBE },
  front: { d: CUBE, fill: "M4 7.5l8 4.5v9l-8-4.5Z" },
  top: { d: CUBE, fill: "M12 3l8 4.5-8 4.5-8-4.5Z" },
  below: {
    d: "M12 3l8 4.5v9L12 21l-8-4.5v-9ZM4 16.5l8-4.5 8 4.5M12 12V3",
    fill: "M12 12l8 4.5-8 4.5-8-4.5Z",
  },
  /** A cube whose front half is taken away. */
  cut: { d: "M4 8l8-4.5 8 4.5v8l-8 4.5L4 16ZM4 8l8 4.5L20 8", fill: "M4 8l16 0v8L4 16Z" },
  /** A light inside. */
  bulb: { d: "M9 17c0-3-3-4-3-8a6 6 0 0 1 12 0c0 4-3 5-3 8ZM9.5 20h5M12 17v-5" },
  farther: { d: "M5 12h14" },
  closer: { d: "M5 12h14M12 5v14" },
  /** All of it in the frame. */
  whole: { d: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9h6v6H9Z" },
  /** A ball in layers. */
  plain: { d: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18ZM5.5 6h13M3.3 10h17.4M3.3 14h17.4M5.5 18h13" },
} as const satisfies Record<string, Icon>;

/** The kit's icons and an app's own, which win where the names are the same. */
export function iconSet<const Own extends Record<string, Icon>>(own: Own) {
  type Name = Extract<keyof Own | keyof typeof COMMON, string>;
  const all: Record<string, Icon> = { ...COMMON, ...own };

  const has = (name: string): name is Name => Object.hasOwn(all, name);

  /** An icon beside or in place of words; what it is on has to say what it means. */
  const icon = (name: Name): SVGSVGElement => draw(all[name] ?? {});

  /** A square button with an icon; `name` says what it does, `key` which key does it, too. */
  const does = (
    glyph: Name,
    name: string,
    act: () => void,
    more: Attributes = {},
    key?: string,
  ): HTMLButtonElement =>
    button(icon(glyph), act, {
      class: "square",
      "aria-label": name,
      title: key === undefined ? name : `${name} (${key})`,
      ...more,
    });

  return { icon, has, does };
}

export function draw({ d, fill, dash }: Icon): SVGSVGElement {
  return svg(
    "svg",
    { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true" },
    ...(fill === undefined ? [] : [svg("path", { class: "solid", d: fill })]),
    ...(d === undefined ? [] : [svg("path", { d, ...(dash && { "stroke-dasharray": "3 3" }) })]),
  );
}

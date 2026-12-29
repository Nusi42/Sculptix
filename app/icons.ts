// The page's own icons, drawn on a square of 24. `fill` is solid, `d` a line.
import { svg } from "./dom.ts";

interface Icon {
  d?: string;
  fill?: string;
}

const HILL = "M2 19c4 0 5-9 10-9s6 9 10 9";

const ICONS = {
  undo: { d: "M9 14L4 9l5-5M4 9h10a5.5 5.5 0 0 1 0 11h-3" },
  redo: { d: "M15 14l5-5-5-5M20 9H10a5.5 5.5 0 0 0 0 11h3" },
  menu: { fill: "M3 10h4v4H3ZM10 10h4v4h-4ZM17 10h4v4h-4Z" },
  open: { d: "M3 19V5h6l2 3h8v3M3 19l3-8h15l-3 8Z" },
  store: { d: "M4 4h12l4 4v12H4ZM8 4v5h7V4M8 20v-6h8v6" },
  language: {
    d: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18",
  },
  bin: { d: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" },
  eye: {
    d: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12ZM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z",
  },
  closed: { d: "M2 11s3.5 5 10 5 10-5 10-5M5 14l-2 3M19 14l2 3M12 16v4" },
  move: { d: "M20 12a8 8 0 1 1-3-6.2M20 3v4.500h-4.500" },
  pick: { d: "M4 9V4h5M15 4h5v5M4 15v5h5", fill: "M11 10l10 4-4 1.600L15.400 20Z" },
  wand: { d: "M4 20L14 10M17 3v4M15 5h4M20 11v3M18.500 12.500h3M9 4v3M7.500 5.500h3" },
  near: { d: "M3 20h18M12 3v10M8 9.500l4 4 4-4M6 16.500h12" },
  select: {
    d: "M4 8V4h4M11 4h2M16 4h4v4M20 11v2M20 16v4h-4M13 20h-2M8 20H4v-4M4 13v-2",
    fill: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  },
  raise: { d: `${HILL}M12 7V2M9.500 4.500L12 2l2.500 2.500` },
  lower: { d: "M2 9c4 0 5 9 10 9s6-9 10-9M12 3v8M9.500 8.500L12 11l2.500-2.500" },
  smooth: { d: "M3 8c3-5 6 5 9 0s6 5 9 0M3 17c6-3 12-3 18 0" },
  flatten: { d: "M3 18l4-6h10l4 6ZM5 6h14" },
  sharpen: { d: "M3 19L9 8l3 6 3-9 6 14Z" },
  restore: { d: "M4 5v5h5M4.600 10A8 8 0 1 1 4 13M12 8v5l3 2" },
  ramp: { d: "M3 19h18V7Z" },
  front: { d: "M4 5h16v14H4Z" },
  side: { d: "M8 4l12 3v13L8 17ZM8 4L4 7v12l4-2" },
} as const satisfies Record<string, Icon>;

export type IconName = keyof typeof ICONS;

/** An icon beside or in place of words; what it is on has to say what it means. */
export function icon(name: IconName): SVGSVGElement {
  const { d, fill }: Icon = ICONS[name];
  return svg(
    "svg",
    { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true" },
    ...(fill === undefined ? [] : [svg("path", { class: "solid", d: fill })]),
    ...(d === undefined ? [] : [svg("path", { d })]),
  );
}

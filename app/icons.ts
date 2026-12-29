// The page's own icons, drawn on a square of 24. `fill` is solid, `d` a line.
import { button, svg } from "./dom.ts";

interface Icon {
  d?: string;
  fill?: string;
  /** Drawn as a dashed line. */
  dash?: true;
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
  pick: { d: "M4 9V4h5M15 4h5v5M4 15v5h5", fill: "M11 10l10 4-4 1.600L15.400 20Z" },
  wand: { d: "M4 20L14 10M17 3v4M15 5h4M20 11v3M18.500 12.500h3M9 4v3M7.500 5.500h3" },
  near: { d: "M6 12h12M8 7h8", fill: "M4 16h16v4H4Z" },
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
  box: { d: "M4 5h16v14H4Z", dash: true },
  ellipse: { d: "M12 5c5 0 9 3.100 9 7s-4 7-9 7-9-3.100-9-7 4-7 9-7Z", dash: true },
  lasso: {
    d: "M8 15.300C5 14.500 3 12.500 3 10c0-3.300 4-6 9-6s9 2.700 9 6-4 6-9 6c-1.400 0-2.800-.2-4-.7M8 15.300a2.200 2.200 0 1 1-3 2c0-1.500 1.600-2.500 3-2ZM6 19.500c.6 1 .4 2-.6 3",
  },
  crop: { d: "M7 2v15h15M2 7h15v15" },
  rotate: { d: "M4 11h10v9H4ZM13 5h2a5 5 0 0 1 5 5v3M17 10.500l3 3 3-3" },
  mirror: { d: "M12 3v18M15 7v10h6Z", fill: "M9 7v10H3Z" },
  selNew: { d: "M5 5h14v14H5Z", fill: "M5 5h14v14H5Z" },
  selAdd: { d: "M4 4h11v5h5v11H9v-5H4Z", fill: "M4 4h11v5h5v11H9v-5H4Z" },
  selCut: { d: "M4 4h11v11H4ZM9 9h11v11H9Z", fill: "M4 4h11v5H9v6H4Z" },
  selCross: { d: "M4 4h11v11H4ZM9 9h11v11H9Z", fill: "M9 9h6v6H9Z" },
  all: { d: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4", fill: "M8 8h8v8H8Z" },
  invert: { d: "M4 4h16v16H4Z", fill: "M4 4h16v16H4ZM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" },
  none: { d: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9l6 6M15 9l-6 6" },
  larger: {
    d: "M9 9h6v6H9ZM4 8V4h4M4 4l3 3M16 4h4v4M20 4l-3 3M20 16v4h-4M20 20l-3-3M8 20H4v-4M4 20l3-3",
  },
  smaller: {
    d: "M10 10h4v4h-4ZM3 7h4V3M7 7L3.500 3.500M21 7h-4V3M17 7l3.500-3.500M21 17h-4v4M17 17l3.500 3.500M3 17h4v4M7 17l-3.500 3.500",
  },
  layerNew: { d: "M12 3l9 4.500-9 4.500-9-4.500ZM3 12l8 4M17.500 14v7M14 17.500h7" },
  layerInto: {
    d: "M3 11.500l9 4.500 9-4.500M3 16l9 4.500 9-4.500M12 2v9M8.500 8l3.500 3.500L15.500 8",
  },
  split: { d: "M12 3l9 4.500-9 4.500-9-4.500ZM3 12l9 4.500 9-4.500M3 16.500L12 21l9-4.500" },
  symmetry: { d: "M12 3v18M8 8l-4 4 4 4M16 8l4 4-4 4" },
  fit: { d: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" },
  plus: { d: "M12 5v14M5 12h14" },
  minus: { d: "M5 12h14" },
  clay: {
    d: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z",
    fill: "M18.500 8.300A9 9 0 0 1 8.300 18.500 8 8 0 1 0 18.500 8.300Z",
  },
  picture: { d: "M3 5h18v14H3ZM3 16l5-5 4 4 3-3 6 5M15.500 8a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" },
  printed: { d: "M9 3h6v5l-2 3h-2L9 8ZM4 15h16M4 18h16M4 21h16" },
  cube: { d: "M12 3l8 4.500v9L12 21l-8-4.500v-9ZM4 7.500l8 4.500 8-4.500M12 12v9" },
  plates: { d: "M7 5h14l-4 14H3ZM5 12h14M14 5l-4 14" },
  ai: { d: "M11 4l2 5 5 2-5 2-2 5-2-5-5-2 5-2ZM19 3v4M17 5h4M18.500 17v4M16.500 19h4" },
  flat: { d: "M3 13h18v5H3Z" },
  depthmap: { d: "M3 5h18v14H3Z", fill: "M3 15h18v4H3ZM3 11h18v2H3ZM3 8h18v1H3Z" },
  save: { d: "M12 3v11M7.500 10l4.500 4.500L16.500 10M4 17v3h16v-3" },
  one: { d: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z" },
  areas: {
    d: "M4 4h16v16H4ZM4 14c5-6 8 2 16-4M12 12v8",
    fill: "M4 14c3-3.600 5.500-2.200 8-1.300V20H4Z",
  },
  bands: { d: "M4 5h16v3H4ZM4 10.500h16v3H4Z", fill: "M4 16h16v4H4Z" },
  layers: {
    d: "M9 5a5 5 0 1 0 0 10A5 5 0 0 0 9 5ZM15 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 10a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z",
  },
  nozzle: { d: "M5 3l4 6M19 3l-4 6M12 2v7M8 9h8v4l-3 5h-2l-3-5ZM12 21v.01" },
  lithophane: {
    d: "M9 18h6M10 21h4M8.500 15A6.500 6.500 0 1 1 15.500 15c-.6.6-.5 1.500-.5 3H9c0-1.500.1-2.400-.5-3Z",
  },
  rectangle: { d: "M4 6h16v12H4Z" },
  rounded: { d: "M8 6h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4Z" },
  circle: { d: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z" },
  oval: { d: "M12 6c5 0 9 2.700 9 6s-4 6-9 6-9-2.700-9-6 4-6 9-6Z" },
  hexagon: { d: "M8 5h8l4 7-4 7H8l-4-7Z" },
  heart: {
    d: "M12 20C5 15 3 12 3 8.800A4.600 4.600 0 0 1 12 7a4.600 4.600 0 0 1 9 1.800C21 12 19 15 12 20Z",
  },
  arch: { d: "M5 20v-9a7 7 0 0 1 14 0v9Z" },
  subject: { d: "M8 19c-5 0-6-6-2-8-1-5 5-8 8-4 5-1 8 4 5 7 1 4-4 6-6 4-1 1-3 1-5 1Z", dash: true },
  "frame-none": { d: "M3 17h18" },
  "frame-flat": { d: "M3 17h18", fill: "M3 9h6v8H3Z" },
  "frame-round": { d: "M3 17h18", fill: "M3 17v-4a4 4 0 0 1 8 0v4Z" },
  "frame-bevel": { d: "M3 17h18", fill: "M3 17V7l8 8v2Z" },
  "frame-stepped": { d: "M3 17h18", fill: "M3 17V7h3v3h3v3h3v4Z" },
  keyhole: {
    d: "M12 9.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9ZM10.200 10V5.500a1.800 1.800 0 0 1 3.600 0V10",
  },
  magnets: { d: "M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0ZM5 8h4M15 8h4" },
  loop: { d: "M12 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM4 11h16v9H4Z" },
  "joint-keys": { d: "M12 3v4M12 17v4", fill: "M5 7l7 3 7-3v10l-7-3-7 3Z" },
  "joint-click": { d: "M3 5h8v5h5l2 2-2 2h-5v5H3M21 5h-3v4M21 19h-3v-4" },
  "joint-pins": { d: "M12 3v4M12 11v2M12 17v4M6 9h12M6 15h12" },
  "joint-none": { d: "M12 3v18M4 5h5v14H4M20 5h-5v14h5" },
  keys: { d: "M3 6h18v12H3ZM7 10v.01M11 10v.01M15 10v.01M8 14h8" },
  move: {
    d: "M20.500 9.500C19 7.900 15.800 7 12 7c-5 0-9 2.200-9 5s4 5 9 5c1.200 0 2.300-.1 3.400-.4M13 13.500l3 3-3 3M12 3c2 0 3.500 4 3.500 9M12 3c-2 0-3.500 4-3.500 9s1.500 9 3.500 9",
  },
  auto: { d: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z", fill: "M12 3a9 9 0 0 1 0 18Z" },
  light: {
    d: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8",
  },
  dark: { d: "M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5Z" },
  help: { d: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v5.5M12 7.5v.01" },
  front: {
    d: "M12 3l8 4.5v9L12 21l-8-4.5v-9ZM4 7.5l8 4.5 8-4.5M12 12v9",
    fill: "M4 7.5l8 4.5v9l-8-4.5Z",
  },
  side: {
    d: "M12 3l8 4.5v9L12 21l-8-4.5v-9ZM4 7.5l8 4.5 8-4.5M12 12v9",
    fill: "M12 3l8 4.5-8 4.5-8-4.5Z",
  },
  behind: {
    d: "M12 3l8 4.5v9L12 21l-8-4.5v-9ZM4 16.5l8-4.5 8 4.5M12 12V3",
    fill: "M12 12l8 4.5-8 4.5-8-4.5Z",
  },
  drop: { d: "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11Z" },
  swap: { d: "M4 9h16M16 5l4 4-4 4M20 16H4M8 12l-4 4 4 4" },
  check: { d: "M4 12.5l5 5L20 6.500" },
  cross: { d: "M5 5l14 14M19 5L5 19" },
  more: { d: "M6 9l6 6 6-6" },
  tidy: { d: "M5 21L13 11M11 9l4 4M15 3v4M13 5h4M20 8v3M18.500 9.500h3M19 16v4M17 18h4" },
  upside: { d: "M3 12h18M7 9h10L7 4ZM7 15h10L7 20Z" },
  left: { d: "M20 11H10v9h10ZM11 5H9a5 5 0 0 0-5 5v3M7 10.500l-3 3-3-3" },
  touching: {
    d: "M8 7a5 5 0 1 0 0 10M8 7a5 5 0 0 1 4 2M16 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10ZM8 17a5 5 0 0 0 4-2",
  },
} as const satisfies Record<string, Icon>;

export type IconName = keyof typeof ICONS;

/** An icon beside or in place of words; what it is on has to say what it means. */
export function icon(name: IconName): SVGSVGElement {
  const { d, fill, dash }: Icon = ICONS[name];
  return svg(
    "svg",
    { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true" },
    ...(fill === undefined ? [] : [svg("path", { class: "solid", d: fill })]),
    ...(d === undefined ? [] : [svg("path", { d, ...(dash && { "stroke-dasharray": "3 3" }) })]),
  );
}

/** A square button with an icon; `name` says what it does, `key` which key does it, too. */
export function does(
  glyph: IconName,
  name: string,
  act: () => void,
  more: Record<string, string | number | boolean | undefined> = {},
  key?: string,
): HTMLButtonElement {
  return button(icon(glyph), act, {
    class: "square",
    "aria-label": name,
    title: key === undefined ? name : `${name} (${key})`,
    ...more,
  });
}

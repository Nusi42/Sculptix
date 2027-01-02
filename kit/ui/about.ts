// The box that says what a program is, who made it and whose work is in it.
import { CREATOR } from "./creator.ts";
import { button, h } from "./dom.ts";
import type { Say } from "./filament.ts";

export interface About {
  t: Say;
  name: string;
  version: string;
  /** What it makes, in one picture; undefined without one. */
  picture: { src: string; alt: string } | undefined;
  /** What it does and what it sends where, in the page's language. */
  what: string;
  /** Where its source code lies; undefined when nowhere. */
  source: string | undefined;
  /** What else there is to say, a paragraph each. */
  more: readonly (readonly (Node | string)[])[];
  /** The text of the program's own licence, MIT. */
  licence: string;
  /** The text of the licence of the geometry kernel; undefined without one. */
  kernel: string | undefined;
  /** `FONT_LICENSES` where it draws with the kit's fonts, else none. */
  fonts: readonly { name: string; text: string }[];
  /** Those of everything else in it. */
  others: readonly { name: string; text: string }[];
}

/** Fills the box. */
export function aboutBox(box: HTMLDialogElement, o: About): void {
  const { t } = o;
  const title = `${box.id}-title`;
  box.setAttribute("aria-labelledby", title);
  const licences = [
    { name: t("Licence (MIT)"), text: o.licence },
    ...(o.kernel === undefined
      ? []
      : [{ name: t("Manifold, the geometry library (Apache 2.0)"), text: o.kernel }]),
    ...o.fonts.map(({ name, text }) => ({ name: t("{0}, a font for labels", name), text })),
    ...o.others,
  ];
  box.replaceChildren(
    h("h2", { id: title }, o.name),
    ...(o.picture ? [h("img", { ...o.picture, class: "about-picture" })] : []),
    h("p", {}, t("Version {0}", o.version), h("br"), t("Made by {0}", CREATOR)),
    h(
      "p",
      {},
      o.what,
      ...(o.source === undefined ? [] : [" ", linkOut(o.source, t("Source code and help")), "."]),
    ),
    ...o.more.map((words) => h("p", {}, ...words)),
    ...licences.map(({ name, text }) =>
      h("details", {}, h("summary", {}, name), h("pre", {}, text)),
    ),
    button(
      t("Close"),
      () => {
        box.close();
      },
      { class: "main" },
    ),
  );
}

/** A link that leaves the page open. */
export const linkOut = (href: string, text: string): HTMLAnchorElement =>
  h("a", { href, target: "_blank", rel: "noopener" }, text);

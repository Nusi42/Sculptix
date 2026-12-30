// The box that says what a program is, who made it and whose work is in it.
import { button, h } from "./dom.ts";

export interface About {
  name: string;
  /** What it makes, in one picture; undefined without one. */
  picture: { src: string; alt: string } | undefined;
  /** Its version and who made it, a line each. */
  lines: readonly string[];
  /** What else there is to say, a paragraph each. */
  text: readonly (readonly (Node | string)[])[];
  /** The program's own and those of everything in it. */
  licences: readonly { name: string; text: string }[];
  /** What the button says that closes it. */
  close: string;
}

/** Fills the box. All texts come in the page's language. */
export function aboutBox(box: HTMLDialogElement, o: About): void {
  const title = `${box.id}-title`;
  box.setAttribute("aria-labelledby", title);
  box.replaceChildren(
    h("h2", { id: title }, o.name),
    ...(o.picture ? [h("img", { ...o.picture, class: "about-picture" })] : []),
    h("p", {}, ...o.lines.flatMap((line, i) => (i === 0 ? [line] : [h("br"), line]))),
    ...o.text.map((words) => h("p", {}, ...words)),
    ...o.licences.map(({ name, text }) =>
      h("details", {}, h("summary", {}, name), h("pre", {}, text)),
    ),
    button(
      o.close,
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

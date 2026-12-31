// The program's name in its header and in the title of its tab.
import { h } from "./dom.ts";

/**
 * Puts the icon before the name in the header; on a phone it is all that is seen of it.
 * `icon` is the address of the picture, as `import icon from "./public/icon.svg?inline"`
 * gives it. What it returns names the tab after the work, or without a name as the page
 * has it.
 */
export function brand(title: HTMLHeadingElement, icon: string): (work: string) => void {
  const program = title.textContent.trim();
  const own = document.title;
  title.replaceChildren(h("img", { src: icon, alt: "" }), h("span", {}, program));
  title.title = program;
  return (work) => {
    document.title = work.trim() ? `${work.trim()} – ${program}` : own;
  };
}

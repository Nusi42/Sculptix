// A group of buttons that Tab reaches as one: the arrow keys go from one to the next in it.

/** What makes another button the one that Tab reaches. */
const WATCHED = ["hidden", "disabled", "aria-pressed", "aria-checked"];

/** Whether it can be used once the group is seen: that may be hidden with all around it now. */
const usableIn = (group: HTMLElement) => (e: HTMLElement) => {
  for (let at: Element | null = e; at && at !== group; at = at.parentElement)
    if (at.hasAttribute("hidden")) return false;
  return !e.matches(":disabled");
};
const isChosen = (e: HTMLElement) => e.ariaPressed === "true" || e.ariaChecked === "true";

/**
 * Makes `group` one stop for Tab: the chosen one of its `items` (a selector), or the first.
 * It follows by itself when others are chosen, hidden or added. The arrow keys only move the
 * focus; up and down go to the nearest in the next row, wherever that lies on the page.
 */
export function oneStop(group: HTMLElement, items: string): void {
  const usable = usableIn(group);
  const all = () => [...group.querySelectorAll<HTMLElement>(items)];
  const sync = () => {
    const list = all();
    const can = list.filter(usable);
    const held = can.find((e) => e === document.activeElement);
    const stop = held ?? can.find(isChosen) ?? can[0];
    for (const e of list) e.tabIndex = e === stop ? 0 : -1;
  };
  new MutationObserver(sync).observe(group, {
    ...{ subtree: true, childList: true, attributes: true, attributeFilter: WATCHED },
  });
  group.addEventListener("focusin", sync);
  // Only then is it known whether the focus stays inside.
  group.addEventListener("focusout", () => queueMicrotask(sync));
  group.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const from = (e.target as Element).closest<HTMLElement>(items);
    if (!from) return;
    const list = all().filter((one) => usable(one) && one.checkVisibility());
    const to = next(e.key, list, from, getComputedStyle(group).direction === "rtl");
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    to.focus({ preventScroll: true });
    bringIntoView(to);
  });
  sync();
}

function next(
  key: string,
  list: readonly HTMLElement[],
  from: HTMLElement,
  rightToLeft: boolean,
): HTMLElement | undefined {
  const at = list.indexOf(from);
  switch (key) {
    case "Home":
      return list[0];
    case "End":
      return list.at(-1);
    case "ArrowLeft":
    case "ArrowRight":
      return list[at + ((key === "ArrowRight") === rightToLeft ? -1 : 1)];
    case "ArrowUp":
    case "ArrowDown":
      return inNextRow(list, from, key === "ArrowDown");
    default:
      return undefined;
  }
}

function inNextRow(
  list: readonly HTMLElement[],
  from: HTMLElement,
  down: boolean,
): HTMLElement | undefined {
  const here = from.getBoundingClientRect();
  const middle = (r: DOMRect) => r.left + r.width / 2;
  let best: { e: HTMLElement; away: number; aside: number } | undefined;
  for (const e of list) {
    const r = e.getBoundingClientRect();
    const away = down ? r.top - here.bottom : here.top - r.bottom;
    // One beside it overlaps it in height.
    if (e === from || away < -1) continue;
    const aside = Math.abs(middle(r) - middle(here));
    if (!best || away < best.away - 1 || (away < best.away + 1 && aside < best.aside))
      best = { e, away, aside };
  }
  return best?.e;
}

/** Scrolls what it lies in, and never the page around that, as `scrollIntoView` would. */
function bringIntoView(e: HTMLElement): void {
  const ways = [
    ["overflowX", "scrollWidth", "clientWidth", "left", "right", "scrollLeft"],
    ["overflowY", "scrollHeight", "clientHeight", "top", "bottom", "scrollTop"],
  ] as const;
  for (const [overflow, whole, seen, start, end, at] of ways) {
    let box = e.parentElement;
    while (box && !(box[whole] > box[seen] && /auto|scroll/.test(getComputedStyle(box)[overflow])))
      box = box.parentElement;
    if (!box) continue;
    const [outer, inner] = [box.getBoundingClientRect(), e.getBoundingClientRect()];
    box[at] += Math.min(0, inner[start] - outer[start]) || Math.max(0, inner[end] - outer[end]);
  }
}

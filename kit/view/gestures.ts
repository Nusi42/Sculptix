// How a view is turned, moved and brought closer: with a mouse, with fingers, with
// the wheel and with keys. What the view then does is the app's.

export interface Place {
  /** In the page, as pointer events have it. */
  x: number;
  y: number;
}
/** What a pointer that went down does while it is held. */
export interface Stroke {
  move: (e: PointerEvent) => void;
  /** `letGo` is false when it was taken away, by a second finger for example. */
  end: (letGo: boolean) => void;
}
export interface Gestures {
  /** By so many pixels to the right and down. */
  turn: (dx: number, dy: number) => void;
  move: (dx: number, dy: number) => void;
  /** So many times as large, with what is at `at` staying there; else with the middle. */
  closer: (times: number, at?: Place) => void;
  /** Asked when a single pointer goes down: something else than the view, such as a brush. */
  take: (e: PointerEvent) => Stroke | undefined;
  /** What a single pointer that is held does to the view when it is moved. */
  drag: (e: PointerEvent) => "turn" | "move" | "nothing";
  /** The pointer went down and up in one place. */
  click: (at: Place, touch: boolean) => void;
  /** The mouse is over the view with no button down; undefined when it leaves. */
  hover: (e: PointerEvent | undefined) => void;
  twice: () => void;
}

/** Closer than this a pointer has not moved: hands tremble. */
const STILL = 4;
/** One press of an arrow key turns as this many pixels do. */
const KEY_TURN = 15;
const KEY_CLOSER = 1.15;

/** The usual answer to `drag`: the middle and right buttons and Shift move. */
export const usualDrag = (e: PointerEvent): "turn" | "move" =>
  e.shiftKey || (e.buttons & 6) !== 0 ? "move" : "turn";

/**
 * Listens to a view. The arrow keys, + and - are taken with `preventDefault`, but still
 * reach the document: keys of the app's own there have to look at `defaultPrevented`.
 */
export function gestures(canvas: HTMLCanvasElement, on: Gestures): void {
  // Else those who hear the page are not told of it.
  canvas.setAttribute("role", "application");
  const held = new Map<number, Place>();
  let stroke: Stroke | undefined;
  /** Where the pointer went down, for as long as it may still be a click. */
  let down: Place | undefined;
  const endStroke = (letGo: boolean) => {
    const was = stroke;
    stroke = undefined;
    was?.end(letGo);
  };

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    held.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (held.size > 1) {
      // A second finger: it was meant for the view.
      down = undefined;
      endStroke(false);
      return;
    }
    stroke = on.take(e);
    down = !stroke && e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined;
  });
  canvas.addEventListener("pointermove", (e) => {
    const before = held.get(e.pointerId);
    if (!before) {
      if (e.pointerType !== "touch") on.hover(e);
      return;
    }
    if (stroke) {
      stroke.move(e);
      return;
    }
    if (down) {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < STILL) return;
      down = undefined;
    }
    const now = { x: e.clientX, y: e.clientY };
    held.set(e.pointerId, now);
    const [dx, dy] = [now.x - before.x, now.y - before.y];
    const other = [...held].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const gap = (p: Place) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
      // Around where their middle was, which then goes where it is now.
      const middle = { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 };
      on.closer(gap(now) / gap(before), middle);
      on.move(dx / 2, dy / 2);
      return;
    }
    const what = on.drag(e);
    if (what !== "nothing") on[what](dx, dy);
  });
  const up = (e: PointerEvent) => {
    held.delete(e.pointerId);
    const at = down;
    down = undefined;
    const letGo = e.type === "pointerup";
    endStroke(letGo);
    if (at && letGo) on.click(at, e.pointerType === "touch");
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => {
    on.hover(undefined);
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      // Some wheels and touchpads send very large steps.
      const by = Math.min(200, Math.max(-200, e.deltaY * (e.deltaMode === 1 ? 33 : 1)));
      on.closer(Math.exp(-by * 0.0012), { x: e.clientX, y: e.clientY });
    },
    { passive: false },
  );
  canvas.addEventListener("dblclick", () => {
    on.twice();
  });
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
  });
  const press = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => {
        on.turn(-KEY_TURN, 0);
      },
      ArrowRight: () => {
        on.turn(KEY_TURN, 0);
      },
      ArrowUp: () => {
        on.turn(0, KEY_TURN);
      },
      ArrowDown: () => {
        on.turn(0, -KEY_TURN);
      },
      "+": () => {
        on.closer(KEY_CLOSER);
      },
      "-": () => {
        on.closer(1 / KEY_CLOSER);
      },
    };
    const act = Object.hasOwn(keys, e.key) ? keys[e.key] : undefined;
    if (!act) return;
    e.preventDefault();
    act();
  };
  canvas.addEventListener("keydown", press);
  // Also while nothing on the page has the focus, and no dialog lies over the view.
  document.addEventListener("keydown", (e) => {
    if (e.target !== document.body || canvas.clientWidth === 0) return;
    if (document.querySelector("dialog[open]") === null) press(e);
  });
}

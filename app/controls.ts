// The rows of the settings, and what is this program's own among them.
import { LIMITS, type Design } from "../engine/design.ts";
import * as kit from "../kit/ui/rows.ts";
import { icon, type IconName } from "./icons.ts";
import { t } from "./lang.ts";
import { design, set, usual } from "./state.ts";

export const rows = new kit.Rows({ t });

type Numbers = keyof typeof LIMITS;

/** Gives a row the name by which app/effect.ts knows what it does. */
export const keyed = (key: string, row: HTMLElement): HTMLElement => {
  row.dataset.key = key;
  return row;
};

/** Says which value of the design a row sets, to count what is not standard. */
export const sets = (key: keyof Design, row: HTMLElement): HTMLElement =>
  rows.counted(
    row,
    () => design()[key],
    () => usual()[key],
  );

/** A number of the design. */
export const setting = (
  key: Numbers,
  label: string,
  step: number,
  o: Partial<kit.NumberRow> = {},
): HTMLElement => {
  const [min, max] = LIMITS[key];
  const row = rows.number(
    label,
    () => design()[key],
    (v) => {
      set({ [key]: v });
    },
    { min, max, step, ...o },
  );
  return sets(key, keyed(key, row));
};

/** A choice of few in words. */
export const choiceRow = <T extends string>(
  label: string,
  options: readonly (readonly [T, string])[],
  get: () => T,
  put: (v: T) => void,
  o: kit.RowOptions = {},
): HTMLElement =>
  rows.choice(
    label,
    options.map(([value, text]) => ({ value, label: text })),
    get,
    put,
    o,
  );

/** A choice of few, each as an icon, with the name of the chosen one below. */
export function iconRow<T extends string>(
  label: string,
  /** `why` it cannot be chosen now comes last. */
  options: readonly (readonly [T, IconName, string, (() => string | undefined)?])[],
  get: () => T,
  put: (v: T) => void,
  o: kit.RowOptions = {},
): HTMLElement {
  const all = options.map(([value, glyph, name, why]) => ({
    ...{ value, label: name, inside: icon(glyph) },
    ...(why && { why }),
  }));
  const e = rows.choice(label, all, get, put, o);
  if (options.length > 5) e.classList.add("wide");
  return e;
}

/** A part of the settings that opens and closes; `key` remembers which, in every language. */
export const group = (key: string, title: string, open: boolean, ...inside: HTMLElement[]) =>
  kit.group({ title, storedAs: `Sculptix.open.${key}`, open, changed: { rows, t } }, ...inside);

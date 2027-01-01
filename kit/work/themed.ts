// A list of filaments that nobody has touched goes with the colours of the page.
import { keep, kept } from "./store.ts";

/** What is kept for a list that came with a file. */
const THEIRS = "of a file";

/**
 * Keeps under `storedAs` whether the list came with a file, which looks the same everywhere.
 * `is` says whether all filaments are the usual ones for a dark or a light page and the object
 * is in the first; `put` exchanges them, with `amend`, as that is no step to undo.
 */
export function themed(o: {
  storedAs: string;
  dark: () => boolean;
  is: (dark: boolean) => boolean;
  put: (dark: boolean) => void;
}) {
  return {
    /** When the page begins, when its colours changed, and after undo and redo. */
    follow: (): void => {
      const dark = o.dark();
      if (kept(o.storedAs) !== THEIRS && !o.is(dark) && o.is(!dark)) o.put(dark);
    },
    /** After a file was opened. */
    opened: (): void => {
      keep(o.storedAs, THEIRS);
    },
    /** After the usual list was put in by the program: a first visit, reset, the last one deleted. */
    begun: (): void => {
      keep(o.storedAs, "");
    },
  };
}

// What a program saves, in files, links and the browser, so that every later version can
// read it. The rules are in kit/docs/working-rules.md, the guard in kit/testing/saved.ts.

/** What a file says of itself; `version` is only for people to read. */
export interface Header {
  program: string;
  format: number;
  version: string;
}

/** Turns what one format holds into what the next one holds. */
export type Step<Raw> = (raw: Raw) => Raw;

/**
 * How a program marks and reads what it saves. `steps[0]` turns format 1 into format 2, and
 * so on; the format of today is one more than there are steps. A step works on the raw
 * data alone and uses no list, usual value or type of the program of today, so that it
 * never has to change. After a release no step is changed or taken away.
 *
 * `Raw` is what a file is before anything in it was checked: JSON, or the entries of a ZIP.
 * `read` makes the work out of the raw data of today's format, now or later.
 */
export function saved<Raw, Work>(o: {
  program: string;
  version: string;
  steps: readonly Step<Raw>[];
  read: (raw: Raw) => Work;
}) {
  const format = o.steps.length + 1;
  return {
    format,
    /** What every file begins with. */
    header: (): Header => ({ program: o.program, format, version: o.version }),
    /**
     * The work of a file with this header. Throws, in words for the user, for what is of
     * another program or damaged, and for a newer format: guessing would lose things.
     */
    open: (header: unknown, raw: Raw): Work => {
      const { program, format: its } = (
        typeof header === "object" && header !== null ? header : {}
      ) as Partial<Record<string, unknown>>;
      if (program !== o.program || !isFormat(its))
        throw new Error("This file holds no design of this program.");
      if (its > format) throw new Error("This file needs a newer version of this program.");
      return o.read(o.steps.slice(its - 1).reduce((now, step) => step(now), raw));
    },
  };
}

/** Whether something can be the number of a format. */
export const isFormat = (x: unknown): x is number => Number.isInteger(x) && Number(x) >= 1;

/**
 * The names of what a file had that the design does not have now: from a newer version of
 * the same format, or damaged. Tell the user, or it looks as if nothing was missing.
 */
export const leftOut = (raw: Readonly<Record<string, unknown>>, taken: object): string[] =>
  Object.entries(raw)
    .filter(([key, value]) => !holds((taken as Record<string, unknown>)[key], value))
    .map(([key]) => key);

/** Whether two values hold the same, whatever the order of their names. */
export const same = (a: unknown, b: unknown): boolean => holds(a, b) && holds(b, a);

/** Whether all of `part` is in `all`, which may have more. */
export function holds(all: unknown, part: unknown): boolean {
  if (typeof part !== "object" || part === null || typeof all !== "object" || all === null)
    // 0 and -0 are the same number, and something that is none is the same as itself.
    return all === part || Object.is(all, part);
  if (Array.isArray(part))
    return (
      Array.isArray(all) && all.length === part.length && part.every((p, i) => holds(all[i], p))
    );
  return Object.entries(part).every(([key, value]) =>
    holds((all as Record<string, unknown>)[key], value),
  );
}

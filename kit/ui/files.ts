// Saving and opening files.
import { h } from "./dom.ts";
import type { Say } from "./filament.ts";
import { isPicture } from "./pictures.ts";

/** Hands a file to the browser's downloads. */
export function saveFile(file: { name: string; bytes: Uint8Array<ArrayBuffer> }): void {
  const url = URL.createObjectURL(new Blob([file.bytes]));
  h("a", { href: url, download: file.name }).click();
  // The browser reads the file after this turn.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/**
 * What a file is called, without its ending: what the user typed, with a space in place of
 * the signs a name cannot have, or `usual`. What was typed stays as it is.
 */
export function fileName(typed: string, usual: string): string {
  const clean = (name: string) =>
    name
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[ .]+|[ .]+$/g, "");
  return clean(typed) || clean(usual);
}

/** A file the user picks; undefined when they cancel. */
export function openFile(accept: string): Promise<File | undefined> {
  return new Promise((done) => {
    const input = h("input", { type: "file", accept });
    input.addEventListener("change", () => {
      done(input.files?.[0]);
    });
    input.addEventListener("cancel", () => {
      done(undefined);
    });
    input.click();
  });
}

/** One kind of file a page can open. */
interface Kind {
  /** With their dots, such as ".json"; for pictures whatever the browser knows. */
  endings: readonly string[] | "pictures";
}
/**
 * The files a page can open, said once: for the choice of a file, for what is dropped, and for
 * the message about another one. `kinds` are looked through in their order; `wrong` names them all.
 */
export function openable<K extends string>(kinds: Readonly<Record<K, Kind>>, wrong: string) {
  const all = Object.entries<Kind>(kinds) as [K, Kind][];
  const accept = (...only: K[]) =>
    all
      .filter(([kind]) => only.length === 0 || only.includes(kind))
      .flatMap(([, { endings }]) => (endings === "pictures" ? ["image/*"] : endings))
      .join(",");
  return {
    /** For `openFile`: all of them, or only these kinds. */
    accept,
    /** Which kind a file is; throws `wrong`. */
    kindOf: (file: File): K => {
      const name = file.name.toLowerCase();
      const found = all.find(([, { endings }]) =>
        endings === "pictures" ? isPicture(file) : endings.some((e) => name.endsWith(e)),
      );
      if (!found) throw new Error(wrong);
      return found[0];
    },
  };
}

/** Saves a design, or whatever else, as a file one can read. */
export const saveJson = (name: string, value: unknown): void => {
  saveFile({ name, bytes: new TextEncoder().encode(JSON.stringify(value, null, 2)) });
};

/** What is in a file that `saveJson` wrote. It still has to be checked what it is. */
export async function openJson(file: File): Promise<unknown> {
  try {
    return JSON.parse(await file.text()) as unknown;
  } catch {
    throw new Error("This file holds no design of this program.");
  }
}

/** As many of what was lost are named; the others are only said to be there. */
const NAMED = 6;
/**
 * Says what a file had that this version does not know, if anything; `names` come as the page
 * calls them, or as the file does where it is of a setting that the page has not.
 */
export function tellLost(names: readonly string[], t: Say, say: (text: string) => void): void {
  if (names.length === 0) return;
  const some = names.slice(0, NAMED).join(", ") + (names.length > NAMED ? "…" : "");
  say(t("Not known to this version, so left out or changed: {0}", some));
}

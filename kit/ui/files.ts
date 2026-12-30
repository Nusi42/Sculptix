// Saving and opening files.
import { h } from "./dom.ts";

/** Hands a file to the browser's downloads. */
export function saveFile(file: { name: string; bytes: Uint8Array<ArrayBuffer> }): void {
  const url = URL.createObjectURL(new Blob([file.bytes]));
  h("a", { href: url, download: file.name }).click();
  // The browser reads the file after this turn.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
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

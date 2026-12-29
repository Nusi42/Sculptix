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

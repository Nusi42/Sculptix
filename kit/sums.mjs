// The sums that tell whether a copy of the kit is as it was made.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/** The sum of a text file, the same whatever the checkout's line ends are. */
export const sumOf = (bytes) =>
  createHash("sha256")
    .update(Buffer.from(bytes).toString("latin1").replaceAll("\r\n", "\n"), "latin1")
    .digest("hex");

/** The files of a folder, as paths with slashes, in a fixed order. */
const filesIn = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => !f.isDirectory())
    .map((f) => relative(folder, join(f.parentPath, f.name)).replaceAll("\\", "/"))
    .sort();

/** What is wrong with a copy of the kit, a line for each file. */
export function faults(folder) {
  const { files } = JSON.parse(readFileSync(join(folder, "kit.json"), "utf8"));
  if (typeof files !== "object" || files === null || Object.keys(files).length === 0)
    return ["kit.json names no files"];
  const there = filesIn(folder).filter((f) => f !== "kit.json");
  return [
    ...there.filter((f) => !Object.hasOwn(files, f)).map((f) => `${f} is not of the kit`),
    ...Object.entries(files).flatMap(([f, sum]) =>
      !there.includes(f)
        ? [`${f} is missing`]
        : sumOf(readFileSync(join(folder, f))) === sum
          ? []
          : [`${f} was changed`],
    ),
  ];
}

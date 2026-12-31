// Whether a program and its copy of the kit fit together, where neither the
// compiler nor a test of the program would notice. A newer kit must work as the
// last one did, or fail here: never do less in silence.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

/** What `npm run check` has to run, whatever else it does. */
const CHECKS = [
  "check-version.mjs",
  "check-clean.mjs --all",
  "tsc --noEmit",
  "eslint",
  "node --test",
  "playwright test",
];
/** The letters of fonts that others made, and what these ask to be shown with them. */
const FONTS = "kit/print/fonts.ts";
const LICENSES = "kit/print/font-licenses.ts";
const slashes = (path) => path.replaceAll("\\", "/");

/** What an npm script runs, with the scripts it calls written out. */
export function spelledOut(scripts, name, seen = []) {
  if (seen.includes(name) || scripts[name] === undefined) return "";
  return scripts[name].replace(/npm (?:run )?([\w:-]+)/g, (_, called) =>
    spelledOut(scripts, called, [...seen, name]),
  );
}

/** The style names a file uses that the kit gave up, each with what to do instead. */
export function goneNames(file, text, gone) {
  return Object.entries(gone).filter(([name]) =>
    name.startsWith("--")
      ? new RegExp(`${name}(?![\\w-])`).test(text)
      : file.endsWith(".css")
        ? new RegExp(`\\${name}(?![\\w-])`).test(text)
        : // In the page and its code, as a word in a string.
          new RegExp(`(["'\`])[^"'\`\\n]*(?<![\\w-])${name.slice(1)}(?![\\w-])[^"'\`\\n]*\\1`).test(
            text,
          ),
  );
}

/** Every file of the kit that the program's code imports, directly or through another. */
export function usedParts(root, files) {
  const used = new Set();
  const visit = (file) => {
    const code = readFileSync(join(root, file), "utf8");
    for (const [, from] of code.matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g)) {
      const to = slashes(relative(root, join(root, dirname(file), from)));
      if (!to.startsWith("kit/") || used.has(to) || !existsSync(join(root, to))) continue;
      used.add(to);
      visit(to);
    }
  };
  files.forEach(visit);
  return used;
}

/** The text of a document as one line, without its marks. */
const plain = (text) =>
  text
    .replace(/^\s*(?:[-*]|\d+\.)\s+/gm, "")
    .replace(/[*`]/g, "")
    .replace(/\s+/g, " ");
/** A sentence shorter than this can be the same by chance. */
const SENTENCE = 50;

/** What a program's document says again although the shared one says it, word for word. */
export function saidAgain(own, shared) {
  const all = plain(own);
  const headings = new Set(own.match(/^##+ .+$/gm));
  return [
    ...(shared.match(/^##+ .+$/gm) ?? []).filter((h) => headings.has(h)),
    ...[...shared.matchAll(/^- (\*\*[^*]+\*\*)/gm)].map((m) => m[1]).filter((b) => own.includes(b)),
    ...shared
      .split(/\n\s*\n|^(?=- )/m)
      .flatMap((block) =>
        plain(block)
          .trim()
          .split(/(?<=[.:;]) /),
      )
      .filter((line) => line.length >= SENTENCE && all.includes(line)),
  ];
}

/** The program's documents that name one of the kit's, and how they do. */
export const DOCUMENTS = [
  { own: "CLAUDE.md", shared: "working-rules.md", line: true },
  { own: "CONTRIBUTING.md", shared: "contributing.md" },
  { own: "docs/releasing.md", shared: "releasing.md" },
];

/**
 * Whether the program's documents name the kit's and leave to them what they say, a line
 * for each fault. `docs` is where the kit's lie, as the program writes it.
 */
export function looseDocuments(root, docs = "kit/docs", documents = DOCUMENTS) {
  const read = (name) => readFileSync(join(root, name), "utf8");
  return documents.flatMap(({ own, shared, line }) => {
    if (!existsSync(join(root, own))) return [`${own} is missing`];
    const text = read(own);
    const at = `${docs}/${shared}`;
    const named = line ? text.split(/\r?\n/).includes(`@${at}`) : text.includes(at);
    return [
      ...(named ? [] : [`${own} does not name ${line ? "@" : ""}${at}${line ? " in a line" : ""}`]),
      ...documents.flatMap((d) =>
        saidAgain(text, read(`${docs}/${d.shared}`)).map(
          (found) => `${own} repeats what ${docs}/${d.shared} says: ${found}`,
        ),
      ),
    ];
  });
}

/**
 * What does not fit, a line each.
 *
 * @param {string} root the program's folder, with the kit in kit/
 * @param {{ gone: Record<string, string>, messages: Record<string, readonly string[]>,
 *   languages: readonly string[] }} kit
 * @returns {string[]}
 */
export function misfits(root, { gone, messages, languages }) {
  const out = [];
  const read = (name) => readFileSync(join(root, name), "utf8");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const tracked = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
    .split("\0")
    .filter((f) => f !== "" && !f.startsWith("kit/") && existsSync(join(root, f)));

  // Files that have to lie in the program itself. Git does not say so when there is no
  // hook, or when it may not run it.
  const placed = join(root, "kit", "placed");
  for (const f of readdirSync(placed, { recursive: true, withFileTypes: true })) {
    if (f.isDirectory()) continue;
    const from = join(f.parentPath, f.name);
    const name = slashes(relative(placed, from));
    const lines = (file) => readFileSync(file, "utf8").trim().split(/\r?\n/);
    if (!tracked.includes(name)) out.push(`${name} is missing: copy it from kit/placed/`);
    else if (
      name === ".gitattributes"
        ? lines(from).some((line) => !lines(join(root, name)).includes(line))
        : lines(from).join("\n") !== lines(join(root, name)).join("\n")
    )
      out.push(`${name} is not as in kit/placed/: copy it from there`);
    else if (
      name.startsWith(".githooks/") &&
      git("ls-files", "-s", "--", name).startsWith("100644")
    )
      out.push(`${name} is not executable: git update-index --chmod=+x ${name}`);
  }
  out.push(...looseDocuments(root));

  // A sample that only lies in this folder is missing in every other.
  for (const f of git("ls-files", "-z", "-oi", "--exclude-standard", "--", "tests/saved").split(
    "\0",
  ))
    if (f !== "") out.push(`${f} is ignored by git: samples of saved files belong into it`);

  // The guards let this address through because it is public: the README says which it is.
  const { website } = tracked.includes("kit.config.json")
    ? JSON.parse(read("kit.config.json"))
    : {};
  if (website && !(tracked.includes("README.md") && read("README.md").includes(website)))
    out.push(`README.md does not name the website of kit.config.json, ${website}`);

  const { scripts = {} } = JSON.parse(read("package.json"));
  const all = spelledOut(scripts, "check");
  for (const check of CHECKS)
    if (!all.includes(check)) out.push(`"npm run check" does not run ${check}`);
  if (!tracked.includes("tsconfig.json") || !/"kit"/.test(read("tsconfig.json")))
    out.push('tsconfig.json does not include "kit"');

  // Files of the kit that are named somewhere, but are not there any more.
  const texts = tracked.filter((f) => /\.(ts|mjs|js|json|css|html|md|ps1|yml)$|^\.git/.test(f));
  for (const file of texts)
    for (const [path] of read(file).matchAll(/(?<![\w./-])kit\/[\w./-]+\.[a-z0-9]+(?![\w-])/g))
      if (!existsSync(join(root, path))) out.push(`${file} names ${path}, which is not there`);

  // Style names: a class that lost its rule only looks wrong.
  const page = tracked.filter((f) => /^app\/.*\.(ts|css|html)$/.test(f));
  for (const file of page)
    for (const [name, instead] of goneNames(file, read(file), gone))
      out.push(`${file} uses ${name}, which the kit no longer has: ${instead}`);
  const styles = [...page, ...readdirSync(join(root, "kit", "ui")).map((f) => `kit/ui/${f}`)].map(
    read,
  );
  const known = new Set(
    styles.flatMap((s) => [...s.matchAll(/(--[\w-]+)["']?\s*[:,]/g)].map((m) => m[1])),
  );
  for (const [i, file] of page.entries())
    for (const [, name] of styles[i].matchAll(/var\((--[\w-]+)\)/g))
      if (!known.has(name)) out.push(`${file} uses var(${name}), which nothing sets`);

  // What the kit says to the user, in every language: from its own words, or the app's.
  const code = tracked.filter((f) => /^(app|engine)\/.*\.ts$/.test(f) && !f.endsWith(".test.ts"));
  const used = usedParts(root, code);
  if (used.has(FONTS) && !used.has(LICENSES))
    out.push(`${LICENSES} is not used: a page that draws with the fonts shows their licences`);
  const said = Object.entries(messages).flatMap(([part, lines]) =>
    [...used].some((f) => f.endsWith(`/${part}.ts`)) ? lines : [],
  );
  const withWords = used.has("kit/ui/words.ts") || code.some((f) => read(f).includes("kit/words/"));
  if (used.has("kit/ui/lang.ts") && !withWords)
    for (const language of languages) {
      if (language === "en") continue;
      const file = `app/lang/${language}.json`;
      const words = existsSync(join(root, file)) ? JSON.parse(read(file)) : {};
      for (const line of said)
        if (!words[line]) out.push(`${file} does not translate "${line}", nor is kit/words/ used`);
    }
  return out;
}

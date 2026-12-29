#!/usr/bin/env node
// Fetches the AI models into models/ (gitignored) and checks them by their
// hash: `npm run models`. The build puts them into the page. A file that is
// there and right is kept, so only the first run needs a network.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const models = JSON.parse(readFileSync(new URL("models.json", import.meta.url), "utf8"));
const folder = new URL("../models/", import.meta.url);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

mkdirSync(folder, { recursive: true });
await Promise.all(
  Object.values(models).map(async ({ file, from, sha256 }) => {
    const target = new URL(file, folder);
    if (existsSync(target) && hash(readFileSync(target)) === sha256) return;
    console.log(`models: fetching ${file}`);
    const answer = await fetch(from);
    if (!answer.ok) throw new Error(`${file}: ${answer.status} ${answer.statusText}`);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    if (hash(bytes) !== sha256) throw new Error(`${file}: not the file that was pinned`);
    const part = new URL(`${file}.part`, folder);
    writeFileSync(part, bytes);
    renameSync(part, target);
  }),
);
console.log("models: complete");

#!/usr/bin/env node
// Prints the settings of this repository (lib/config.mjs) as JSON for the
// PowerShell scripts, in plain ASCII, as Windows PowerShell 5.1 needs it.
import { CONFIG } from "./lib/config.mjs";

const escaped = (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
console.log(JSON.stringify(CONFIG).replace(/[^ -~]/g, escaped));

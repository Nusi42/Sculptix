import { defineConfig } from "@playwright/test";
import { GPU, recordings } from "../../kit/config/playwright.ts";

// Brushes redraw the relief all the time: without the graphics card that takes a second each.
export default defineConfig(recordings, { use: { launchOptions: GPU } });

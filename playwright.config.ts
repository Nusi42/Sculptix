import { defineConfig } from "@playwright/test";
import { GPU, pageTests } from "./kit/config/playwright.ts";

export default defineConfig(pageTests, {
  timeout: 60_000,
  workers: "25%",
  expect: { timeout: 15_000 },
  use: {
    viewport: { width: 1100, height: 700 },
    contextOptions: { reducedMotion: "reduce" },
    launchOptions: GPU,
  },
});

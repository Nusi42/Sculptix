import { defineConfig } from "@playwright/test";
import { GPU, pageTests } from "./kit/config/playwright.ts";

export default defineConfig(pageTests, {
  // The longest build a dozen prints, which a busy computer needs a minute for.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    // What is saved has to be built first, which takes longer than the usual 5 s.
    actionTimeout: 30_000,
    viewport: { width: 1100, height: 700 },
    contextOptions: { reducedMotion: "reduce" },
    launchOptions: GPU,
  },
});

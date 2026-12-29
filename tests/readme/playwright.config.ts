import { defineConfig } from "@playwright/test";

// `npm run readme:media` records the README's animations into docs/media. It is no test and not
// part of `npm run check`; look at the files before committing them.
export default defineConfig({
  testDir: ".",
  testMatch: "*.readme.ts",
  outputDir: "../../test-results/readme",
  fullyParallel: true,
  workers: 3,
  timeout: 120_000,
  reporter: "list",
  use: {
    actionTimeout: 5_000,
    browserName: "chromium",
    viewport: { width: 1280, height: 740 },
    locale: "en-GB",
    colorScheme: "light",
  },
});

import { defineConfig } from "@playwright/test";

// The tests open the built page (dist/) in Chromium. The page is one file, so no server is needed
// and several checkouts can test at once.
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  outputDir: "test-results",
  fullyParallel: true,
  reporter: "list",
  use: {
    actionTimeout: 5_000,
    viewport: { width: 1280, height: 800 },
    locale: "en-GB",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});

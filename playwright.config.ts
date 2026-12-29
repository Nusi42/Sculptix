import { defineConfig } from "@playwright/test";

// The tests open the built page (dist/) in Chromium. The page is one file, so no server is needed
// and several checkouts can test at once.
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  outputDir: "test-results",
  fullyParallel: true,
  timeout: 60_000,
  workers: "25%",
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    actionTimeout: 5_000,
    // Uses the graphics card if there is one: without it every point of the 3D view costs time.
    launchOptions: {
      args: [
        "--enable-gpu",
        "--ignore-gpu-blocklist",
        ...(process.platform === "win32" ? ["--use-angle=d3d11"] : []),
      ],
    },
    viewport: { width: 1100, height: 700 },
    contextOptions: { reducedMotion: "reduce" },
    locale: "en-GB",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});

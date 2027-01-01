// Settings for Playwright that the programs share: their tests and their README's recordings.
import type { PlaywrightTestConfig } from "@playwright/test";

/** Uses the graphics card if there is one, for pages where every point drawn costs time. */
export const GPU = {
  args: [
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    ...(process.platform === "win32" ? ["--use-angle=d3d11"] : []),
  ],
};

/**
 * The tests open the built page (dist/) in Chromium. The page is one file, so no
 * server is needed and several checkouts can test at once.
 */
export const pageTests: PlaywrightTestConfig = {
  testDir: "tests",
  testMatch: "*.spec.ts",
  outputDir: "test-results",
  fullyParallel: true,
  reporter: "list",
  // Each page computes in workers of its own, besides the drawing: as many browsers as
  // Playwright starts by itself keep each other waiting until tests run out of time.
  workers: "20%",
  // With many browsers at once a solid can take longer than the usual 5 s.
  expect: { timeout: 15_000 },
  use: {
    browserName: "chromium",
    actionTimeout: 5_000,
    viewport: { width: 1280, height: 800 },
    locale: "en-GB",
  },
};

/**
 * `npm run readme:media` records the README's animations into docs/media. It is no
 * test and not part of `npm run check`; look at the files before committing them.
 */
export const recordings: PlaywrightTestConfig = {
  testDir: ".",
  testMatch: "*.readme.ts",
  outputDir: "../../test-results/readme",
  fullyParallel: true,
  workers: 3,
  timeout: 240_000,
  reporter: "list",
  use: {
    browserName: "chromium",
    actionTimeout: 20_000,
    viewport: { width: 1280, height: 740 },
    locale: "en-GB",
    colorScheme: "light",
    launchOptions: GPU,
  },
};

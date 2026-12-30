// Copyright 2026 Oleksandr Maslov
// SPDX-License-Identifier: Apache-2.0

import { defineConfig, devices } from "@playwright/test";
import { DOORS } from "./e2e/fixtures/ports.ts";

/*
 * The whole app in a browser, built like the site.
 *
 *   npm run e2e                 everything that needs no keyboard
 *   npm run e2e -- keys         one file
 *   npm run e2e -- --project=zmk   against real ZMK, see e2e/README.md
 *
 * A Chrome that is already there can be used: WAFER_CHROME=/usr/bin/google-chrome
 */
const PORT = 4610;
/** Where the stand-in for GitHub listens, see outside.spec.ts. */
const GITHUB = "http://127.0.0.1:4611";
const isCI = Boolean(process.env.CI);
const executablePath = process.env.WAFER_CHROME;
const chrome = {
  ...devices["Desktop Chrome"],
  viewport: { width: 1440, height: 900 },
  // The wafer stands still. A machine without a graphics chip draws it so slowly
  // that everything else waits, and wafer.spec.ts looks at it on its own.
  contextOptions: { reducedMotion: "reduce" as const },
  ...(executablePath && { launchOptions: { executablePath } }),
};

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  // Once more for a slow machine. A test that needs it is named in the report.
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : undefined,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npm run build:e2e && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !isCI,
    timeout: 180_000,
    env: {
      VITE_GITHUB_API: GITHUB,
      VITE_GITHUB_CLIENT_ID: "Iv1.stand-in",
      VITE_WAFER_STUDIO_PORTS: DOORS,
    },
  },
  projects: [
    { name: "chrome", testIgnore: /zmk\//, use: chrome },
    // Firefox has a cable since version 151. Safari has none, and has to say so.
    {
      name: "firefox",
      testMatch: /start\.spec/,
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "safari",
      testMatch: /start\.spec/,
      use: { ...devices["Desktop Safari"] },
    },
    // One keyboard at a time: every test flashes and unplugs it.
    {
      name: "zmk",
      testMatch: /zmk\/.*\.spec/,
      fullyParallel: false,
      timeout: 120_000,
      use: chrome,
    },
  ],
});

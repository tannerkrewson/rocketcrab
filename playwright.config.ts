import { defineConfig, devices } from "@playwright/test";

// E2E tests against the root `dev` stack: Nova on 2722, the separate runtime
// origin on 2723, and the local Worker behind Vite's /api proxy.

// Tests tagged @chromium cover app logic that doesn't vary by engine, or the
// desktop-only arena. Everything else runs in all three engines.
const CHROMIUM_ONLY = /@chromium/;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  // Vite's first request in a cold dev server compiles several routes. Three
  // browser projects hitting it concurrently can exceed the 5 s default even
  // though the app is healthy; a 15 s assertion window removes that false
  // failure without masking product timeouts (tests are still capped at 30 s).
  expect: { timeout: 15_000 },
  use: {
    baseURL: "http://localhost:2722",
    trace: "retain-on-failure",
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Without a GPU, Chromium draws the WebGL background in software and
        // starves the page: each click took a second on the CI runner. Firefox
        // already runs without WebGL there.
        launchOptions: { args: ["--disable-3d-apis"] },
      },
    },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, grepInvert: CHROMIUM_ONLY },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, grepInvert: CHROMIUM_ONLY },
  ],
  // Bound parallel browser memory use locally and in CI.
  workers: 3,
  webServer: {
    command: "npm run dev",
    env: { VITE_NOVA_LOCAL_ICE: "1" },
    // Answers 403 only once Vite and the Worker behind its proxy are both up.
    url: "http://localhost:2722/api/relay",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

import { defineConfig } from "@playwright/test";

// Run against an app already serving at E2E_BASE_URL (default http://localhost:3100) on a disposable database.
// See e2e/sprint-2x2.spec.ts for what the run needs (TEACHER_CODE on the server, E2E_TEACHER_CODE here).
export default defineConfig({
  testDir: "./e2e",
  timeout: 10 * 60 * 1000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./e2e/test-results",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    viewport: { width: 1366, height: 768 },
    trace: "off",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});

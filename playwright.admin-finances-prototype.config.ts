import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "admin-finances-prototype.spec.ts",
  outputDir: "test-results/admin-finances-prototype",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:3017",
    trace: "retain-on-failure",
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? {
          launchOptions: {
            executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
          },
        }
      : {}),
  },
  webServer: {
    command: "node --import tsx scripts/test-admin-finances-prototype-server.tsx",
    url: "http://127.0.0.1:3017",
    reuseExistingServer: false,
    timeout: 120000,
  },
});

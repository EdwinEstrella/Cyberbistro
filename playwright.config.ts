import { defineConfig } from "@playwright/test";

// These specs cover the local SQLite store, which Desktop only uses until everything is uploaded.
process.env.CLOUDIX_DATA_MODE ??= "local";

export default defineConfig({
  testDir: "./test",
  testMatch: /.*(\.e2e\.spec|\.spec)\.ts/,
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  reporter: "list",
  use: {
    trace: "retain-on-failure",
  },
});

import { defineConfig } from "@playwright/test";

const port = Number(process.env.PORT ?? 3210);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  fullyParallel: true,
  workers: 2,
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
    ...(process.env.CI ? {} : { channel: "chrome" }),
  },
  webServer: {
    command: `npm run migrate && npm run start -- --port ${port}`,
    url: `http://localhost:${port}`,
    env: {
      PORT: String(port),
      DEMO: "1",
      INSECURE_COOKIE: "1",
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/postgres",
    },
  },
});

import { defineConfig } from "@playwright/test";

/** Set this to test a site that is already running, such as the live demo. */
const site = process.env.BASE_URL;
const port = Number(process.env.PORT ?? 3210);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  fullyParallel: true,
  workers: 2,
  use: {
    baseURL: site ?? `http://localhost:${port}`,
    trace: "retain-on-failure",
    deviceScaleFactor: 1.5,
    ...(process.env.CI ? {} : { channel: "chrome" }),
  },
  ...(site
    ? {}
    : {
        webServer: {
          command: `npm run migrate && npm run start -- --port ${port}`,
          url: `http://localhost:${port}`,
          env: {
            PORT: String(port),
            DEMO: "1",
            INSECURE_COOKIE: "1",
            DATABASE_URL:
              process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/postgres",
          },
        },
      }),
});

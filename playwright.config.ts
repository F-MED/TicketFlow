import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:41783";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL,
    channel: process.env.LOCAL_CHROME ? "chrome" : undefined,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node dist/server/main.js",
    url: `${baseURL}/health`,
    env: {
      DB_PATH: ":memory:",
      CAPACITY: "2",
      PORT: "41783",
      HOST: "127.0.0.1",
      PUBLIC_ORIGIN: baseURL,
    },
  },
});

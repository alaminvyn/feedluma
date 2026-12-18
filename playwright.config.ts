import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 25_000,
  workers: 2,
  use: {
    ...devices["Desktop Chrome"],
    launchOptions: process.env.FEEDLUMA_CHROME ? { executablePath: process.env.FEEDLUMA_CHROME } : {},
  },
  projects: [
    { name: "reviewer-preview", testMatch: "reviewer.spec.ts", use: { baseURL: "http://127.0.0.1:5178" } },
    { name: "finalized-rpc-fixture", testMatch: "finality.spec.ts", use: { baseURL: "http://127.0.0.1:5179" } },
  ],
  webServer: [
    {
      command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5178 --strictPort --bypass-lock",
      url: "http://127.0.0.1:5178",
      env: { VITE_FEEDLUMA_ADJUDICATOR: "", VITE_FEEDLUMA_REGISTRY: "" },
    },
    {
      command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5179 --strictPort --bypass-lock",
      url: "http://127.0.0.1:5179",
      env: {
        VITE_FEEDLUMA_ADJUDICATOR: "0x0000000000000000000000000000000000000101",
        VITE_FEEDLUMA_REGISTRY: "0x0000000000000000000000000000000000000102",
      },
    },
  ],
});

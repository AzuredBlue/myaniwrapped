import { defineConfig } from "@playwright/test"

export default defineConfig({
  timeout: 90_000,
  testDir: "./browser",
  testMatch: "*.pw.ts",
  use: { baseURL: "http://127.0.0.1:4173", browserName: "chromium" },
  webServer: {
    command: "npx vite preview --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
  },
})

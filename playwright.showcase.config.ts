import { defineConfig, devices } from '@playwright/test';

/** Regenerates the README screenshots and GIF: `npm run showcase`. Not part of the test suite. */
const PORT = 4174;

export default defineConfig({
  testDir: './showcase',
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1 } }],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});

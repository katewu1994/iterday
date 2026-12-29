import { defineConfig, devices } from '@playwright/test';

// Keep CI on Chromium. The same isolated suite can also exercise WebKit,
// including browsers that use the date polyfill.
const webkit = process.env.PLAYWRIGHT_CHANNEL === 'webkit';
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  // A fresh CI runner also pays the emulators' first-request startup cost.
  expect: { timeout: process.env.GITHUB_ACTIONS === 'true' ? 15000 : 5000 },
  use: {
    baseURL: 'http://127.0.0.1:5174',
    ...(webkit
      ? { browserName: 'webkit' as const }
      : { channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome' }),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices[webkit ? 'Desktop Safari' : 'Desktop Chrome'],
        viewport: { width: 1440, height: 1000 },
      },
    },
    {
      name: 'mobile',
      use: { ...devices['iPhone 13'], defaultBrowserType: webkit ? 'webkit' : 'chromium' },
    },
  ],
  webServer: {
    command:
      process.env.ITERDAY_E2E_BUILD === 'true'
        ? 'npm run preview -- --port 5174'
        : 'npm run dev -- --host 127.0.0.1 --port 5174',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: false,
  },
});

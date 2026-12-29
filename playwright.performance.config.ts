import { defineConfig } from '@playwright/test';
if (process.env.ITERDAY_PERFORMANCE_ISOLATED !== '1')
  throw new Error('Use npm run test:performance to create an isolated demo workspace.');
export default defineConfig({
  testDir: './tests/performance',
  ...(process.env.ITERDAY_REPEAT_TEAM === '1'
    ? { testMatch: '**/team-crud.spec.ts', repeatEach: 3 }
    : {}),
  workers: 1,
  fullyParallel: false,
  timeout: 300000,
  expect: { timeout: 15000 },
  use: {
    baseURL: 'http://127.0.0.1:5284',
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome',
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build:emulator && npm run preview -- --port 5284',
    url: 'http://127.0.0.1:5284',
    reuseExistingServer: false,
  },
});

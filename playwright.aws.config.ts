import { defineConfig, devices } from '@playwright/test';

/**
 * Real browser against the app running in live mode against the REAL AWS backend.
 * Start the app yourself first (npm run build && npm start, with .env.local set for live mode),
 * export E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD in your shell, then: npm run test:e2e:aws
 * Read-only: it signs in, reads AU938472, asks the assistant one question and signs out.
 */
export default defineConfig({
  testDir: './e2e/aws',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/aws' }]],
  outputDir: 'test-results/aws-browser',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    timezoneId: 'Australia/Sydney',
    locale: 'en-AU',
  },
  projects: [{ name: 'chromium-real-aws', use: { ...devices['Desktop Chrome'] } }],
});

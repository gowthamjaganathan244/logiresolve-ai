import { defineConfig, devices } from '@playwright/test';

/**
 * Live mode against a local mock of Cognito and the deployed API routes (e2e/live/mock-aws.mjs).
 * Proves the app's sign-in, session, proxy and integration behaviour end to end in a real browser.
 * It does NOT prove the real AWS API's response shapes: see playwright.aws.config.ts for that.
 *
 * Build first: npm run build:live   (NEXT_PUBLIC_APP_MODE=live, output in .next-live)
 */
const PORT = Number(process.env.E2E_LIVE_PORT ?? 3200);
const MOCK = Number(process.env.E2E_MOCK_PORT ?? 4599);
const mock = `http://127.0.0.1:${MOCK}`;

export default defineConfig({
  testDir: './e2e/live',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/live' }]],
  outputDir: 'test-results/live',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', timezoneId: 'Australia/Sydney', locale: 'en-AU' },
  projects: [{ name: 'chromium-live-mock', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `node e2e/live/mock-aws.mjs`,
      url: `${mock}/__mock/stats`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { PORT: String(MOCK), MOCK_TOKEN_TTL_S: '125' },
    },
    {
      command: `npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NEXT_DIST_DIR: '.next-live',
        NEXT_PUBLIC_APP_MODE: 'live',
        LOGIRESOLVE_API_BASE_URL: `${mock}/v1`,
        LOGIRESOLVE_API_TIMEOUT_MS: '3000',
        COGNITO_USER_POOL_ID: 'ap-southeast-2_MockPool1',
        COGNITO_CLIENT_ID: 'mockwebclient000000000000',
        COGNITO_IDP_ENDPOINT: `${mock}/cognito/`,
        COGNITO_ISSUER: `${mock}/issuer`,
        COGNITO_JWKS_URI: `${mock}/issuer/.well-known/jwks.json`,
        // Test-only value, not a real secret.
        SESSION_SECRET: 'e2e-only-session-secret-not-for-real-use-0123456789',
        AUTH_ATTEMPTS_PER_5_MIN: '1000',
      },
    },
  ],
});

import { defineConfig, devices } from '@playwright/test';

/**
 * `next dev` in live mode against the local AWS mock: signs in as each role, opens every page and
 * fails on browser console errors, React warnings or the Next.js dev issue indicator.
 *   npx playwright test -c playwright.devcheck.config.ts
 */
const PORT = Number(process.env.E2E_DEV_PORT ?? 3300);
const MOCK = Number(process.env.E2E_DEV_MOCK_PORT ?? 4699);
const mock = `http://127.0.0.1:${MOCK}`;

export default defineConfig({
  testDir: './e2e/dev',
  timeout: 240_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/devcheck' }]],
  outputDir: 'test-results/devcheck',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', timezoneId: 'Australia/Sydney', locale: 'en-AU' },
  projects: [{ name: 'chromium-dev-console', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `node e2e/live/mock-aws.mjs`,
      url: `${mock}/__mock/stats`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { PORT: String(MOCK), MOCK_TOKEN_TTL_S: '125' },
    },
    {
      command: `npx next dev -p ${PORT}`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NEXT_DIST_DIR: '.next-devcheck',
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

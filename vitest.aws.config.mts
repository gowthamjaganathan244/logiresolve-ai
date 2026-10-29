import { defineConfig } from 'vitest/config';
import path from 'node:path';

/**
 * Contract checks against the REAL deployed AWS API (npm run test:aws). Skipped unless test
 * credentials are exported in your shell; see src/tests/aws/deployed-api.test.ts.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      'server-only': path.resolve(import.meta.dirname, 'src/tests/stubs/server-only.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/tests/aws/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    env: { TZ: 'Australia/Sydney' },
  },
});

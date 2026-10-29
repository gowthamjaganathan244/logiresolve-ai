import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '../src'),
      // ../aws/staff-api/index.mjs (the deployed staff Lambda) resolves the SDK from this package in tests.
      '@aws-sdk/client-dynamodb': path.resolve(import.meta.dirname, 'node_modules/@aws-sdk/client-dynamodb'),
      '@aws-sdk/lib-dynamodb': path.resolve(import.meta.dirname, 'node_modules/@aws-sdk/lib-dynamodb'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: { TZ: 'Australia/Sydney' },
  },
});

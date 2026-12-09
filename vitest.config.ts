import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Unit, property and integration tests run in Node. Browser flows are covered
// by Playwright (tests/e2e), which Vitest ignores.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/{unit,property,integration}/**/*.test.ts'],
    testTimeout: 60_000,
  },
});

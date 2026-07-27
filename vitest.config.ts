import { defineConfig } from 'vitest/config';

// Pure-logic tests for the Sudoku engine — no DOM, fast node environment.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['{sudoku,lib}/**/*.test.ts'],
  },
});

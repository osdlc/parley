import { defineConfig } from 'vitest/config'

/**
 * The conformance suite: black-box tests of the parley command line, its server and its files.
 * `PARLEY_CMD` picks the parley under test (conformance/README.md).
 */
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['**/*.test.ts'],
    // Each test spawns the CLI or a server; a compiled binary under test may start slower.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})

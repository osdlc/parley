import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

const src = (file: string) => fileURLToPath(new URL(`src/${file}`, import.meta.url))

/**
 * The unit tests: every `tests/*.test.ts`, and the runnable examples in `examples/*.test.ts`. The
 * browser tests are `tests/*.spec.ts` and run under Playwright (tests/playwright.config.ts).
 */
export default defineConfig({
  // The examples import the package by name, as a user does; here the names run against `src/`.
  // tsconfig.json maps the same names for `tsc`.
  resolve: {
    alias: [
      { find: /^@osdlc\/parley\/page$/, replacement: src('page.ts') },
      { find: /^@osdlc\/parley\/server$/, replacement: src('server.ts') },
      { find: /^@osdlc\/parley$/, replacement: src('index.ts') },
    ],
  },
  test: {
    include: ['tests/**/*.test.ts', 'examples/**/*.test.ts'],
    // Builds the CLI that the tests spawn.
    globalSetup: ['tests/cli-build.ts'],
    setupFiles: ['tests/state-home.ts'],
    // The default 5 s fails tests that spawn the CLI, run `npm pack`, wait on a file watcher or
    // run the checker over every example once the machine is loaded. The slowest test without
    // its own timeout takes about 4 s, so 15 s is about 3.7x. A test that holds a lock sets its
    // own, larger, timeout.
    testTimeout: 15_000,
    hookTimeout: 15_000,
    // `pnpm run coverage` prints a summary and a per-file table of `src/`. There is no threshold.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'text'],
    },
  },
})

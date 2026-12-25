import { defineConfig } from '@playwright/test'

/**
 * The browser tests: every `tests/*.spec.ts`. Each file launches its own Chromium. The unit tests
 * are `tests/*.test.ts` and run under vitest (vitest.config.ts). The config sits in `tests/`, not at
 * the package root, so `test:browser` passes it with `--config`; paths here are relative to this
 * folder.
 */
export default defineConfig({
  testDir: '.',
  // Failure traces and screenshots, at the package root with the rest of the build output.
  outputDir: '../test-results',
  testMatch: '*.spec.ts',
  globalSetup: './e2e-setup.ts',
  // A test that drives a browser or holds a lock sets its own, larger, timeout.
  timeout: 15_000,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'line' : 'list',
})

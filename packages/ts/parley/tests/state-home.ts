/**
 * Runs before every test file (`setupFiles` in vitest.config.ts; tests/playwright.config.ts does the
 * same for the browser tests): a server records itself under the user's state directory, so
 * point XDG_STATE_HOME, and XDG_CONFIG_HOME for the identity, at temp folders. Spawned CLIs inherit it.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll } from 'vitest'

const state = mkdtempSync(join(tmpdir(), 'parley-state-'))
process.env['XDG_STATE_HOME'] = state
// A server reads the user's identity (lib/identity.ts), and makes one on first use.
const config = mkdtempSync(join(tmpdir(), 'parley-config-'))
process.env['XDG_CONFIG_HOME'] = config
afterAll(() => {
  rmSync(state, { recursive: true, force: true })
  rmSync(config, { recursive: true, force: true })
})

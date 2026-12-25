/**
 * Playwright's global setup, the browser tests' counterpart of `state-home.ts`: a server records
 * itself under the user's state directory, so point XDG_STATE_HOME, and XDG_CONFIG_HOME for the identity, at temp folders. The workers
 * and the CLIs they spawn inherit it. The returned function removes it after the run.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export default function setup(): () => void {
  const state = mkdtempSync(join(tmpdir(), 'parley-state-'))
  process.env['XDG_STATE_HOME'] = state
  // A server reads the user's identity (lib/identity.ts), and makes one on first use.
  const config = mkdtempSync(join(tmpdir(), 'parley-config-'))
  process.env['XDG_CONFIG_HOME'] = config
  return () => {
    rmSync(state, { recursive: true, force: true })
    rmSync(config, { recursive: true, force: true })
  }
}

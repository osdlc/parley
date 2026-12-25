/** The user's parley state folder: `$XDG_STATE_HOME/parley`, else `~/.local/state/parley`. */
// Not fleet: parley is a standalone package, and its state path is plain XDG on every platform.
// oxlint-disable-next-line no-restricted-imports
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'

export function stateDir(): string {
  const xdg = process.env['XDG_STATE_HOME']
  return join(xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.local', 'state'), 'parley')
}

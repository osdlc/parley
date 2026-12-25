/**
 * Is the process behind a server record a parley server? A pid can be reused, and `alive` cannot
 * tell. The check asks the recorded port for `/whoami`, which a parley server answers with its own
 * pid and folder. That works for a standalone binary too, whose command line need not name parley.
 * A server from before `/whoami` answers 404; then the command line of the pid is read with `ps`
 * and must hold `parley` and `serve`.
 */
import { spawnRunner } from '@osdlc/command-seam'

import type { ServerInfo, ServerRecord } from './answers-file.ts'

/** `yes` it is, `no` it is not, `unknown` nothing answered well enough to say. */
export type Check = 'yes' | 'no' | 'unknown'

const PROBE_MS = 2000

/** The server's address: an IPv6 host in brackets. */
export const serverBase = (s: ServerInfo) =>
  `http://${s.host.includes(':') ? `[${s.host}]` : s.host}:${s.port}`

function viaPs(pid: number): Check {
  const r = spawnRunner('ps').run(['-p', String(pid), '-o', 'command='], {
    cwd: process.cwd(),
    timeoutMs: 5000,
  })
  if (r.neverExited) return 'unknown'
  if (r.exitCode !== 0 || !r.stdout.trim()) return r.exitCode === 1 ? 'no' : 'unknown'
  return /\bserve\b/.test(r.stdout) && /parley/i.test(r.stdout) ? 'yes' : 'no'
}

export async function checkServer(s: ServerRecord): Promise<Check> {
  const query = s.token ? `?t=${encodeURIComponent(s.token)}` : ''
  let r: Response
  try {
    r = await fetch(`${serverBase(s)}/whoami${query}`, { signal: AbortSignal.timeout(PROBE_MS) })
  } catch (e) {
    // Nothing listens on the recorded port: whatever has the pid, it is not that server.
    return (e as { cause?: { code?: string } }).cause?.code === 'ECONNREFUSED' ? 'no' : 'unknown'
  }
  if (r.status === 404) return viaPs(s.pid)
  if (!r.ok) return 'unknown'
  try {
    const who = (await r.json()) as { parley?: unknown; pid?: unknown; dir?: unknown }
    return who.parley === 'server' && who.pid === s.pid && who.dir === s.dir ? 'yes' : 'no'
  } catch {
    return 'no'
  }
}

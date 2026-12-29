/**
 * The run's check that it leaves no server behind. Setup names a file that `serve` (lib.ts) adds a
 * line to for each server it starts. Teardown stops any of them still running, such as one whose
 * worker was killed, and fails the run with their pids.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { spawnRunner } from '@osdlc/command-seam'

interface Started {
  pid: number
  /** The arguments after the program, as `ps` prints them. */
  args: string
}

export default function setup(): () => Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'parley-conform-run-'))
  const ledger = join(dir, 'servers.jsonl')
  writeFileSync(ledger, '')
  // The workers inherit it.
  process.env['PARLEY_CONFORM_SERVERS'] = ledger
  return async () => {
    const left = readFileSync(ledger, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Started)
      .filter(stillRuns)
    for (const s of left) await stop(s.pid)
    rmSync(dir, { recursive: true, force: true })
    if (!left.length) return
    // vitest prints an error a teardown throws, but does not fail the run for it.
    process.exitCode = 1
    throw new Error(
      `the run left ${left.length} server(s) running, now stopped: ${left.map((s) => `pid ${s.pid} (${s.args})`).join(', ')}`,
    )
  }
}

/** True while the pid runs the server started under it, not a process that reused the pid. */
function stillRuns(s: Started): boolean {
  const r = spawnRunner('ps').run(['-p', String(s.pid), '-o', 'command='], {
    cwd: tmpdir(),
    timeoutMs: 5000,
  })
  return r.exitCode === 0 && r.stdout.trim().endsWith(s.args)
}

/** SIGTERM to the server's process group, then SIGKILL if it is still up after 5 s. */
async function stop(pid: number): Promise<void> {
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    return
  }
  for (let waited = 0; waited < 5000; waited += 100) {
    try {
      process.kill(pid, 0)
    } catch {
      return
    }
    await sleep(100)
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch {}
}

/**
 * The run's check that it leaves no server behind. Setup names a file that `serve` (lib.ts) adds a
 * line to as each server starts and as it ends. Teardown stops any server that started and did not
 * end, such as one whose worker was killed, and fails the run with their pids. Setup also removes
 * what earlier runs that were cut short left in the temp folder.
 *
 * POSIX only: it needs `ps` and process groups. On Windows it says so and checks nothing.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { spawnRunner } from '@osdlc/command-seam'

/** A line of the file: a server that started, or one that ended. */
export type Ledger =
  | {
      pid: number
      /** The arguments after the program, as `ps` prints them. */
      args: string
      /** Its start time as `ps` prints it, or '' when `ps` could not tell. */
      start: string
    }
  | { pid: number; gone: true }
type Started = Extract<Ledger, { args: string }>

const RUN = 'parley-conform-run-'
/** The suite's other temp folders (lib.ts): removed once a day old. */
const LEFT = ['parley-conform-', 'parley-serve-out-']
const DAY = 864e5

export default function setup(): (() => Promise<void>) | undefined {
  if (process.platform === 'win32') {
    process.stderr.write('conformance: servers left running are not checked on Windows (no ps)\n')
    return undefined
  }
  sweepOld()
  const dir = mkdtempSync(join(tmpdir(), RUN))
  const ledger = join(dir, 'servers.jsonl')
  writeFileSync(ledger, '')
  // Tells a later run whether this one still runs.
  writeFileSync(
    join(dir, 'owner.json'),
    JSON.stringify({ pid: process.pid, start: startedAt(process.pid) }),
  )
  // The workers inherit it.
  process.env['PARLEY_CONFORM_SERVERS'] = ledger
  return async () => {
    const left = unended(ledger).filter(stillRuns)
    for (const s of left) await stop(s.pid)
    rmSync(dir, { recursive: true, force: true })
    if (!left.length) return
    // vitest prints an error a teardown throws, but does not fail the run for it.
    process.exitCode = 1
    throw new Error(
      `conformance FAILED: the run left ${left.length} server(s) running, now stopped: ${left.map((s) => `pid ${s.pid} (${s.args})`).join(', ')}`,
    )
  }
}

/**
 * The start time of `pid` as `ps` prints it, or '' when it is not running or `ps` fails. The
 * locale and zone are fixed: another run, from another shell, compares the same text.
 */
export function startedAt(pid: number): string {
  const r = spawnRunner('ps').run(['-p', String(pid), '-o', 'lstart='], {
    cwd: tmpdir(),
    env: { LC_ALL: 'C', LANG: 'C', TZ: 'UTC' },
    timeoutMs: 5000,
  })
  return r.exitCode === 0 ? r.stdout.trim() : ''
}

/** The servers in a ledger that started and have no line saying they ended. */
function unended(ledger: string): Started[] {
  const started = new Map<number, Started>()
  for (const line of readFileSync(ledger, 'utf8').split('\n')) {
    if (!line) continue
    const l = JSON.parse(line) as Ledger
    if ('gone' in l) started.delete(l.pid)
    else started.set(l.pid, l)
  }
  return [...started.values()]
}

/**
 * True while the pid runs the server started under it: the same start time and the same
 * arguments. A pid can be reused, also by another parley server.
 */
function stillRuns(s: Started): boolean {
  if (!s.start || startedAt(s.pid) !== s.start) return false
  const r = spawnRunner('ps').run(['-p', String(s.pid), '-o', 'command='], {
    cwd: tmpdir(),
    timeoutMs: 5000,
  })
  return r.exitCode === 0 && r.stdout.trim().endsWith(s.args)
}

/**
 * Removes what runs cut short left: a run folder once its run is gone and none of its servers
 * runs, and the suite's other temp folders once a day old.
 */
function sweepOld(): void {
  const tmp = tmpdir()
  for (const name of readdirSync(tmp)) {
    const path = join(tmp, name)
    try {
      if (name.startsWith(RUN)) {
        if (!runGone(path)) continue
      } else if (!LEFT.some((p) => name.startsWith(p)) || Date.now() - statSync(path).mtimeMs < DAY)
        continue
      rmSync(path, { recursive: true, force: true })
    } catch {
      // Gone meanwhile, or not ours to remove.
    }
  }
}

/** True when the run that made the folder has ended and left no server running. */
function runGone(path: string): boolean {
  let owner: { pid: number; start: string }
  try {
    owner = JSON.parse(readFileSync(join(path, 'owner.json'), 'utf8')) as typeof owner
  } catch {
    // Not written yet, or by an older suite: wait a day.
    return Date.now() - statSync(path).mtimeMs > DAY
  }
  // With no start time the owner cannot be told apart from a later process: wait a day.
  if (!owner.start) return Date.now() - statSync(path).mtimeMs > DAY
  if (startedAt(owner.pid) === owner.start) return false
  try {
    return !unended(join(path, 'servers.jsonl')).some(stillRuns)
  } catch {
    return true
  }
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

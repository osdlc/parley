/**
 * The listener's heartbeat. `parley answers <id> --wait` and `--notify` keep a file in the user's
 * state directory fresh while they run; the server reads these files to tell the page whether an
 * agent is listening. One file per listener, named `<folder key>.<id>.<pid>.json`, holding the
 * host it runs on and, once a `--wait` ended on a send, `exited`. The agent starts the next
 * `--wait` after it replies, so such a listener still counts for a grace period.
 */
import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs'
// Not fleet: parley is a standalone package, and its state path is plain XDG on every platform.
// oxlint-disable-next-line no-restricted-imports
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'

import { folderKey, serversDir } from './answers-file.ts'
import { alive } from './file-lock.ts'

/** How often a listener touches its file. */
export const HEARTBEAT_MS = 5000
/** A file not touched for this long belongs to a listener that is gone. */
const FRESH_MS = 3 * HEARTBEAT_MS
/** How long a `--wait` that ended on a send still counts, while the agent handles the send. */
export const GRACE_MS = 60_000
/** A file this old is removed whatever it says: its host may never look at it again. */
const FORGOTTEN_MS = 24 * 3600_000

const HOST = hostname()
const NAME = /^[0-9a-f]{16}\.([a-z0-9-]+)\.(\d+)\.json$/

function listenersDir(): string {
  return join(dirname(serversDir()), 'listeners')
}

/** Write `text` to `file` from the start, which also sets its mtime to now. */
function put(file: string, text: string): void {
  const fd = openSync(file, 'w')
  try {
    writeSync(fd, text)
  } finally {
    closeSync(fd)
  }
}

/**
 * Write the heartbeat for document `id` in `dir` and keep it fresh until `stop()`. `stop(true)`
 * leaves the file to age out over GRACE_MS; `stop()` removes it.
 */
export function startHeartbeat(dir: string, id: string): { stop(grace?: boolean): void } {
  const file = join(listenersDir(), `${folderKey(dir)}.${id}.${process.pid}.json`)
  const beat = (exited = false) => {
    try {
      mkdirSync(listenersDir(), { recursive: true, mode: 0o700 })
      put(file, JSON.stringify({ host: HOST, ...(exited ? { exited: true } : {}) }) + '\n')
    } catch {} // a state directory it cannot write: the page says no agent is listening
  }
  beat()
  const timer = setInterval(beat, HEARTBEAT_MS)
  timer.unref()
  return {
    stop(grace = false) {
      clearInterval(timer)
      if (grace) beat(true)
      else rmSync(file, { force: true })
    },
  }
}

/**
 * The documents in `dir` that a listener waits on: one running, or a `--wait` that ended on a
 * send less than GRACE_MS ago. A pid is checked only on this host: another host (a shared home, a
 * container) has its own pids. Files of listeners that are gone are removed, whatever their folder.
 */
export function listeningDocs(dir: string): Set<string> {
  const prefix = `${folderKey(dir)}.`
  const out = new Set<string>()
  let names: string[]
  try {
    names = readdirSync(listenersDir())
  } catch {
    return out
  }
  for (const name of names) {
    const m = NAME.exec(name)
    if (!m) continue
    const file = join(listenersDir(), name)
    try {
      const age = Date.now() - statSync(file).mtimeMs
      let info: { host?: string; exited?: boolean } = {}
      try {
        info = JSON.parse(readFileSync(file, 'utf8'))
      } catch {} // being written: its mtime still says whether it is fresh
      const here = info.host === HOST
      const live = info.exited ? age < GRACE_MS : age < FRESH_MS && (!here || alive(Number(m[2])))
      if (live) {
        if (name.startsWith(prefix)) out.add(m[1]!)
      } else if (info.exited || here || age > FORGOTTEN_MS) rmSync(file, { force: true })
    } catch {}
  }
  return out
}

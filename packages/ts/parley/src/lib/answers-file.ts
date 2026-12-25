/**
 * The answers file `<id>.answers.json` on disk: how it is read, versioned, locked and written.
 * Every write goes through {@link updateAnswersFile} or {@link writeAnswersFile}: under the lock,
 * to a temp file renamed over the old one, so a reader sees the old file or the new one, never
 * part of either. The server takes the lock for each write too, so a CLI that runs without
 * finding it still cannot interleave with it.
 *
 * A running server also records itself (pid, port, host, token) in the user's state directory,
 * keyed by its folder, so the CLI can send its changes there instead of writing the file itself.
 */
import { createHash } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { atomicWrite, etag, WriteConflictError } from '@osdlc/etag-write'

import type { Answers } from './doc.ts'
import { emptyAnswers } from './doc.ts'
import { alive, HOST, sweepTemps, withFileLock } from './file-lock.ts'
import { stateDir } from './state-dir.ts'
import { readText, storeExists, storeOn, storeWrite } from './store.ts'

export function answersPath(dir: string, id: string): string {
  return join(dir, `${id}.answers.json`)
}

/**
 * The file's text, or the text of empty answers when there is none. `GET /a/<id>` serves this.
 */
export function readAnswersText(file: string, id: string): string {
  try {
    return readText(file)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return JSON.stringify(emptyAnswers(id))
    throw e
  }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** The version of an answers text, as an HTTP ETag: the quoted sha256 of its bytes. */
export function answersEtag(text: string): string {
  return `"${etag(text)}"`
}

export function answersJson(a: Answers): string {
  return JSON.stringify(a, null, 2) + '\n'
}

/** Write `text` by temp file and rename. The caller holds the lock. */
export function writeAnswersFile(file: string, text: string): void {
  if (storeOn()) storeWrite(file, text)
  else atomicWrite(file, text)
}

/** The answers file on disk is not JSON, or lacks the shape a change needs. */
export class BrokenAnswersError extends Error {
  constructor(what: string) {
    super(`the answers file is broken: ${what}`)
    this.name = 'BrokenAnswersError'
  }
}

/** Parse answers text read from disk. @throws BrokenAnswersError when it is not JSON. */
export function parseAnswers(text: string): Answers {
  try {
    return JSON.parse(text) as Answers
  } catch {
    throw new BrokenAnswersError('it is not JSON')
  }
}

/**
 * Check the shape of answers read from disk before a write builds on them. A missing `comments` or
 * `choices` counts as empty. Anything else of the wrong type is broken: a comment or a choice that
 * is not an object, and with `threads`, a reply that is not an object or a choice whose `selected`
 * is not a list of strings, or a reply with no `id` (a non-empty string). A page save and a reply
 * check `threads`; a new round and a read mark, which leave the threads alone, do not.
 *
 * @throws BrokenAnswersError naming what is wrong.
 */
export function checkAnswersShape(a: unknown, threads = true): asserts a is Answers {
  if (!isObj(a)) throw new BrokenAnswersError('it is not an object')
  const { comments, choices } = a
  if (comments !== undefined && !(Array.isArray(comments) && comments.every(isObj)))
    throw new BrokenAnswersError('"comments" must be a list of objects')
  if (choices !== undefined && !(isObj(choices) && Object.values(choices).every(isObj)))
    throw new BrokenAnswersError('"choices" must be an object of objects')
  if (!threads) return
  const lists: [string, unknown][] = [
    ...((comments ?? []) as Record<string, unknown>[]).map((c): [string, unknown] => [
      String(c['id']),
      c['replies'],
    ]),
    ...Object.entries((choices ?? {}) as Record<string, Record<string, unknown>>).map(
      ([q, c]): [string, unknown] => [q, c['replies']],
    ),
  ]
  for (const [id, replies] of lists) {
    if (replies !== undefined && !(Array.isArray(replies) && replies.every(isObj)))
      throw new BrokenAnswersError(`the replies of "${id}" must be a list of objects`)
    for (const [i, m] of ((replies ?? []) as Record<string, unknown>[]).entries())
      if (typeof m['id'] !== 'string' || m['id'] === '')
        throw new BrokenAnswersError(
          `message ${i + 1} in the replies of "${id}" needs an "id" (a non-empty string)`,
        )
  }
  for (const [q, c] of Object.entries((choices ?? {}) as Record<string, Record<string, unknown>>)) {
    const selected = c['selected']
    if (!(Array.isArray(selected) && selected.every((s) => typeof s === 'string')))
      throw new BrokenAnswersError(`the answer to "${q}" must have "selected", a list of strings`)
  }
}

/** How long the server waits for the lock before it answers 503; the page then retries later. */
export const SERVER_LOCK_MS = 250

/** Remove temp files a crashed writer left in `dir` for any answers file. The server runs it at start. */
export function sweepAnswersTemps(dir: string): void {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const n of names) if (n.endsWith('.answers.json')) sweepTemps(join(dir, n), false, false)
}

/**
 * Read, change and write the answers under the lock, waiting for it up to `timeoutMs`. `change`
 * edits the answers it is given and returns false to leave the file as it is.
 */
export function updateAnswersFile(
  file: string,
  id: string,
  change: (a: Answers) => boolean,
  timeoutMs?: number,
): { text: string; changed: boolean } {
  if (storeOn()) {
    // The store has no lock files: retry the compare-and-swap if another write got in first.
    for (let attempt = 0; ; attempt++) {
      const before = readAnswersText(file, id)
      const a = parseAnswers(before)
      if (!change(a)) return { text: before, changed: false }
      const text = answersJson(a)
      try {
        storeWrite(file, text, storeExists(file) ? etag(before) : null)
        return { text, changed: true }
      } catch (e) {
        const lost = e instanceof WriteConflictError || (e as { code?: string }).code === 'EEXIST'
        if (!lost || attempt >= 4) throw e
      }
    }
  }
  return withFileLock(
    file,
    () => {
      const before = readAnswersText(file, id)
      const a = parseAnswers(before)
      if (!change(a)) return { text: before, changed: false }
      const text = answersJson(a)
      writeAnswersFile(file, text)
      return { text, changed: true }
    },
    timeoutMs,
  )
}

// ---- the running server, for the CLI

export interface ServerInfo {
  pid: number
  port: number
  /** Where to connect: the bound address, or loopback for a wildcard bind. */
  host: string
  token?: string | undefined
  /** The markdown file it serves as a document, if started on one. */
  file?: string | undefined
  /** The build of parley that runs it (`BUILD_ID`); another build is not reused by `serve`. */
  build?: string | undefined
}

/**
 * A record on disk: the server, the real path of the folder it serves and the machine it runs on
 * (a pid names a process on its own machine only).
 */
export type ServerRecord = ServerInfo & { dir: string; machine: string }

/**
 * Where running servers record themselves: `$XDG_STATE_HOME/parley/servers`, else
 * `~/.local/state/parley/servers`, on every platform. Never the docs folder, since a record holds
 * the LAN token and a folder can be committed.
 */
export function serversDir(): string {
  return join(stateDir(), 'servers')
}

/** Where document logs live: `$XDG_STATE_HOME/parley/logs`, beside `servers`; see lib/event-log.ts. */
export function logsDir(): string {
  return join(dirname(serversDir()), 'logs')
}

export function realDir(dir: string): string {
  try {
    return realpathSync(dir)
  } catch {
    return resolve(dir)
  }
}

/** A short key for the folder `dir`: a hash of its real path. */
export function folderKey(dir: string): string {
  return createHash('sha256').update(realDir(dir)).digest('hex').slice(0, 16)
}

/** The record for the folder `dir`, named by its key. */
export function serverFile(dir: string): string {
  return join(serversDir(), `${folderKey(dir)}.json`)
}

/**
 * Record the server for its folder, replacing any earlier record for it, and remove the records
 * of servers that have exited. Readable by its owner only: it holds the LAN token.
 */
export function writeServerInfo(dir: string, info: ServerInfo): void {
  const at = serversDir()
  mkdirSync(at, { recursive: true, mode: 0o700 })
  chmodSync(at, 0o700)
  const record: ServerRecord = { ...info, machine: HOST, dir: realDir(dir) }
  atomicWrite(serverFile(dir), JSON.stringify(record) + '\n', { mode: 0o600 })
  for (const name of readdirSync(at)) {
    const file = join(at, name)
    const other = name.endsWith('.json') ? readRecord(file) : undefined
    if (other && isLocal(other) && !alive(other.pid)) removeIfStill(file, other)
  }
}

/**
 * Take the lock that lets one `serve` start the server for `dir`; undefined while another holds it.
 * A lock whose process has exited is taken over. The holder releases it once its record is written.
 */
export function claimStart(dir: string): (() => void) | undefined {
  const file = serverFile(dir).replace(/\.json$/, '.lock')
  mkdirSync(serversDir(), { recursive: true, mode: 0o700 })
  for (let tries = 0; tries < 2; tries++) {
    try {
      const fd = openSync(file, 'wx', 0o600)
      writeSync(fd, String(process.pid))
      closeSync(fd)
      return () => rmSync(file, { force: true })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') return () => {}
      let pid = 0
      try {
        pid = Number(readFileSync(file, 'utf8').trim())
      } catch {}
      if (pid && alive(pid)) return undefined
      rmSync(file, { force: true })
    }
  }
  return undefined
}

/** Remove the record if it is still this server's; another may have started since. */
export function removeServerInfo(dir: string, info: ServerInfo): void {
  removeIfStill(serverFile(dir), info)
}

function removeIfStill(file: string, info: ServerInfo): void {
  const now = readRecord(file)
  if (now && now.pid === info.pid && now.port === info.port) rmSync(file, { force: true })
}

function readRecord(file: string): ServerRecord | undefined {
  try {
    const v = JSON.parse(readFileSync(file, 'utf8')) as ServerRecord
    return Number.isInteger(v.pid) &&
      Number.isInteger(v.port) &&
      typeof v.host === 'string' &&
      typeof v.dir === 'string' &&
      typeof v.machine === 'string'
      ? v
      : undefined
  } catch {
    return undefined
  }
}

/** Whether a record was written on this machine. */
const isLocal = (r: ServerRecord) => r.machine === HOST

/**
 * The servers recorded by this machine whose pid is alive; a record of a dead pid is removed. A
 * live pid is not proof of a parley server, since a pid can be reused: `checkServer` asks the
 * port. A record from another machine (a shared home) is neither listed nor removed.
 */
export function listServers(): ServerRecord[] {
  const at = serversDir()
  let names: string[]
  try {
    names = readdirSync(at)
  } catch {
    return []
  }
  const out: ServerRecord[] = []
  for (const name of names.sort()) {
    if (!name.endsWith('.json')) continue
    const file = join(at, name)
    const info = readRecord(file)
    if (!info || !isLocal(info)) continue
    if (alive(info.pid)) out.push(info)
    else removeIfStill(file, info)
  }
  return out
}

/** The server recorded for `dir`, while its process lives. A record it outlived is removed. */
export function runningServer(dir: string): ServerRecord | undefined {
  const file = serverFile(dir)
  const info = readRecord(file)
  if (!info || !isLocal(info) || info.dir !== realDir(dir)) return undefined
  if (alive(info.pid)) return info
  removeIfStill(file, info)
  return undefined
}

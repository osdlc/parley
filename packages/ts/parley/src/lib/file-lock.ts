/** A lock file `<file>.lock` that serialises writers of one file across processes. */
import { randomBytes } from 'node:crypto'
import {
  closeSync,
  existsSync,
  linkSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs'
// Not fleet: parley is a standalone package.
// oxlint-disable-next-line no-restricted-imports
import { hostname } from 'node:os'
import { basename, dirname, join } from 'node:path'

/** The lock was not free within the wait the caller gave. */
export class LockTimeoutError extends Error {
  /** The file in the way, its holder and what to do, with no duration: the server's 503 body. */
  readonly blocker: string
  constructor(blocker: string, timeoutMs: number) {
    super(`waited ${timeoutMs / 1000} s for the lock: ${blocker}`)
    this.name = 'LockTimeoutError'
    this.blocker = blocker
  }
}

/** Who holds a lock: the process and its host, and a token no other holder shares. */
interface LockOwner {
  pid: number
  host: string
  token: string
}

/**
 * A pid names a process on its own host only (a container has its own pids too), so a lock from
 * another host is taken over only when it is this old. Writes take milliseconds.
 */
const FOREIGN_LOCK_MS = 10 * 60_000
/** A lock whose owner cannot be read this old is left from a crash or by another tool. */
const UNREADABLE_LOCK_MS = 5000
/** A temp file this old is left from a crash: a write takes well under a second. */
const STALE_TEMP_MS = 60_000

export const HOST = hostname()

/** Whether the process `pid` runs. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/**
 * Create `path` holding `text`, or return false when it exists. The text goes to a temp file that
 * is then hard-linked into place, so the file never exists without its text.
 *
 * @throws when the folder of `path` does not exist.
 */
function createWith(path: string, text: string): boolean {
  const tmp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`)
  try {
    const fd = openSync(tmp, 'wx')
    try {
      writeSync(fd, text)
    } finally {
      closeSync(fd)
    }
    linkSync(tmp, path)
    return true
  } catch (e) {
    // ENOENT with the folder in place: a lock holder's sweep removed the temp file before the
    // link; try again. With the folder gone, trying again can never succeed.
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'EEXIST' || (code === 'ENOENT' && existsSync(dirname(path)))) return false
    throw e
  } finally {
    rmSync(tmp, { force: true })
  }
}

function readHeld(path: string): { text: string; age: number } | undefined {
  try {
    return { text: readFileSync(path, 'utf8'), age: Date.now() - statSync(path).mtimeMs }
  } catch {
    return undefined // released meanwhile
  }
}

function owner(text: string): LockOwner | undefined {
  try {
    const o = JSON.parse(text) as LockOwner
    return Number.isInteger(o.pid) && typeof o.host === 'string' && typeof o.token === 'string'
      ? o
      : undefined
  } catch {
    return undefined
  }
}

/** Whether the owner of a lock or guard, as read in `held`, is gone. */
function stale(held: { text: string; age: number }): boolean {
  const o = owner(held.text)
  if (!o) return held.age > UNREADABLE_LOCK_MS
  if (o.host !== HOST) return held.age > FOREIGN_LOCK_MS
  return !alive(o.pid)
}

/**
 * A guard is judged like a lock, but none is kept past `FOREIGN_LOCK_MS`: its owner's pid may name
 * another program by then, and a takeover lasts microseconds. The age is the file's mtime, which a
 * network folder's server sets: a clock there 10 minutes behind makes a fresh guard look old.
 */
const staleGuard = (g: { text: string; age: number }) => g.age > FOREIGN_LOCK_MS || stale(g)

/** What keeps the lock from this waiter, as `LockTimeoutError` names it. */
function blocker(lock: string, held: { text: string; age: number } | undefined): string {
  const path = `${lock}.takeover`
  const guard = held && stale(held) ? readHeld(path) : undefined
  const [file, h] = guard ? [path, guard] : [lock, held]
  const o = h && owner(h.text)
  const holder = o ? `pid ${o.pid} on ${o.host}` : 'an unknown process'
  return `${file} is held by ${holder}; remove it only if that process is not a parley writer (it has hung, or its pid now names another program)`
}

/**
 * Remove `path` only while it still holds `text`. The read and the remove are two steps: a file
 * created between them is removed too. See `takeOver` for the one place that matters.
 */
function removeIf(path: string, text: string): void {
  try {
    if (readFileSync(path, 'utf8') === text) rmSync(path)
  } catch {
    /* gone already */
  }
}

/**
 * Remove the stale lock `lock`, as read in `text`. Waiters that judged it stale take turns through
 * a guard file, and each checks the lock still holds `text`, so a lock another waiter took
 * meanwhile is left alone. The guard names its waiter like a lock does (see `staleGuard`), so a
 * waiter that stalls inside a takeover keeps it, and one that died loses it at once. True when
 * this call removed the lock.
 *
 * Known gap: two waiters can both judge a dead guard stale. If one removes it and a third creates
 * a fresh guard between the second's re-read and remove in `removeIf`, the second removes the
 * fresh one, and two waiters are inside a takeover at once. It needs a crash inside a takeover
 * first. Removing by rename and then checking does not close it: a guard taken by mistake must be
 * put back, which races too. A full fix needs a kernel lock (`flock`), which Node does not offer.
 */
function takeOver(lock: string, text: string, me: string): boolean {
  const guard = `${lock}.takeover`
  if (!createWith(guard, me)) {
    const g = readHeld(guard)
    if (g && staleGuard(g)) removeIf(guard, g.text)
    return false
  }
  try {
    if (readHeld(lock)?.text !== text) return false
    rmSync(lock, { force: true })
    return true
  } finally {
    removeIf(guard, me)
  }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Remove temp files a crashed writer left beside `file`: those `atomicWrite` names
 * `.<name>.<hex>.tmp`, and those a lock is created from. A write temp goes once a minute old, or
 * at once when `all` (the lock was just taken over from a writer that died, so they are its). A
 * lock temp goes at once under the lock (`held`): a waiter whose temp is removed tries again.
 */
export function sweepTemps(file: string, all: boolean, held: boolean): void {
  const dir = dirname(file)
  const name = escape(basename(file))
  const write = new RegExp(`^\\.${name}\\.[0-9a-f]{12}\\.tmp$`)
  const lock = new RegExp(`^\\.${name}\\.lock(\\.takeover)?\\.[0-9a-f]{12}\\.tmp$`)
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const n of names) {
    const isWrite = write.test(n)
    if (!isWrite && !lock.test(n)) continue
    const p = join(dir, n)
    try {
      if ((isWrite ? all : held) || Date.now() - statSync(p).mtimeMs > STALE_TEMP_MS) rmSync(p)
    } catch {
      /* gone already */
    }
  }
}

/** The text of a lock this process takes: who it is, and a token no other holder shares. */
const ownText = () =>
  JSON.stringify({ pid: process.pid, host: HOST, token: randomBytes(8).toString('hex') }) + '\n'

/**
 * Take `<file>.lock` without waiting, under the rules of {@link withFileLock}: a function that
 * releases it, or undefined while another process holds it. For a holder that awaits.
 *
 * @throws when the lock cannot be created, e.g. in a folder this process cannot write.
 */
export function tryFileLock(file: string): (() => void) | undefined {
  const lock = `${file}.lock`
  const me = ownText()
  // Twice: the first try may find a lock that is released meanwhile, or a stale one to remove.
  for (let tries = 0; tries < 2; tries++) {
    if (createWith(lock, me)) {
      sweepTemps(file, false, true)
      return () => removeIf(lock, me)
    }
    const held = readHeld(lock)
    if (held && !(stale(held) && takeOver(lock, held.text, me))) return undefined
  }
  return undefined
}

/**
 * Run `fn` holding `<file>.lock`. The lock holds this process's pid, host and a token of its own;
 * it is created whole (`createWith`) and removed after only while it still holds that token.
 * Waits while another live process holds it, up to `timeoutMs`; takes over a lock whose process
 * has exited (see `stale` for a lock from another host). Synchronous, so the server's write is
 * one step of its event loop; the server passes a short `timeoutMs`, since the wait blocks it.
 *
 * @throws LockTimeoutError when the lock is not free in time.
 * @throws the `ENOENT` error when the folder of `file` does not exist.
 */
export function withFileLock<T>(file: string, fn: () => T, timeoutMs = 10_000): T {
  const lock = `${file}.lock`
  const me = ownText()
  const end = Date.now() + timeoutMs
  let tookOver = false
  for (;;) {
    if (createWith(lock, me)) break
    const held = readHeld(lock)
    if (Date.now() > end) throw new LockTimeoutError(blocker(lock, held), timeoutMs)
    if (!held) continue // released meanwhile
    if (stale(held)) {
      if (takeOver(lock, held.text, me)) tookOver = true
      else pause(1 + Math.random() * 4)
      continue
    }
    pause(Math.min(5 + Math.random() * 15, Math.max(1, end - Date.now())))
  }
  try {
    sweepTemps(file, tookOver, true)
    return fn()
  } finally {
    removeIf(lock, me)
  }
}

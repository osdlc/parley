import { existsSync, type FSWatcher, readdirSync, statSync, watch } from 'node:fs'
import { join } from 'node:path'

export interface WatchFolderOptions {
  /** How often to stat the files, in ms. */
  pollMs?: number
  /** False skips `fs.watch`, leaving only the poll; for tests. */
  fsWatch?: boolean
  /** Stands in for `fs.watch`; for tests. */
  watch?: (path: string, listener: (event: string, file: string | null) => void) => FSWatcher
}

/**
 * `fs.watch` on `path`, or undefined when it cannot be watched. An `error` event (Linux reports one
 * when the folder goes away, and a watcher with no listener for it throws) closes the watcher and
 * calls `onError`; the caller's poll carries on.
 */
export function safeWatch(
  path: string,
  listener: (file: string | null) => void,
  onError: () => void = () => {},
  watchFn: WatchFolderOptions['watch'] = watch,
): { close(): void } | undefined {
  let w: FSWatcher
  try {
    w = watchFn(path, (_e, f) => listener(f === null ? null : String(f)))
  } catch {
    return undefined
  }
  w.on('error', () => {
    w.close()
    onError()
  })
  return w
}

/**
 * Call `onChange` with the name of each file in `dir` that `match` accepts when it is written,
 * created or removed. `fs.watch` reports most changes at once, but macOS FSEvents can deliver an
 * event many seconds late, or report a write made before the watch began; a stat of each matching
 * file every `pollMs` catches what it is late with. Either source can report a change twice, or
 * one that did not change the content, so the caller compares content before acting.
 */
export function watchFolder(
  dir: string,
  match: (file: string) => boolean,
  onChange: (file: string) => void,
  opts: WatchFolderOptions = {},
): { close(): void } {
  const stamps = new Map<string, string>()
  const scan = (report: boolean) => {
    let names: string[]
    try {
      names = readdirSync(dir).filter(match)
    } catch {
      names = []
    }
    for (const f of names) {
      const s = stamp(join(dir, f))
      if (stamps.get(f) === s) continue
      stamps.set(f, s)
      if (report) onChange(f)
    }
    for (const f of stamps.keys()) {
      if (names.includes(f)) continue
      stamps.delete(f)
      if (report) onChange(f)
    }
  }
  // The watcher is armed while the folder exists, and again on the next poll after an error (the
  // folder removed and made again, as a branch switch does).
  let watcher: { close(): void } | undefined
  const arm = () => {
    if (watcher || opts.fsWatch === false || !existsSync(dir)) return
    watcher = safeWatch(
      dir,
      (f) => {
        if (f && match(f)) onChange(f)
      },
      () => (watcher = undefined),
      opts.watch,
    )
  }
  scan(false)
  arm()
  const timer = setInterval(() => {
    scan(true)
    arm()
  }, opts.pollMs ?? 1000)
  return {
    close() {
      watcher?.close()
      clearInterval(timer)
    },
  }
}

/** A file's modification time and size, or `-1` when it is missing. */
function stamp(path: string): string {
  try {
    const s = statSync(path)
    return `${s.mtimeMs}:${s.size}`
  } catch {
    return '-1'
  }
}

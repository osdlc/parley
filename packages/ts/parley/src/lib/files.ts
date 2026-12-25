/**
 * Files of the project the server runs in: find the project root, list the files it may serve and
 * resolve a `[[wikilink]]` to a `.md` among them. The server uses this for `/f/<path>` and
 * `/resolve`; `lib/file-view.ts` renders what it hands back.
 *
 * Only files git lists for the checkout are served (tracked, plus untracked ones not ignored), so
 * an untracked `.env`, `node_modules` and build output stay out, but a committed secret is served
 * like any other tracked file, to anyone holding the server's link. Outside a git checkout
 * nothing is served. A symlink is served only when it resolves to a file inside the project that
 * git also lists, so a tracked link cannot hand out an ignored file. Images and PDFs are served as
 * themselves (up to 25 MB); other binary files and text over 1 MB are refused.
 */
import { closeSync, openSync, readSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'

import { type CommandRunner, spawnRunner } from '@osdlc/command-seam'

/** The nearest folder at or above `from` holding `.git` (a directory or a worktree's file); `from` if none. */
export function projectRoot(from: string): string {
  let d = resolve(from)
  for (;;) {
    try {
      statSync(join(d, '.git'))
      return d
    } catch {}
    const up = dirname(d)
    if (up === d) return resolve(from)
    d = up
  }
}

/** An entity ID such as `D-ABCD`, `D-WXYZ`, `DR-1234` or `D-0018`. */
const ENTITY_ID = /^[A-Z]{1,3}-[A-Z0-9]{4}$/
const MAX_TEXT = 1024 * 1024
const MAX_MEDIA = 25 * 1024 * 1024

/** Files the browser shows itself; served raw with this content type. */
export const MEDIA_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  webm: 'video/webm',
  mp4: 'video/mp4',
}

/**
 * Every file git lists for `root`, repo-relative; undefined when `root` is not a git checkout.
 * Synchronous, but ProjectFiles rate-limits it to one call per two seconds; read-only.
 */
function listFiles(root: string, git: CommandRunner): string[] | undefined {
  const r = git.run(['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
  })
  if (r.exitCode !== 0) return undefined
  return [...new Set(r.stdout.split('\0').filter(Boolean))]
}

/** True when the first 8 KB hold a NUL byte, the usual sign of a binary file. */
function looksBinary(file: string): boolean {
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(8192)
    return buf.subarray(0, readSync(fd, buf, 0, buf.length, 0)).includes(0)
  } finally {
    closeSync(fd)
  }
}

/**
 * The servable files of one project. The list is built on first use and rebuilt when a lookup
 * misses (at most every two seconds), so a file written after the server started is found.
 *
 * `[[name]]` resolves to a `.md` only. A name with a project prefix (`[[slug:ID]]`) points at
 * another repo and never resolves. A name with a folder or a `.md` ending is a path: it is tried
 * beside the linking document, then from the root, then as the tail of a file's path (so
 * `[[guide/README]]` is `docs/guide/README.md`). A bare name matches a file of that name; a bare
 * entity ID matches `<ID>-<slug>.md`. When several files match, the best is picked in this order:
 * a file at the repo root, the file sharing the most leading folders with the linking document,
 * the shortest path, the alphabetically first. A name with a folder that matches no path tail
 * (`[[nope/dup]]`) does not fall back to its base name. `candidates` lists all of them; `parley check`
 * warns on a link with more than one.
 */
export class ProjectFiles {
  #all: Set<string> | undefined
  #md: Map<string, string[]> | undefined
  #builtAt = 0
  #listed = false
  readonly root: string
  readonly #git: CommandRunner
  /** `git` is the runner `git ls-files` goes through; tests inject a fake. */
  constructor(root: string, git: CommandRunner = spawnRunner('git')) {
    this.root = root
    this.#git = git
  }

  #build() {
    const list = listFiles(this.root, this.#git)
    this.#listed = list !== undefined
    this.#all = new Set(list)
    this.#md = new Map()
    for (const rel of this.#all) {
      if (!rel.endsWith('.md')) continue
      const key = rel.split('/').pop()!.slice(0, -3)
      this.#md.set(key, [...(this.#md.get(key) ?? []), rel])
    }
    this.#builtAt = Date.now()
  }

  /** True when git lists `rel` for the checkout (tracked, or untracked and not ignored). */
  has(rel: string): boolean {
    return this.#withRetry(() => (this.#all!.has(rel) ? true : undefined)) ?? false
  }

  /** False when the root is not a git checkout, so nothing is served. */
  get listed(): boolean {
    if (!this.#all) this.#build()
    return this.#listed
  }

  /** Run `look`; when it misses, rebuild the list once (rate-limited) and run it again. */
  #withRetry<T>(look: () => T | undefined): T | undefined {
    if (!this.#all) this.#build()
    const hit = look()
    if (hit !== undefined || Date.now() - this.#builtAt < 2000) return hit
    this.#build()
    return look()
  }

  /**
   * A servable file: its absolute path and, for an image or PDF, the content type to serve it
   * raw with. Undefined when git does not list it, it resolves (through a symlink) outside the
   * project or to a file git does not list, or it is binary and not media, or too large.
   */
  file(rel: string): { path: string; media?: string } | undefined {
    const norm = posix.normalize(rel)
    if (norm.startsWith('/') || norm.split('/').includes('..')) return undefined
    if (!this.#withRetry(() => (this.#all!.has(norm) ? true : undefined))) return undefined
    const ext = norm.split('.').pop()!.toLowerCase()
    const media = Object.hasOwn(MEDIA_TYPES, ext) ? MEDIA_TYPES[ext] : undefined
    try {
      const realRoot = realpathSync(this.root)
      const path = realpathSync(join(this.root, norm))
      if (!path.startsWith(realRoot + sep)) return undefined
      if (!this.#all!.has(relative(realRoot, path).split(sep).join('/'))) return undefined
      const size = statSync(path).size
      if (media) return size > MAX_MEDIA ? undefined : { path, media }
      if (size > MAX_TEXT || looksBinary(path)) return undefined
      return { path }
    } catch {
      return undefined
    }
  }

  /**
   * The file `name` opens, or undefined. `from` is the repo-relative folder of the document
   * holding the link. This is the first of `candidates`.
   */
  resolve(name: string, from = ''): string | undefined {
    return this.candidates(name, from)[0]
  }

  /**
   * Every `.md` file `name` could mean, best first; empty when none. A name is ambiguous when this
   * lists more than one file. The order is the resolution rule, described on the class.
   */
  candidates(name: string, from = ''): string[] {
    const key = name.split('|')[0]!.split('#')[0]!.trim()
    if (!key || key.includes(':')) return []
    return (
      this.#withRetry(() => {
        const list = this.#rank(key, from.replace(/^\/+|\/+$/g, ''))
        return list.length ? list : undefined
      }) ?? []
    )
  }

  #rank(key: string, from: string): string[] {
    const path = key.replace(/\.md$/, '')
    if (key.endsWith('.md') || path.includes('/')) {
      // A named path: beside the linking document, then from the root, then as the tail of a path.
      for (const rel of [posix.join(from, `${path}.md`), `${path}.md`]) {
        const norm = posix.normalize(rel)
        if (this.#all!.has(norm)) return [norm]
      }
      if (path.includes('/'))
        return nearestFirst(
          (this.#md!.get(path.split('/').pop()!) ?? []).filter((rel) =>
            rel.endsWith(`/${path}.md`),
          ),
          from,
        )
    }
    const base = path.split('/').pop()!
    let list = this.#md!.get(base)
    if (!list?.length && ENTITY_ID.test(base))
      list = [...this.#md!].filter(([k]) => k.startsWith(`${base}-`)).flatMap(([, v]) => v)
    return nearestFirst(list ?? [], from)
  }
}

/**
 * Order files for a link written in folder `from`: a file at the repo root first, then the file
 * sharing the most leading folders with `from`, then the shortest path, then the first in
 * alphabetical order. Total, so the same project and document always give the same answer.
 */
function nearestFirst(list: string[], from: string): string[] {
  const here = from.split('/').filter(Boolean)
  const shared = (rel: string) => {
    const dir = rel.split('/').slice(0, -1)
    let n = 0
    while (n < dir.length && n < here.length && dir[n] === here[n]) n++
    return n
  }
  return [...list].sort(
    (a, b) =>
      Number(a.includes('/')) - Number(b.includes('/')) ||
      shared(b) - shared(a) ||
      a.length - b.length ||
      (a < b ? -1 : a > b ? 1 : 0),
  )
}

/**
 * The real lines behind a `source`: read from the repository at the document's pinned commit, shown
 * under the step, and compared with a step's pasted copy (`verbatim`). Reading goes through
 * `git cat-file --batch`, so the lines are the ones the GitHub link points at, whatever the
 * working tree holds now. A missing repo, commit or file gives `undefined`; callers then show the
 * links only, and `parley check` warns.
 */
import { spawnRunnerBytes } from '@osdlc/command-seam'

import type { Position, Source } from './doc.ts'
import { escapeHtml, repoPath } from './doc.ts'
import { highlightLines } from './highlight.ts'
import { sourceUrl } from './source-url.ts'

/**
 * The text of a repo-relative file at a commit, or undefined when it cannot be read. `prefetch`
 * reads several files of one commit in one git process, so a render pays one spawn, not one per
 * file; `commitKnown` says whether the checkout has the commit at all.
 */
export interface FileAt {
  (rel: string, commit: string): string | undefined
  prefetch?(commit: string, rels: string[]): void
  commitKnown?(commit: string): boolean
}

/** The bytes a runner gives back: the part of node's `Buffer` `gitFileAt` reads, so the declarations need no node types. */
export interface Bytes {
  readonly length: number
  indexOf(byte: number, from?: number): number
  toString(encoding: 'utf8', start?: number, end?: number): string
  subarray(start?: number, end?: number): Bytes
}

/**
 * The part of a byte-output command runner `gitFileAt` uses. Declared here, not imported from
 * `@osdlc/command-seam`, so the published declarations need no dependency; the seam's runner fits.
 */
export interface GitRunner {
  run(
    argv: string[],
    opts: { cwd: string; input?: string; maxOutputBytes?: number },
  ): { stdout: Bytes; exitCode: number | null }
}

const COMMIT = /^[0-9a-f]{7,40}$/
const MAX_BYTES = 1024 * 1024
const MAX_OUTPUT = 64 * 1024 * 1024
/** Longest excerpt the page prints; the rest is named and left to the file view. */
export const MAX_EXCERPT_LINES = 120

/**
 * A reader of files at commits in the checkout `root`, through `git cat-file --batch`, which gives
 * a blob and nothing else (a folder, a submodule or a missing path is `missing`). A commit's files
 * never change, so a file read is kept. A failed read is kept for `failTtlMs` only, since the
 * commit may be fetched later. `git` is injected by tests.
 */
export function gitFileAt(
  root: string,
  git: GitRunner = spawnRunnerBytes('git'),
  failTtlMs = 5000,
): FileAt {
  const seen = new Map<string, string>()
  const failed = new Map<string, number>()
  const key = (rel: string, commit: string) => `${commit}:${rel}`
  const known = (k: string) => seen.has(k) || (failed.get(k) ?? 0) > Date.now()

  function load(commit: string, rels: string[]) {
    const want = [...new Set(rels)].filter((rel) => !known(key(rel, commit)))
    if (!want.length || !COMMIT.test(commit)) return
    const r = git.run(['-C', root, 'cat-file', '--batch'], {
      cwd: root,
      input: want.map((rel) => `${key(rel, commit)}\n`).join(''),
      maxOutputBytes: MAX_OUTPUT,
    })
    const out = r.stdout
    let at = 0
    for (const rel of want) {
      const k = key(rel, commit)
      const eol = out.indexOf(10, at)
      const head = eol < 0 ? '' : out.toString('utf8', at, eol)
      const m = /^\S+ (blob|tree|commit|tag) (\d+)$/.exec(head)
      if (eol < 0) {
        // Output ended (git failed or hit the cap): the rest is unread, not missing.
        failed.set(k, Date.now() + failTtlMs)
        continue
      }
      if (!m) {
        // `<spec> missing`: one header line, no body.
        at = eol + 1
        failed.set(k, Date.now() + failTtlMs)
        continue
      }
      const size = Number(m[2])
      const body = out.subarray(eol + 1, eol + 1 + size)
      at = eol + 1 + size + 1
      // A folder or commit has a body too, which is skipped: only a blob is a file.
      if (body.length < size || m[1] !== 'blob' || size > MAX_BYTES)
        failed.set(k, Date.now() + failTtlMs)
      else seen.set(k, body.toString('utf8'))
    }
    if (seen.size > 500) {
      for (const k of [...seen.keys()].slice(0, seen.size - 500)) seen.delete(k)
    }
  }

  const read: FileAt = (rel, commit) => {
    const k = key(rel, commit)
    if (!known(k)) load(commit, [rel])
    return seen.get(k)
  }
  read.prefetch = load
  read.commitKnown = (commit) =>
    COMMIT.test(commit) &&
    git.run(['-C', root, 'cat-file', '-e', `${commit}^{commit}`], { cwd: root }).exitCode === 0
  return read
}

/** Every `source` nested in a node (not its own), with where it sits. */
export function nestedSources(
  v: unknown,
  at: string,
  out: { src: Source; at: string }[] = [],
): { src: Source; at: string }[] {
  if (Array.isArray(v)) v.forEach((x, i) => nestedSources(x, `${at}[${i}]`, out))
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k === 'source') {
        for (const src of Array.isArray(x) ? x : [x])
          if (src && typeof src === 'object' && typeof (src as Source).uri === 'string')
            out.push({ src: src as Source, at: `${at}.source` })
      } else nestedSources(x, `${at}.${k}`, out)
    }
  }
  return out
}

type Range = { start: Position; end: Position }

const whole = (r: Range | undefined): r is Range =>
  !!r &&
  [r.start?.line, r.start?.character, r.end?.line, r.end?.character].every(
    (n) => Number.isInteger(n) && n! >= 0,
  )

/**
 * The lines a range covers, whole, as the source link counts them: an end at character 0 leaves
 * its line out, and a range is at least one line. `first` is the 1-based number of the first line.
 * Undefined when the range is missing, malformed or past the end of the file.
 */
export function rangeLines(
  text: string,
  range: Source['range'],
): { first: number; lines: string[] } | undefined {
  if (!whole(range)) return undefined
  const all = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n')
  const from = range.start.line
  const to = Math.max(from, range.end.line + (range.end.character > 0 ? 1 : 0) - 1)
  if (from >= all.length) return undefined
  return { first: from + 1, lines: all.slice(from, Math.min(to, all.length - 1) + 1) }
}

/** The lines of `source` at the pinned commit, or undefined (no repo, no range, unreadable). */
export function sourceLinesAt(
  src: Source,
  commit: string | undefined,
  read: FileAt | undefined,
): { first: number; lines: string[]; truncated: number } | undefined {
  const rel = typeof src.uri === 'string' ? repoPath(src.uri) : undefined
  if (!rel || !commit || !read) return undefined
  const text = read(rel, commit)
  const got = text === undefined ? undefined : rangeLines(text, src.range)
  if (!got) return undefined
  const lines = got.lines.slice(0, MAX_EXCERPT_LINES)
  return { first: got.first, lines, truncated: got.lines.length - lines.length }
}

/**
 * A line number, linked to `href` when there is one. Only the block's first link (`stop`) is a tab
 * stop; the arrow keys move between the rest (`page/line-links.ts`). Copy leaves out `.ln` and
 * `.ex-ln`.
 */
export function lineNo(n: number, href: string | undefined, cls: string, stop = false): string {
  if (href)
    return `<a class="${cls ? `${cls} ` : ''}ln" href="${escapeHtml(href)}" target="_blank" rel="noopener" tabindex="${stop ? 0 : -1}">${n}</a>`
  return cls ? `<span class="${cls}">${n}</span>` : `${n}`
}

/**
 * The collapsed excerpt for one source: a summary line, and the highlighted lines beneath, each
 * line number a link to the line at `commit` on the host of `remote`.
 */
export function excerptHtml(
  src: Source,
  commit: string | undefined,
  read: FileAt | undefined,
  remote?: string,
): string {
  const got = sourceLinesAt(src, commit, read)
  if (!got) return ''
  const path = repoPath(src.uri)!
  const href = (n: number) =>
    commit ? sourceUrl(remote, { kind: 'blob', ref: commit, path, line: n }) : undefined
  const last = got.first + got.lines.length - 1
  const n = got.lines.length + got.truncated
  const label = `${n} line${n === 1 ? '' : 's'}`
  const rows = highlightLines(got.lines.join('\n'), path)
    .map(
      (row, i) =>
        `<span class="ex-row">${lineNo(got.first + i, href(got.first + i), 'ex-ln', i === 0)}<span class="ex-tx">${row}</span></span>`,
    )
    .join('')
  const more = got.truncated
    ? `<div class="ex-more">${got.truncated} more line${got.truncated === 1 ? '' : 's'} in the file.</div>`
    : ''
  return `<details class="excerpt"><summary>Lines ${got.first}${last > got.first ? `-${last}` : ''} <span class="ex-count">(${label})</span></summary><pre class="code ex-code" tabindex="0" aria-label="${escapeHtml(`Lines of ${src.uri}`)}">${rows}</pre>${more}</details>`
}

/** Lines compared without indentation or trailing space, so a pasted, re-indented copy matches. */
function normal(lines: string[]): string[] {
  const trimmed = lines.map((l) => l.replace(/\s+$/, ''))
  while (trimmed.length && !trimmed[0]) trimmed.shift()
  while (trimmed.length && !trimmed[trimmed.length - 1]) trimmed.pop()
  const indents = trimmed.filter(Boolean).map((l) => /^[ \t]*/.exec(l)![0].length)
  const cut = indents.length ? Math.min(...indents) : 0
  return trimmed.map((l) => l.slice(cut))
}

/**
 * Null when `copy` equals the range's lines, ignoring line endings, trailing space, blank lines at
 * either end and a common indent. Otherwise a short description of the first difference.
 */
export function verbatimMismatch(copy: string, file: string[]): string | null {
  const a = normal(copy.replace(/\r\n/g, '\n').split('\n'))
  const b = normal(file)
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) continue
    const show = (s: string | undefined) => (s === undefined ? 'nothing' : JSON.stringify(s))
    return `line ${i + 1} of the copy is ${show(a[i])}, the file has ${show(b[i])}`
  }
  return null
}

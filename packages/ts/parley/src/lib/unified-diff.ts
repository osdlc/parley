/**
 * A unified diff as data: files, hunks and numbered lines. Pure and dependency-free, so the diff
 * block can render it, check that a finding's lines exist in it, and write it back out.
 *
 * Reads what `git diff` and `gh pr diff` print (`diff --git` headers, renames, binary notes) and
 * a plain `---`/`+++` diff with no git header. CRLF input is normalised to LF.
 */

export type DiffLineKind = 'add' | 'del' | 'ctx' | 'meta'

export interface DiffLine {
  kind: DiffLineKind
  /** The line without its leading +, - or space; a meta line keeps its text after the backslash. */
  text: string
  /** 1-based line in the old file; on del and ctx lines. */
  oldNo?: number
  /** 1-based line in the new file; on add and ctx lines. */
  newNo?: number
}

export interface DiffHunk {
  /** The `@@ ... @@` line with any function context after it. */
  header: string
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: DiffLine[]
}

export type DiffStatus = 'added' | 'deleted' | 'modified' | 'renamed'

export interface DiffFile {
  /** Empty for an added file. */
  oldPath: string
  /** Empty for a deleted file. */
  newPath: string
  status: DiffStatus
  binary: boolean
  hunks: DiffHunk[]
  /** What did not add up while parsing, e.g. a hunk whose body is shorter or longer than its header says. */
  problems: string[]
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 }

/**
 * A path git wrote in quotes (`core.quotePath`, on by default) back to the real name: C escapes
 * and octal bytes, the bytes read as UTF-8. Unquoted paths pass through.
 */
export function unquote(p: string): string {
  if (!(p.length > 1 && p.startsWith('"') && p.endsWith('"'))) return p
  const bytes: number[] = []
  const body = p.slice(1, -1)
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!
    if (c !== '\\' || i + 1 === body.length) {
      bytes.push(...new TextEncoder().encode(c))
      continue
    }
    const n = body[++i]!
    const oct = /^[0-7]{3}/.exec(body.slice(i))
    if (oct) {
      bytes.push(parseInt(oct[0], 8))
      i += 2
    } else bytes.push(ESCAPES[n] ?? n.charCodeAt(0))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** `a/x` or `b/x` to `x`; `/dev/null` to the empty string; a trailing tab-separated timestamp dropped. */
function pathOf(raw: string): string {
  const p = unquote(raw.split('\t')[0]!.trim())
  if (p === '/dev/null') return ''
  return /^[ab]\//.test(p) ? p.slice(2) : p
}

/** The two paths of a `diff --git a/x b/y` line: split at the middle when both are the same path, else at the last ` b/`. */
function gitPaths(rest: string): [string, string] {
  const half = (rest.length - 1) / 2
  if (Number.isInteger(half) && rest[half] === ' ' && rest.slice(2, half) === rest.slice(half + 3))
    return [pathOf(rest.slice(0, half)), pathOf(rest.slice(half + 1))]
  const at = rest.lastIndexOf(' b/')
  if (at < 0) return [pathOf(rest), pathOf(rest)]
  return [pathOf(rest.slice(0, at)), pathOf(rest.slice(at + 1))]
}

export function parseUnifiedDiff(text: string): DiffFile[] {
  const rows = text.replace(/\r\n/g, '\n').split('\n')
  if (rows[rows.length - 1] === '') rows.pop()
  const files: DiffFile[] = []
  let file: DiffFile | undefined
  let hunk: DiffHunk | undefined
  let left = 0
  let right = 0
  let oldNo = 0
  let newNo = 0
  // True from `diff --git` until the first hunk: the extended header lines are read here.
  let header = false
  const open = (): DiffFile => {
    file = { oldPath: '', newPath: '', status: 'modified', binary: false, hunks: [], problems: [] }
    files.push(file)
    hunk = undefined
    header = true
    return file
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    // Inside a hunk the counts say how many lines remain; once spent, the next row is a header. A
    // row no hunk line can start with (`diff --git`, `@@`) ends a hunk whose header overcounted.
    const body = row === '' || ' +-\\'.includes(row[0]!)
    if (hunk && (left > 0 || right > 0) && !body) {
      file!.problems.push(
        `hunk ${hunk.header.match(HUNK)![0]} ends ${left} old and ${right} new lines short of its header`,
      )
      left = right = 0
    }
    if (hunk && (left > 0 || right > 0 || row.startsWith('\\'))) {
      if (row.startsWith('\\')) {
        hunk.lines.push({ kind: 'meta', text: row.slice(1).trim() })
      } else if (row.startsWith('+')) {
        hunk.lines.push({ kind: 'add', text: row.slice(1), newNo: newNo++ })
        right--
      } else if (row.startsWith('-')) {
        hunk.lines.push({ kind: 'del', text: row.slice(1), oldNo: oldNo++ })
        left--
      } else {
        // A context line; an editor may have stripped the single trailing space of an empty one.
        hunk.lines.push({ kind: 'ctx', text: row.slice(1), oldNo: oldNo++, newNo: newNo++ })
        left--
        right--
      }
      continue
    }
    if (row.startsWith('diff --git ')) {
      const f = open()
      ;[f.oldPath, f.newPath] = gitPaths(row.slice('diff --git '.length))
      continue
    }
    if (header && file) {
      if (row.startsWith('new file mode')) file.status = 'added'
      else if (row.startsWith('deleted file mode')) file.status = 'deleted'
      else if (row.startsWith('rename from ')) {
        file.status = 'renamed'
        file.oldPath = unquote(row.slice('rename from '.length))
      } else if (row.startsWith('rename to '))
        file.newPath = unquote(row.slice('rename to '.length))
      else if (/^Binary files .* differ$|^GIT binary patch/.test(row)) file.binary = true
    }
    if (row.startsWith('--- ') && (rows[i + 1] ?? '').startsWith('+++ ')) {
      // A plain diff has no `diff --git` line; a `---` pair opens a file unless a git header is open.
      const f = header && file && !file.hunks.length ? file : open()
      const from = pathOf(row.slice(4))
      const to = pathOf(rows[i + 1]!.slice(4))
      f.oldPath = from
      f.newPath = to
      if (!from) f.status = 'added'
      else if (!to) f.status = 'deleted'
      else if (f.status !== 'renamed' && from !== to) f.status = 'renamed'
      // `/dev/null` leaves the path empty; a git header knew the real name for a deleted file.
      i++
      continue
    }
    // A + or - row (not a ---/+++ pair) after a hunk is spent: the header undercounted its body.
    if (
      hunk &&
      !header &&
      /^[+-]/.test(row) &&
      !row.startsWith('--- ') &&
      !row.startsWith('+++ ')
    ) {
      file!.problems.push(
        `line "${row.slice(0, 40)}" after hunk ${hunk.header.match(HUNK)![0]} is outside its counts`,
      )
      continue
    }
    const m = HUNK.exec(row)
    if (m && file) {
      oldNo = Number(m[1])
      newNo = Number(m[3])
      left = m[2] === undefined ? 1 : Number(m[2])
      right = m[4] === undefined ? 1 : Number(m[4])
      hunk = {
        header: row,
        oldStart: oldNo,
        oldLines: left,
        newStart: newNo,
        newLines: right,
        lines: [],
      }
      file.hunks.push(hunk)
      header = false
      continue
    }
    const bin = /^Binary files (.*) and (.*) differ$/.exec(row)
    if (bin && file) {
      file.binary = true
      if (!file.oldPath && bin[1] !== '/dev/null') file.oldPath = pathOf(bin[1]!)
      if (!file.newPath && bin[2] !== '/dev/null') file.newPath = pathOf(bin[2]!)
    }
  }
  if (hunk && (left > 0 || right > 0))
    file!.problems.push(
      `hunk ${hunk.header.match(HUNK)![0]} ends ${left} old and ${right} new lines short of its header`,
    )
  // A git header with no `---`/`+++` pair (binary, pure rename, mode change) keeps its header names.
  for (const f of files) {
    if (f.status === 'added') f.oldPath = ''
    if (f.status === 'deleted') f.newPath = ''
  }
  return files
}

/** The path a finding names: the new path, or the old path for a deleted file. */
export function filePath(f: DiffFile): string {
  return f.newPath || f.oldPath
}

/** The index of the hunk that holds `line` on `side`, or -1. */
export function lineInHunk(file: DiffFile, side: 'new' | 'old', line: number): number {
  return file.hunks.findIndex((h) =>
    h.lines.some((l) => (side === 'new' ? l.newNo : l.oldNo) === line),
  )
}

/** Added and deleted line counts. */
export function countLines(file: DiffFile): { add: number; del: number } {
  let add = 0
  let del = 0
  for (const h of file.hunks)
    for (const l of h.lines) {
      if (l.kind === 'add') add++
      else if (l.kind === 'del') del++
    }
  return { add, del }
}

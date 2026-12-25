/** A unified diff with review findings anchored to its lines: each finding is marked at its first line, and its fold, with its summary and detail, sits under its last line. */
import type { BlockOut, Source } from '../lib/doc.ts'
import { escapeHtml, moreSlot, oneOf, prose, repoPath } from '../lib/doc.ts'
import { lineNo } from '../lib/excerpt.ts'
import { highlightLines } from '../lib/highlight.ts'
import { isRef, sourceUrl } from '../lib/source-url.ts'
import { codeSpan, fence, idMark, indent, items, mdProse, mdText, parts } from '../lib/md-kit.ts'
import type { DiffFile, DiffHunk, DiffLine } from '../lib/unified-diff.ts'
import { countLines, filePath, lineInHunk, parseUnifiedDiff } from '../lib/unified-diff.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import type { BlockBase, DiffBlock, DiffFinding } from './types.ts'
import { defineBlock, type RenderContext } from './define.ts'

export const TONES = ['ok', 'warn', 'bad', 'skip'] as const
/** The sides of a diff a finding can anchor to. */
export const SIDES = ['new', 'old'] as const
type Tone = (typeof TONES)[number]

export const shape = {
  diff: 'string',
  'base?': 'string',
  'head?': 'string',
  'pr?': 'number',
  findings: listOf({
    ...NODE,
    title: 'string',
    file: 'string',
    line: 'number',
    'endLine?': 'number',
    'side?': 'string',
    'severity?': 'string',
    'category?': 'string',
    summary: 'string',
    'detail?': 'string',
    'suggestion?': 'string',
    'warnings?': { list: 'string' },
  } satisfies ShapeOf<DiffFinding>),
  'severities?': { record: 'string' },
} satisfies ShapeOf<Omit<DiffBlock, keyof BlockBase>>

function tone(severity: string | undefined, map?: DiffBlock['severities']): Tone {
  if (!severity) return 'skip'
  // A mapped tone `check` rejects falls back to the built-in words, so it never reaches a class name.
  const mapped =
    map && Object.hasOwn(map, severity) ? oneOf(map[severity], TONES, undefined) : undefined
  if (mapped) return mapped
  const s = String(severity).toLowerCase()
  if (/^(violation|blocker|critical|high|error)$/.test(s)) return 'bad'
  if (/^(tension|major|medium|warning)$/.test(s)) return 'warn'
  if (/^(praise|good)$/.test(s)) return 'ok'
  return 'skip'
}

const sideOf = (f: DiffFinding): 'new' | 'old' => f.side ?? 'new'
const endOf = (f: DiffFinding): number => f.endLine ?? f.line

/** The file a finding names: by new path, else by old path. */
function fileOf(files: DiffFile[], f: DiffFinding): DiffFile | undefined {
  return files.find((x) => x.newPath === f.file) ?? files.find((x) => x.oldPath === f.file)
}

/** `file:line` or `file:line-endLine`, the old side marked. */
function where(f: DiffFinding): string {
  const range = f.endLine && f.endLine !== f.line ? `${f.line}-${f.endLine}` : `${f.line}`
  return `${f.file}:${range}${sideOf(f) === 'old' ? ' (old)' : ''}`
}

const MARK = { add: '+', del: '-', ctx: ' ', meta: '\\' }

/** A line number cell's content, linked to that line when the document names a repository. */
type LineCell = (side: 'new' | 'old', n: number | undefined) => string

/**
 * The line number cells of one file: each a link to the line in the pull request's file diff when
 * `pr` is given, else to the file at `head` (new side) or `base` (old side).
 */
function lineCells(
  b: DiffBlock,
  file: DiffFile,
  ctx: RenderContext | undefined,
  stop: { on: boolean },
): LineCell {
  const remote = ctx?.doc.repo?.remote
  // render can run on a document that failed check, so a value that is not a ref is not linked.
  const head = isRef(b.head) ? b.head : ctx?.doc.repo?.commit
  const href = (side: 'new' | 'old', line: number) => {
    const path = repoPath(side === 'new' ? file.newPath : file.oldPath)
    const ref = side === 'new' ? head : b.base
    if (!path) return undefined
    if (isLine(b.pr))
      return sourceUrl(remote, {
        kind: 'pr-line',
        pr: b.pr,
        path: repoPath(filePath(file)) ?? path,
        side,
        line,
      })
    return isRef(ref) ? sourceUrl(remote, { kind: 'blob', ref, path, line }) : undefined
  }
  return (side, n) => {
    if (n === undefined) return ''
    const url = href(side, n)
    const html = lineNo(n, url, '', stop.on && !!url)
    if (url) stop.on = false
    return html
  }
}

/** One table row per line of the hunk, in order; the code is highlighted for the file's language. */
function hunkRows(
  file: DiffFile,
  h: DiffHunk,
  marks: (i: number) => string,
  hit: (i: number) => boolean,
  num: LineCell,
) {
  // Each side highlighted as its own text, so a token left open in the old lines (a comment, a
  // string) does not colour the new ones; a context line takes the new side's colouring.
  const side = (keep: DiffLine['kind']) => {
    const lines = h.lines.filter((l) => l.kind === 'ctx' || l.kind === keep)
    const html = highlightLines(lines.map((l) => l.text).join('\n'), filePath(file))
    return new Map(lines.map((l, i) => [l, html[i] ?? '']))
  }
  const olds = side('del')
  const news = side('add')
  return h.lines.map((l, i) => {
    const html =
      l.kind === 'meta' ? `<em>${escapeHtml(l.text)}</em>` : (news.get(l) ?? olds.get(l) ?? '')
    return `<tr class="dr ${l.kind}${hit(i) ? ' hit' : ''}"><td class="dn">${num('old', l.oldNo)}</td><td class="dn">${num('new', l.newNo)}</td><td class="dm">${MARK[l.kind]}</td><td class="db">${marks(i)}</td><td class="dc"><code>${html}</code></td></tr>`
  })
}

const table = (rows: string[]) =>
  `<div class="dscroll" tabindex="0"><table class="dtable"><tbody>${rows.join('')}</tbody></table></div>`

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

function head(b: DiffBlock, files: DiffFile[]): { text: string; add: number; del: number } {
  let add = 0
  let del = 0
  for (const f of files) {
    const c = countLines(f)
    add += c.add
    del += c.del
  }
  const cmp = b.base || b.head ? `${b.base ?? '?'} → ${b.head ?? '?'}` : ''
  return { text: [cmp, count(files.length, 'file')].filter(Boolean).join(' · '), add, del }
}

export function render(b: DiffBlock, ctx?: RenderContext): BlockOut {
  const stop = { on: true }
  const files = parseUnifiedDiff(b.diff ?? '')
  const findings = b.findings ?? []
  // Which findings cover which row, `fileIndex:side:line` to finding numbers; a badge goes on a
  // finding's first line only, the highlight on every line it covers.
  const marked = new Map<string, number[]>()
  const firsts = new Set<string>()
  // A finding's fold sits under its last line.
  const lasts = new Set<string>()
  findings.forEach((f, i) => {
    const fi = files.findIndex((x) => x === fileOf(files, f))
    firsts.add(`${i}:${fi}:${sideOf(f)}:${f.line}`)
    lasts.add(`${i}:${fi}:${sideOf(f)}:${endOf(f)}`)
    for (let n = f.line; n <= endOf(f) && n < f.line + 5000; n++) {
      const k = `${fi}:${sideOf(f)}:${n}`
      marked.set(k, [...(marked.get(k) ?? []), i])
    }
  })
  const badge = (i: number) =>
    `<button type="button" class="badge" data-select="${escapeHtml(findings[i]!.id)}" title="${escapeHtml(findings[i]!.title)}">${i + 1}</button>`
  const sum = head(b, files)
  const body = files.map((file, fi) => {
    const c = countLines(file)
    const name = filePath(file)
    const num = lineCells(b, file, ctx, stop)
    const title =
      file.status === 'renamed'
        ? `${escapeHtml(file.oldPath)} → ${escapeHtml(file.newPath)}`
        : escapeHtml(name)
    const hunks = file.binary
      ? '<div class="dnote">Binary file not shown.</div>'
      : file.hunks
          .map((h) => {
            // The findings covering row i, each with whether the row is its first line. A
            // context line is on both sides, so an old-side finding marks it too.
            const keys = (i: number) => {
              const l = h.lines[i]!
              const out: string[] = []
              if (l.newNo !== undefined) out.push(`${fi}:new:${l.newNo}`)
              if (l.oldNo !== undefined) out.push(`${fi}:old:${l.oldNo}`)
              return out
            }
            const at = (i: number) => {
              const n = new Map<number, boolean>()
              for (const k of keys(i))
                for (const f of marked.get(k) ?? []) n.set(f, n.get(f) || firsts.has(`${f}:${k}`))
              return n
            }
            const ends = (i: number) => [
              ...new Set(
                keys(i).flatMap((k) => (marked.get(k) ?? []).filter((f) => lasts.has(`${f}:${k}`))),
              ),
            ]
            const rows = hunkRows(
              file,
              h,
              (i) =>
                [...at(i)]
                  .filter(([, first]) => first)
                  .map(([f]) => badge(f))
                  .join(''),
              (i) => at(i).size > 0,
              num,
            ).map(
              (r, i) =>
                r +
                ends(i)
                  .map(
                    (f) =>
                      `<tr class="more-row"><td colspan="5">${moreSlot(findings[f]!.id, true)}</td></tr>`,
                  )
                  .join(''),
            )
            return `<div class="dhunk">${escapeHtml(h.header)}</div>${table(rows)}`
          })
          .join('')
    return `<div class="dfile"><div class="dfile-head"><span class="chip st-${file.status}">${file.status}</span> <code>${title}</code><span class="dcount"><span class="plus">+${c.add}</span> <span class="minus">−${c.del}</span></span></div>${hunks}</div>`
  })
  const left = `<div class="udiff"><div class="dsum">${escapeHtml(sum.text)} · <span class="plus">+${sum.add}</span> <span class="minus">−${sum.del}</span></div>${body.join('')}</div>`
  const sections = findings.map((f, i) => {
    const t = tone(f.severity, b.severities)
    const source: Source | Source[] | undefined =
      f.source ??
      (sideOf(f) === 'new'
        ? {
            uri: f.file,
            range: {
              start: { line: f.line - 1, character: 0 },
              end: { line: endOf(f), character: 0 },
            },
          }
        : undefined)
    const suggestion = f.suggestion
      ? `<pre class="code">${highlightLines(f.suggestion, f.file).join('\n')}</pre>`
      : ''
    return {
      id: f.id,
      n: i + 1,
      title: f.title,
      summary: f.summary,
      source,
      html: `<h2>${i + 1}. ${escapeHtml(f.title)}</h2><div class="kicker">${f.severity ? `<span class="chip tone-${t}">${escapeHtml(f.severity)}</span> ` : ''}${f.category ? `${escapeHtml(f.category)} · ` : ''}<code>${escapeHtml(where(f))}</code></div>${prose(f.detail)}${suggestion}${f.warnings?.map((w) => `<div class="warn">${escapeHtml(w)}</div>`).join('') ?? ''}`,
    }
  })
  return { left, sections }
}

const isLine = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0

export function check(b: DiffBlock, at: string): string[] {
  const errors: string[] = []
  const files = parseUnifiedDiff(b.diff)
  if (b.pr !== undefined && !isLine(b.pr))
    errors.push(`${at}: \`pr\` must be a pull request number`)
  for (const k of ['base', 'head'] as const)
    if (b[k] !== undefined && !isRef(b[k]))
      errors.push(`${at}: \`${k}\` must be a commit sha or ref name`)
  if (!files.length) errors.push(`${at}: \`diff\` has no files; paste unified diff text`)
  for (const f of files)
    for (const p of f.problems) errors.push(`${at}: \`diff\` ${filePath(f) || '?'}: ${p}`)
  for (const [k, v] of Object.entries(b.severities ?? {}))
    if (!oneOf(v, TONES, undefined))
      errors.push(`${at}: \`severities.${k}\` must be ok, warn, bad or skip`)
  for (const [i, f] of b.findings.entries()) {
    const bad = (msg: string) => errors.push(`${itemAt(at, 'findings', i, f)}: ${msg}`)
    if (f.side && !oneOf(f.side, SIDES, undefined)) bad('`side` must be new or old')
    if (!isLine(f.line)) bad('`line` must be a positive whole number')
    if (f.endLine !== undefined && (!isLine(f.endLine) || (isLine(f.line) && f.endLine < f.line)))
      bad('`endLine` must be a whole number no smaller than `line`')
    const file = fileOf(files, f)
    if (!file) {
      if (files.length)
        bad(`\`file\` "${f.file}" is not in the diff (${files.map(filePath).join(', ')})`)
      continue
    }
    if (file.binary) {
      bad(`\`file\` "${f.file}" is binary; a finding needs lines to anchor to`)
      continue
    }
    if (!isLine(f.line) || (f.endLine !== undefined && !isLine(f.endLine))) continue
    const side = sideOf(f) === 'old' ? 'old' : 'new'
    const first = lineInHunk(file, side, f.line)
    const last = lineInHunk(file, side, endOf(f))
    const ranges = file.hunks
      .map((h) =>
        side === 'new'
          ? `${h.newStart}-${h.newStart + h.newLines - 1}`
          : `${h.oldStart}-${h.oldStart + h.oldLines - 1}`,
      )
      .join(', ')
    const lines = `${side} line ${f.line === endOf(f) ? f.line : `${f.line}-${endOf(f)}`}`
    if (first < 0 || last < 0)
      bad(
        `${lines} is not in any hunk of ${filePath(file)} (${side} hunks cover ${ranges || 'nothing'})`,
      )
    else if (first !== last)
      bad(
        `${lines} spans hunks ${first + 1} and ${last + 1} of ${filePath(file)} (${side} hunks cover ${ranges}); anchor within one hunk`,
      )
    else {
      const key = side === 'new' ? 'newNo' : 'oldNo'
      const have = new Set(file.hunks[first]!.lines.map((l) => l[key]))
      for (let n = f.line; n <= endOf(f); n++)
        if (!have.has(n)) {
          bad(`${side} line ${n} is not in ${filePath(file)} (${side} hunks cover ${ranges})`)
          break
        }
    }
  }
  return errors
}

/** The one link a diff's markdown carries: its pull request's files, else the comparison. */
function changeLink(b: DiffBlock, ctx?: RenderContext): string {
  const remote = ctx?.doc.repo?.remote
  if (isLine(b.pr)) {
    const url = sourceUrl(remote, { kind: 'pr', pr: b.pr })
    return url ? `[Pull request #${b.pr}](<${url}>)` : ''
  }
  const url =
    isRef(b.base) && isRef(b.head)
      ? sourceUrl(remote, { kind: 'compare', base: b.base, head: b.head })
      : undefined
  return url ? `[Compare ${mdText(b.base!)}...${mdText(b.head!)}](<${url}>)` : ''
}

export function markdown(b: DiffBlock, ctx?: RenderContext): string {
  const files = parseUnifiedDiff(b.diff ?? '')
  const sum = head(b, files)
  const findings = (b.findings ?? []).map((f, i) => {
    const line = `${i + 1}. **${mdText(f.title)}**${f.severity ? ` · ${mdText(f.severity)}` : ''}${f.category ? ` · ${mdText(f.category)}` : ''} · ${codeSpan(where(f))} — ${mdText(f.summary)} ${idMark(f.id)}`
    const body = parts(
      f.detail ? mdProse(f.detail) : '',
      f.suggestion ? `Suggestion:\n\n${fence(f.suggestion, extOf(f.file))}` : '',
      ...(f.warnings ?? []).map((w) => `⚠ ${mdText(w)}`),
    )
    return parts(line, body ? indent(body) : '')
  })
  return parts(
    `${mdText(sum.text)} · +${sum.add} −${sum.del}`,
    changeLink(b, ctx),
    items(findings),
    fence(b.diff?.replace(/\r\n/g, '\n'), 'diff'),
  )
}

const extOf = (path: string): string => path.split('/').pop()!.split('.').slice(1).pop() ?? ''

export default defineBlock<DiffBlock>({
  type: 'diff',
  category: 'changes',
  tags: ['code', 'review', 'sdlc'],
  summary: 'A unified diff with findings on its lines.',
  example: {
    id: 'change',
    type: 'diff',
    diff: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-const a = 1\n+const a = 2\n',
    findings: [
      {
        id: 'f1',
        title: 'Magic number',
        file: 'a.ts',
        line: 1,
        summary: 'Name the constant.',
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
})

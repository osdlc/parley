/**
 * The pieces of markdown the blocks write with: code spans, fences, tables, lists, locations and a
 * question. They sit apart from `markdown.ts`, which reaches the block registry, so a block can
 * import them without a cycle.
 */
import {
  localPath,
  priorityWord,
  repoPath,
  type DocMeta,
  type Question,
  type Repo,
  type Source,
} from './doc.ts'
import { mediaMarkdown } from './media.ts'
import { idMark, mdLine, mdProse, mdText } from './md-text.ts'
import { sourceUrl } from './source-url.ts'

export * from './md-text.ts'

/**
 * `path:L12` for a source, or the list of them. A repo path prints as itself; any other path
 * prints only its file name, so an export carries no local path; one with no name prints nothing.
 */
export function loc(source: Source | Source[] | undefined): string {
  if (!source) return ''
  const list = Array.isArray(source) ? source : [source]
  return list
    .map((s) => {
      const uri = typeof s.uri === 'string' ? s.uri : ''
      const path =
        repoPath(uri) ?? (localPath(uri) ?? uri).split(/[\\/]/).filter(Boolean).pop() ?? ''
      const line = Number.isInteger(s.range?.start?.line) ? `:L${s.range!.start.line + 1}` : ''
      return path ? codeSpan(`${path}${line}`) : ''
    })
    .filter(Boolean)
    .join(', ')
}

/**
 * A block's sources as links to their lines at `repo.commit`, one per source, on a `Source:` line;
 * a source the host cannot link prints as `loc` does. Empty with no source.
 */
export function sourceLine(source: Source | Source[] | undefined, repo?: Repo): string {
  if (!source) return ''
  const list = (Array.isArray(source) ? source : [source]).map((s) => {
    const label = loc(s)
    const path = typeof s.uri === 'string' ? repoPath(s.uri) : undefined
    const r = s.range
    const line = Number.isInteger(r?.start?.line) ? r!.start.line + 1 : undefined
    const end =
      line && Number.isInteger(r?.end?.line)
        ? Math.max(line, r!.end.line + (r!.end.character > 0 ? 1 : 0))
        : undefined
    const url =
      path && repo && sourceUrl(repo.remote, { kind: 'blob', ref: repo.commit, path, line, end })
    return url ? `[${label}](<${url}>)` : label
  })
  return list.some(Boolean) ? `Source: ${list.filter(Boolean).join(', ')}` : ''
}

/**
 * Inline code for `text` on one line: line breaks become spaces, and the backtick run around it is
 * one longer than the longest inside it. Text that starts or ends with a space or a backtick gets
 * one space of padding inside each end, which CommonMark strips again.
 */
export function codeSpan(text: string): string {
  const line = text.replace(/\r\n?|\n/g, ' ')
  const longest = Math.max(0, ...(line.match(/`+/g) ?? []).map((run) => run.length))
  const ticks = '`'.repeat(longest + 1)
  const pad = /^[ `]|[ `]$/.test(line) && line.trim() ? ' ' : ''
  return `${ticks}${pad}${line}${pad}${ticks}`
}

/** A code fence one backtick longer than the longest run of backticks in `code`, and at least three. */
export function fence(code: string | undefined, lang = ''): string {
  if (!code) return ''
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length))
  const ticks = '`'.repeat(Math.max(3, longest + 1))
  return `${ticks}${lang}\n${code.replace(/\n$/, '')}\n${ticks}`
}

/** Paragraphs as given, blank line separated; a `<` outside code is escaped (see `mdProse`). */
export function para(text: string | undefined): string {
  return mdProse(text?.trim() ?? '')
}

/** One markdown table. Cells are escaped for the pipe. A column whose `right` entry is true aligns right. */
export function table(header: string[], rows: string[][], right: boolean[] = []): string {
  // A pipe already escaped (an odd run of backslashes before it) stays as it is.
  const cell = (s: string) =>
    s.replace(/(\\*)\|/g, (m, bs: string) => (bs.length % 2 ? m : `${bs}\\|`)).replace(/\n/g, ' ')
  return `| ${header.map(cell).join(' | ')} |\n| ${header.map((_, i) => (right[i] ? '--:' : '---')).join(' | ')} |\n${rows.map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n')}\n`
}

/** Indent a list item's body under its marker; blank lines stay empty. */
export function indent(body: string): string {
  return body
    .trim()
    .split('\n')
    .map((l) => (l.trim() ? '   ' + l : ''))
    .join('\n')
}

/** Join list items; a blank line separates two when the first ends in a fence, which the formatter wants. */
export function items(list: string[]): string {
  return list
    .map((it, i) => (i < list.length - 1 && /```\s*$/.test(it) ? it + '\n' : it))
    .join('\n')
}

/** Join the non-empty parts with a blank line between them; a part keeps its own indentation. */
export function parts(...xs: (string | undefined | false)[]): string {
  return xs
    .filter((x): x is string => !!x && !!x.trim())
    .map((x) => x.replace(/^\n+|\s+$/g, ''))
    .join('\n\n')
}

export function questionMarkdown(
  q: Question,
  n: number,
  doc: Pick<DocMeta, 'storybook'> = {},
  mark = idMark(q.id),
): string {
  const word = priorityWord(q.priority)
  const head = `${n}. ${q.group ? `_${mdText(q.group)}:_ ` : ''}**${mdText(q.prompt)}**${q.about ? ` _(about ${codeSpan(q.about)})_` : ''}${q.status === 'closed' ? ' _(closed)_' : ''}${word ? ` _(${word})_` : ''} ${mark}`
  const closed =
    q.status === 'closed' && q.resolution ? [`   - **Resolution:** ${mdLine(q.resolution)}`] : []
  const media = mediaMarkdown(q, doc, '   ')
  if (q.kind === 'text') return [head, ...closed, ...media, '   - _free text_'].join('\n')
  const opts = (q.options ?? []).flatMap((o) => [
    `   - [ ] ${mdText(o.title)}${o.id === q.recommended && q.status !== 'closed' ? ' **(recommended)**' : ''}${o.detail ? ` — ${mdLine(o.detail)}` : ''}`,
    ...mediaMarkdown(o, doc, '     '),
  ])
  return [head, ...closed, ...media, q.kind === 'multi' ? '   _choose any_' : '', ...opts]
    .filter(Boolean)
    .join('\n')
}

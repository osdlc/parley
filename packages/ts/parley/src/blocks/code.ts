/** A short piece of code shown exactly as written: a signature, a doc comment, a usage example. */
import { ctl } from '../lib/page/icons.ts'
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, prose, repoPath } from '../lib/doc.ts'
import { lineNo } from '../lib/excerpt.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { highlightLines } from '../lib/highlight.ts'
import { fence, mdLine, parts } from '../lib/md-kit.ts'
import { sourceUrl } from '../lib/source-url.ts'
import type { BlockBase, CodeBlock } from './types.ts'
import { defineBlock, type RenderContext } from './define.ts'

export const shape = {
  code: 'string',
  'language?': 'string',
  'caption?': 'string',
} satisfies ShapeOf<Omit<CodeBlock, keyof BlockBase>>

/** A short token that names a language: `ts`, `c++`, `c#`, `objective-c`. */
const LANGUAGE = /^[A-Za-z0-9+#.-]{1,20}$/

/** `console` and `log` are coloured here by line, not by `highlightLines`. */
const isTerminal = (b: CodeBlock) => b.language === 'console' || b.language === 'log'

/**
 * Compact on purpose: the bundle has no minifier. Text stays in the line, so colour is never the only
 * cue. Dim text is `--muted` pulled toward `--fg`: 6.1:1 on the code background in light, 7.9:1 in dark.
 */
const TERMINAL_CSS = `.code-block .lg-ps{color:var(--ok-text);font-weight:600}
.code-block .lg-dim{color:color-mix(in srgb,var(--muted) 75%,var(--fg))}
.code-block .lg-err{color:var(--danger-text)}
.code-block .lg-warn{color:var(--warn-text)}
.code-block .lg-lv{font-weight:700}
`

export const css = (b: CodeBlock): string => (isTerminal(b) ? TERMINAL_CSS : '')

const span = (cls: string, text: string) => `<span class="${cls}">${escapeHtml(text)}</span>`
/** An error or warning line begins with the word, or holds it before a colon: `error: x`, `Failed to run`, not "0 errors". */
const ERROR =
  /^\s*[[(]?(?:error|fatal|panic|exception|fail(?:ed|ure)?)\b|\b(?:error|fatal|exception):/i
const WARN = /^\s*[[(]?warn(?:ing)?\b|\bwarn(?:ing)?:/i
const PROMPT = /^(?:\$|%|>|PS [^>\n]*>)(?= |$)/
const STAMP = /^\[?(?:\d{4}-\d\d-\d\d[T ])?\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\]?/
const LEVEL = /^(\s*[[(]?)(FATAL|CRITICAL|ERROR|ERR|WARN(?:ING)?|INFO|DEBUG|TRACE)(?=\b)([\])]?)/i

/** A console session: `$ ` lines are the commands; output lines that name an error or warning stand out. */
function consoleLine(line: string): string {
  const p = PROMPT.exec(line)
  if (p) return span('lg-ps', p[0]) + escapeHtml(line.slice(p[0].length))
  if (ERROR.test(line)) return span('lg-err', line)
  if (WARN.test(line)) return span('lg-warn', line)
  return escapeHtml(line)
}

/** A log: the time dimmed, the level in bold; error and warn lines coloured whole, debug and trace dimmed. */
function logLine(line: string): string {
  const t = STAMP.exec(line)
  const head = t ? span('lg-dim', t[0]) : ''
  const rest = line.slice(t ? t[0].length : 0)
  const l = LEVEL.exec(rest)
  const level = l?.[2]?.toUpperCase() ?? ''
  const cls = /^(?:FATAL|CRITICAL|ERR)/.test(level)
    ? 'lg-err'
    : level.startsWith('WARN')
      ? 'lg-warn'
      : /^(?:DEBUG|TRACE)/.test(level)
        ? 'lg-dim'
        : ''
  if (!l) return head + (ERROR.test(rest) ? span('lg-err', rest) : escapeHtml(rest))
  const after = rest.slice(l[0].length)
  const body = cls ? span(cls, after) : escapeHtml(after)
  return head + escapeHtml(l[1]!) + span(`lg-lv ${cls}`.trim(), l[2]!) + escapeHtml(l[3]!) + body
}

/**
 * Where the listing's lines are in the repository: the block's `source` with a `range`. Lines are
 * numbered from its start, and each number links to its line at `repo.commit` when the host can.
 */
function numbering(b: CodeBlock, ctx?: RenderContext) {
  const src = Array.isArray(b.source) ? b.source[0] : b.source
  const start = src?.range?.start?.line
  if (!src || !Number.isInteger(start) || start! < 0) return undefined
  const path = repoPath(String(src.uri))
  const repo = ctx?.doc.repo
  return {
    first: start! + 1,
    href: (n: number) =>
      path && repo
        ? sourceUrl(repo.remote, { kind: 'blob', ref: repo.commit, path, line: n })
        : undefined,
  }
}

export function render(b: CodeBlock, ctx?: RenderContext): BlockOut {
  const id = `code-${escapeHtml(b.id)}`
  const name = b.title || b.language
  // HTML drops one newline right after `<pre>`, so a listing that starts with one needs another.
  const lead = b.code.startsWith('\n') ? '\n' : ''
  // `highlightLines` returns plain escaped lines for a language it has no rules for.
  const rows = isTerminal(b)
    ? b.code.split('\n').map(b.language === 'log' ? logLine : consoleLine)
    : b.language
      ? highlightLines(b.code, `x.${b.language}`)
      : b.code.split('\n').map(escapeHtml)
  const num = numbering(b, ctx)
  const html = (
    num
      ? rows.map((r, i) => lineNo(num.first + i, num.href(num.first + i), 'ex-ln', i === 0) + r)
      : rows
  ).join('\n')
  const left = `<div class="code-block" data-node="${escapeHtml(b.id)}"><div class="code-head"><span class="code-lang">${escapeHtml(b.language ?? 'code')}</span><button type="button" class="quiet copy" data-copy="${id}" title="Copy">${ctl('copy', 'Copy')}</button></div><pre class="code" id="${id}" tabindex="0" aria-label="${name ? `Code: ${escapeHtml(name)}` : 'Code'}">${lead}${html}</pre>${b.caption ? `<div class="code-caption">${prose(b.caption)}</div>` : ''}</div>`
  return {
    left,
    sections: [{ id: b.id, title: name || 'Code', html: '', source: b.source }],
  }
}

export function check(b: CodeBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.code.trim()) errors.push(`${at}: \`code\` is blank`)
  if (b.language !== undefined && !LANGUAGE.test(b.language))
    errors.push(`${at}: \`language\` must be a short name such as ts, py or sql`)
  return errors
}

/**
 * A listing numbered from its `source.range` should have as many lines as the range covers; else
 * the numbers past the range, and their links, point at other lines. A warning: the code still shows.
 */
export function warn(b: CodeBlock, at: string): string[] {
  const r = (Array.isArray(b.source) ? b.source[0] : b.source)?.range
  if (!r || ![r.start?.line, r.end?.line, r.end?.character].every(Number.isInteger)) return []
  const want = Math.max(1, r.end.line + (r.end.character > 0 ? 1 : 0) - r.start.line)
  const have = b.code.replace(/\n$/, '').split('\n').length
  return have === want
    ? []
    : [
        `${at}: \`code\` has ${have} lines but \`source.range\` covers ${want}; the line numbers follow the code`,
      ]
}

export function markdown(b: CodeBlock): string {
  return parts(fence(b.code, b.language ?? ''), b.caption ? mdLine(b.caption) : '')
}

export default defineBlock<CodeBlock>({
  type: 'code',
  category: 'writing',
  tags: ['code', 'text', 'log', 'api'],
  summary: 'A listing shown as written, or terminal and log output.',
  example: {
    id: 'sig-create',
    type: 'code',
    title: 'createOrder',
    language: 'ts',
    code: 'export function createOrder(\n  cart: Cart,\n  opts?: { dryRun?: boolean },\n): Order',
    caption: 'The public entry point. `dryRun` skips the write.',
  },
  shape,
  render,
  check,
  warn,
  markdown,
  css,
})

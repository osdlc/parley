/**
 * The text pieces every markdown writer shares: escaping a reader's words and writing an id comment.
 * A leaf module, so media, regions and the kit can all use it.
 */

/** A stretch of markdown that is code (a fence or a code span) or text. */
interface Seg {
  code: boolean
  text: string
}

/** The text of one paragraph as code spans and text. A span closes on a run of the same length. */
function spans(s: string, out: Seg[]): void {
  let text = ''
  const flush = () => {
    if (text) out.push({ code: false, text })
    text = ''
  }
  for (let i = 0; i < s.length;) {
    const c = s[i]
    if (c === '\\') {
      // A backslash escapes the next character, a backtick included.
      let j = i
      while (s[j] === '\\') j++
      const odd = (j - i) % 2 === 1 && j < s.length
      text += s.slice(i, odd ? j + 1 : j)
      i = odd ? j + 1 : j
    } else if (c === '`') {
      let j = i
      while (s[j] === '`') j++
      const n = j - i
      let k = j
      let end = -1
      while (k < s.length) {
        if (s[k] !== '`') {
          k++
          continue
        }
        let m = k
        while (s[m] === '`') m++
        if (m - k === n) {
          end = m
          break
        }
        k = m
      }
      if (end < 0) {
        text += s.slice(i, j)
        i = j
      } else {
        flush()
        out.push({ code: true, text: s.slice(i, end) })
        i = end
      }
    } else {
      text += c
      i++
    }
  }
  flush()
}

/**
 * Markdown split into code (fenced blocks and code spans, as CommonMark reads them) and the text
 * between. A span never crosses a blank line. Shared by `mdProse` and the export reader, so the
 * two agree on what is code.
 */
export function segments(s: string, state?: { open?: string }): Seg[] {
  const out: Seg[] = []
  let para = ''
  let fence: { ch: string; n: number } | undefined
  const flush = () => {
    if (para) spans(para, out)
    para = ''
  }
  const lines = s.split('\n')
  lines.forEach((line, i) => {
    const nl = i < lines.length - 1 ? '\n' : ''
    if (fence) {
      out.push({ code: true, text: line + nl })
      const close = /^ {0,3}(`+|~+)[ \t]*$/.exec(line)
      if (close && close[1]![0] === fence.ch && close[1]!.length >= fence.n) fence = undefined
      return
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (open && !(open[1]![0] === '`' && open[2]!.includes('`'))) {
      flush()
      fence = { ch: open[1]![0]!, n: open[1]!.length }
      out.push({ code: true, text: line + nl })
    } else if (!line.trim()) {
      flush()
      out.push({ code: false, text: line + nl })
    } else para += line + nl
  })
  flush()
  if (state && fence) state.open = fence.ch.repeat(fence.n)
  return out
}

/** A `<` in text that is live: an even run of backslashes (none counts) comes before it. */
const LIVE_LT = /(\\*)</g

/** A link whose target runs script; the text is kept and the link dropped. */
const SCRIPT_LINK = /\[([^\]]*)\]\(\s*<?\s*(?:javascript|vbscript|data):(?:[^()]|\([^)]*\))*\)/gi

/**
 * Prose a reader wrote as markdown (a `detail`, a `text`, a caption): code spans and fences stay as
 * written. Outside them a live `<` is escaped, so the text cannot open raw HTML or fake an id
 * comment, and a link to `javascript:`, `vbscript:` or `data:` becomes its text. A fence left open is closed.
 */
export function mdProse(s: string): string {
  const state: { open?: string } = {}
  const text = segments(s, state)
    .map(({ code, text }) =>
      code
        ? text
        : text
            .replace(SCRIPT_LINK, '$1')
            .replace(LIVE_LT, (_, b: string) => (b.length % 2 ? b + '<' : b + '\\<')),
    )
    .join('')
  // A fence the text leaves open would run on over the blocks that follow; close it.
  return state.open ? `${text}${text.endsWith('\n') ? '' : '\n'}${state.open}` : text
}

/** Markdown prose on one line: the whitespace runs become one space, then as `mdProse`. */
export const mdLine = (s: string) => mdProse(s.trim().replace(/\s+/g, ' '))

/**
 * The id comment that ties a line of the export to an item in the JSON: `<!-- parley:item <id> -->`,
 * invisible on GitHub. An id is written so the comment stays valid in every place a line can go:
 * `%`, whitespace, `<`, `>`, `|`, backtick and `\` are percent-encoded, and so is a `-` that would
 * make `--` or end the text. `hash` (12 hex digits) is the content hash of the item's JSON, set on
 * blocks and questions.
 */
export function idMark(id: string, hash?: string): string {
  const safe = id.replace(/[%\s<>|`\\]/g, encodeURIComponent).replace(/-(?=-|$)/g, '%2D')
  return `<!-- parley:item ${safe || '%00'}${hash ? ` hash=${hash}` : ''} -->`
}

/**
 * Text as one line of markdown that reads as written: no markup, no raw HTML, no line breaks. `_`
 * is escaped only at a word edge (inside a word CommonMark reads it as a letter); `*` always is.
 * A leading `>`, or a `#`, `-`, `+` or `1.` that would start a heading, list or rule, is escaped, so
 * text at the start of a line stays text.
 */
export const mdText = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .replace(/[\\`*[\]<>|]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\$&')
    .replace(/^(\s*)(>|[#+-](?=[\s#-]|$))/, '$1\\$2')
    .replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2')

/** A link target safe inside `](...)`: space, parentheses and angle brackets percent-encoded. */
export const mdTarget = (href: string) =>
  href.replace(
    /[\s()<>]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  )

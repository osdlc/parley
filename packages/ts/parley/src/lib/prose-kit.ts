/**
 * The text kit shared by the server and the page script: `escapeHtml`, the link rules, `prose`, and
 * the small helpers `cut` and `plural`. The page script draws comments and replies in the browser, so it gets a bundled copy of
 * this module (`proseKitJs` in `page/minify.ts`). It imports nothing, so the copy stays small.
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
const UNESCAPES: Record<string, string> = {
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  amp: '&',
}

/**
 * Text safe in element content and in a quoted attribute. Takes any value, since a document that
 * fails `check` still renders: a number prints as itself, `null` and `undefined` as nothing.
 */
export const escapeHtml = (text: unknown): string =>
  String(text ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]!)

/** `text` in at most `max` characters: a longer one ends in "…", with no space before it. */
export const cut = (text: string, max: number): string =>
  text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text

/** A count and its noun: `plural(2, 'thread')` is "2 threads". `many` is for a plural that is not `one` and an s. */
export const plural = (n: number, one: string, many = one + 's'): string =>
  `${n} ${n === 1 ? one : many}`

/** Undo `escapeHtml` for the characters it rewrites. */
const unescapeHtml = (text: string): string =>
  text.replace(/&(lt|gt|quot|#39|amp);/g, (_m, e: string) => UNESCAPES[e]!)

/**
 * The path a mounted server serves under (\`createHandler\`'s \`base\`), for the links written to the
 * server's own routes (\`/d/\`, \`/f/\`, \`/w/\`). Empty for a server at \`/\` and for a static page.
 * \`withBase\` sets it for one synchronous render; the page script renders its prose under
 * \`DATA.base\`.
 */
let base = ''

/** \`path\`, a root-relative server route, under the current base. */
export const route = (path: string): string => base + path

export function withBase<T>(at: string | undefined, render: () => T): T {
  const before = base
  base = at ?? ''
  try {
    return render()
  } finally {
    base = before
  }
}

/** A repo path as URL path segments: each segment percent-encoded, the `/`s kept. */
export const encodePath = (path: string): string =>
  path.split('/').map(encodeURIComponent).join('/')

/**
 * A `[[name]]` or `[[name|label]]` as an anchor through the server's /w/. `name` is already
 * HTML-escaped. The page asks the server which ones resolve and unlinks the rest.
 */
export function wikilinkHtml(name: string): string {
  const [target = '', label] = name.split('|').map((s) => s.trim())
  return `<a class="wikilink" data-wikilink="${target}" href="${route('/w/')}${encodeURIComponent(unescapeHtml(target))}">${label ?? target}</a>`
}

/**
 * What a link target in markdown or prose becomes. `http:`, `https:`, `mailto:` and `#fragment`
 * pass as they are; any other `scheme:` (`javascript:`, `data:`, `file:`) gets no target at all, so
 * the caller renders plain text. Anything else is a repo path, served by /f/: rebased on the folder
 * by `rebase` when given (the server resolves it against the document's folder), and undefined when
 * it climbs out of the repo. `href` is already
 * HTML-escaped and in URL form (`%20` for a space); the result is safe inside a double-quoted attribute.
 */
export function linkTarget(
  href: string,
  rebase?: (path: string) => string,
): { kind: 'web' | 'mailto' | 'fragment' | 'repo'; href: string } | undefined {
  if (/^https?:/i.test(href)) return { kind: 'web', href }
  if (/^mailto:/i.test(href)) return { kind: 'mailto', href }
  if (href.startsWith('#')) return { kind: 'fragment', href }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return undefined
  const [path = '', ...rest] = unescapeHtml(href).split('#')
  let decoded: string
  try {
    decoded = decodeURIComponent(path)
  } catch {
    return undefined
  }
  const rel = rebase ? rebase(decoded) : decoded.replace(/^\.?\//, '')
  if (!rel || rel.startsWith('/') || rel.split('/').includes('..')) return undefined
  const hash = rest.length ? `#${escapeHtml(rest.join('#'))}` : ''
  try {
    return { kind: 'repo', href: `${route('/f/')}${escapeHtml(encodePath(rel))}${hash}` }
  } catch {
    // A lone surrogate cannot be percent-encoded, so the path names no file.
    return undefined
  }
}

/**
 * A `[label](target)`: a web link opens in a new tab, a repo path in the page's file viewer,
 * `mailto:` and `#anchor` stay as written, any other scheme is just the label. Both arguments are
 * already HTML-escaped.
 */
export function linkHtml(label: string, href: string): string {
  const t = linkTarget(href)
  if (!t) return label
  if (t.kind === 'web') return `<a href="${t.href}" target="_blank" rel="noopener">${label}</a>`
  if (t.kind === 'repo') return `<a class="file-link" href="${t.href}">${label}</a>`
  return `<a href="${t.href}">${label}</a>`
}

/**
 * One line of text: escaped, then code, wikilinks, links and bold. A line break at either end of
 * code (a fence shown as typed) goes outside it: Chromium lets the code's end padding hang past a
 * full line that ends in a break.
 */
const inline = (s: string): string =>
  escapeHtml(s)
    .split(/(`[^`]+`)/)
    .map((p) =>
      p.length > 1 && p.startsWith('`') && p.endsWith('`')
        ? p.slice(1, -1).replace(/^(\n*)([^]*?)(\n*)$/, '$1<code>$2</code>$3')
        : p
            .replace(/\[\[([^\]]+)\]\]/g, (_m, n: string) => wikilinkHtml(n))
            .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) =>
              linkHtml(label, href),
            ),
    )
    .join('')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')

/** The cells of a pipe row. `\|` is a literal pipe; a pipe inside `[[...]]` stays in its cell. */
function cells(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (/(^|[^\\])\|$/.test(s)) s = s.slice(0, -1)
  return s.split(/(?<!\\)\|(?![^[\]]*\]\])/).map((c) => c.trim().replace(/\\\|/g, '|'))
}

/** A paragraph of pipe rows: a header, a delimiter row with as many cells, then any rows. */
function table(lines: string[]): string {
  if (lines.length < 2 || !lines.every((l) => l.includes('|'))) return ''
  const head = cells(lines[0]!)
  const delim = cells(lines[1]!)
  if (delim.length !== head.length || !delim.every((c) => /^:?-+:?$/.test(c))) return ''
  const align = delim.map((c) =>
    c.endsWith(':') ? (c.startsWith(':') ? ' class="al-c"' : ' class="al-r"') : '',
  )
  const row = (tag: string, cs: string[]) =>
    `<tr>${head.map((_h, i) => `<${tag}${align[i]}>${inline(cs[i] ?? '')}</${tag}>`).join('')}</tr>`
  const body = lines
    .slice(2)
    .map((l) => row('td', cells(l)))
    .join('')
  return `<div class="tbl"><table><thead>${row('th', head)}</thead>${body ? `<tbody>${body}</tbody>` : ''}</table></div>`
}

/**
 * Plain text as HTML, escaped first. It renders paragraphs (split on blank lines), inline `code`,
 * **strong**, `[[wikilinks]]`, `[label](target)` links (outside code), `- ` bullet lists (a
 * paragraph where every line starts with `- `) and GFM pipe tables (a header row, a delimiter row
 * such as `| --- | :-: |`, then rows; `\|` is a literal pipe). Headings, italics, numbered and
 * nested lists and code fences show as typed. `keepBreaks` keeps a line break inside a paragraph.
 */
/** The words of `prose` text without its marks (code spans, links, bold, list dashes), on one line. */
export const proseWords = (text: string): string =>
  text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, (_m, n: string) => n.split('|').pop()!.trim())
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/^- /gm, '')
    .replace(/\s+/g, ' ')
    .trim()

export function prose(text: string | undefined, keepBreaks?: boolean): string {
  if (!text) return ''
  return String(text)
    .trim()
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split('\n')
      if (lines.every((l) => l.startsWith('- ')))
        return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`
      return table(lines) || `<p>${inline(lines.join(keepBreaks ? '\n' : ' '))}</p>`
    })
    .join('')
}

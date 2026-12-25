/**
 * The `code` block shows code exactly as written: line breaks, indentation and blank lines survive
 * in a `pre`, nothing in it is read as markup or markdown, the Copy button points at the `pre`, and
 * the markdown export keeps it as a fence.
 */
import { Parser } from 'htmlparser2'
import { describe, expect, test } from 'vitest'

import * as code from '../src/blocks/code.ts'
import type { CodeBlock } from '../src/blocks/types.ts'
import { checkBlock, checkDoc, type ParleyDoc, renderDoc } from '../src/lib/compose.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'

/** Tabs, leading spaces, a blank line, trailing spaces, and text that markdown and HTML would change. */
const CODE =
  'export function createOrder(\n\tcart: Cart,\n    opts?: { dryRun?: boolean },\n\n): Order  \n// **bold** [a](b) `x` <b>&amp;</b>\n```'

function doc(block: Record<string, unknown>): ParleyDoc {
  return {
    id: 'c',
    title: 'Code',
    created: '2026-10-21',
    blocks: [{ type: 'code', id: 'sig', code: CODE, ...block }],
  } as unknown as ParleyDoc
}

interface Pre {
  attrs: Record<string, string>
  text: string
  inner: string
}

/** Every `pre` in the page's HTML with its text content; the page's own script text is skipped. */
function pres(html: string): Pre[] {
  const out: Pre[] = []
  let depth = 0
  let cur: Pre | undefined
  let start = 0
  const parser: Parser = new Parser({
    onopentag(name, attrs) {
      if (name === 'pre' && depth++ === 0) {
        cur = { attrs, text: '', inner: '' }
        start = parser.endIndex + 1
      }
    },
    ontext(t) {
      if (cur) cur.text += t
    },
    onclosetag(name) {
      if (name === 'pre' && --depth === 0 && cur) {
        cur.inner = html.slice(start, parser.startIndex)
        out.push(cur)
        cur = undefined
      }
    },
  })
  parser.write(html)
  parser.end()
  return out
}

const codePre = (html: string) => pres(html).find((p) => p.attrs.id === 'code-sig')

describe('code block page', () => {
  test('the pre holds the code text exactly', () => {
    const pre = codePre(renderDoc(doc({})))
    expect(pre?.text).toBe(CODE)
  })

  test('an unknown language is plain escaped text; a known one keeps the same text in token spans', () => {
    const plain = codePre(renderDoc(doc({ language: 'nosuchlang' })))
    expect(plain?.text).toBe(CODE)
    expect(plain?.inner).not.toContain('<span')
    const ts = codePre(renderDoc(doc({ language: 'ts' })))
    expect(ts?.text).toBe(CODE)
    expect(ts?.inner).toContain('<span class="tk-kw">')
  })

  test('nothing in code, caption, title or language becomes markup', () => {
    const evil = '</pre><script>pwn()</script>&amp;'
    const html = renderDoc(doc({ code: evil, caption: evil, title: evil, language: 'ts' }))
    expect(html).not.toContain('<script>pwn()')
    expect(html).not.toContain('</pre><script')
    expect(codePre(html)?.text).toBe(evil)
  })

  test('the pre is focusable, named, and the Copy button points at it', () => {
    const html = renderDoc(doc({ title: 'createOrder' }))
    const pre = codePre(html)
    expect(pre?.attrs.tabindex).toBe('0')
    expect(pre?.attrs['aria-label']).toBe('Code: createOrder')
    expect(html).toContain('data-copy="code-sig"')
    expect(renderDoc(doc({ language: 'ts' }))).toMatch(/aria-label="Code: ts"/)
    expect(codePre(renderDoc(doc({})))?.attrs['aria-label']).toBe('Code')
  })

  test('a leading newline gets a second one after <pre>, which HTML would drop', () => {
    const pre = codePre(renderDoc(doc({ code: '\n\nfoo' })))
    expect(pre?.inner).toBe('\n\n\nfoo')
    expect(codePre(renderDoc(doc({ code: 'foo' })))?.inner).toBe('foo')
  })

  test('the Threads title and the pre name use the same text, also for an empty title', () => {
    const html = renderDoc(doc({ title: '', language: 'ts' }))
    expect(html).toMatch(/aria-label="Code: ts"/)
    expect(html).toContain('<h3 class="node-title">ts</h3>')
  })

  test('a caption renders as prose beside the listing, not inside the pre', () => {
    const html = renderDoc(doc({ caption: 'The entry point. `dryRun` skips the write.' }))
    expect(html).toContain('<code>dryRun</code>')
    expect(codePre(html)?.text).toBe(CODE)
  })
})

describe('code block check', () => {
  test('passes a good block', () => {
    expect(checkDoc(doc({ language: 'ts', caption: 'x' }))).toEqual([])
  })
  test.each([
    ['missing code', { code: undefined }],
    ['blank code', { code: '  \n ' }],
    ['a bad language', { language: 'not a token' }],
    ['a long language', { language: 'x'.repeat(21) }],
  ])('fails on %s', (name, patch) => {
    const errors = checkDoc(doc(patch)).join('\n')
    expect(errors).toContain(name.includes('language') ? '`language`' : '`code`')
    expect(errors).not.toMatch(/unknown/i)
  })
})

describe('code block markdown', () => {
  test('writes a fence with the language, longer than any backtick run in the code', () => {
    const md = renderMarkdown(doc({ language: 'ts', caption: 'Why.' }))
    expect(md).toContain('````ts\n' + CODE + '\n````')
    expect(md).toContain('Why.')
  })
  test('a plain fence when the code has no backticks', () => {
    const md = renderMarkdown(doc({ code: 'a\n  b', language: undefined }))
    expect(md).toContain('```\na\n  b\n```')
  })
})

const LISTING = 'function f(\n\ta: A,\n    b: B,\n\n): C {\n  // **not bold** <b>x</b> &amp;\n}'
const block = (over: Partial<CodeBlock> = {}): CodeBlock => ({
  id: 'sig',
  type: 'code',
  title: 'f',
  language: 'ts',
  code: LISTING,
  caption: 'The `f` entry point.',
  ...over,
})
/** A block with no title and no language. */
const bare = (over: Partial<CodeBlock> = {}): CodeBlock => ({
  id: 'sig',
  type: 'code',
  code: LISTING,
  ...over,
})
const docOf = (b: CodeBlock): ParleyDoc =>
  ({ id: 'd', title: 'D', created: '2026-10-21', blocks: [b] }) as unknown as ParleyDoc

/** The text inside `<pre class="code" ...>`, with its token spans removed and entities decoded. */
function listingText(html: string): string {
  const pre = /<pre class="code"[^>]*>([\s\S]*?)<\/pre>/.exec(html)![1]!
  return pre
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

describe('code block render and check, more cases', () => {
  test('escapes </pre> in the code, markup in the caption and a hostile language', () => {
    const left = code.render(bare({ code: 'a </pre><script>x</script>' })).left
    expect(left).toContain('a &lt;/pre&gt;&lt;script&gt;x&lt;/script&gt;')
    expect(left.match(/<\/pre>/g)).toHaveLength(1)
    const cap = code.render(block({ caption: '<img src=x onerror=1> <script>y</script>' })).left
    expect(cap).not.toContain('<img')
    expect(cap).not.toContain('<script>')
    const lang = code.render(block({ language: '"><script>z</script>' })).left
    expect(lang).not.toContain('<script>')
    expect(lang).toContain('&lt;script&gt;z&lt;/script&gt;')
    expect(lang).not.toMatch(/<[^>]*"><script/)
  })

  test('keeps trailing spaces', () => {
    expect(listingText(code.render(bare({ code: 'a  \nb \t' })).left)).toBe('a  \nb \t')
    expect(listingText(code.render(block({ code: 'const a = 1;   \n' })).left)).toBe(
      'const a = 1;   \n',
    )
  })

  test('a known language gets token spans, an unknown one gets plain text', () => {
    const ts = code.render(block({ code: 'const a = 1 // c' })).left
    expect(ts).toMatch(/<span class="tk-kw">const<\/span>/)
    expect(ts).toContain('tk-cm')
    const unknown = code.render(block({ language: 'nonesuch', code: 'const a = 1' })).left
    expect(unknown).not.toContain('tk-')
    expect(listingText(unknown)).toBe('const a = 1')
    expect(code.render(bare({ code: 'const a = 1' })).left).not.toContain('tk-')
  })

  test('names the listing, the Copy target and the node', () => {
    const left = code.render(block()).left
    expect(left).toContain('aria-label="Code: f"')
    expect(left).toContain('data-copy="code-sig"')
    expect(left).toContain('id="code-sig"')
    expect(left).toContain('data-node="sig"')
    expect(left).toContain('<div class="code-caption">')
    expect(code.render(bare()).left).toContain('aria-label="Code"')
  })

  test('is one section that carries the source', () => {
    const source = { uri: 'src/a.ts' }
    expect(code.render(block({ source })).sections).toEqual([
      { id: 'sig', title: 'f', html: '', source },
    ])
  })

  test('the full page renders it', () => {
    const html = renderDoc(docOf(block()))
    expect(html).toContain('class="code-block"')
    expect(html).toContain('.code-block pre.code')
  })

  test('check rejects blank code and a bad language, and accepts a clean block', () => {
    expect(code.check(block({ code: '  \n ' }), 'b')).toEqual(['b: `code` is blank'])
    expect(code.check(block({ language: 'not a language' }), 'b')).toHaveLength(1)
    expect(code.check(block({ language: 'c++' }), 'b')).toEqual([])
    expect(code.check(block(), 'b')).toEqual([])
    expect(checkBlock(block({ code: 5 as unknown as string }))).not.toEqual([])
  })

  test('the markdown export is a fenced code block with the caption below', () => {
    const md = code.markdown(block({ code: 'a ```b``` c' }))
    expect(md).toContain('````ts\na ```b``` c\n````')
    expect(md).toContain('The `f` entry point.')
    expect(renderMarkdown(docOf(block()))).toContain('```ts\nfunction f(')
  })
})

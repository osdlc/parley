/**
 * `prose.tone` and `prose.cite`, the `console` and `log` code languages, and the per-block style
 * rule: a block's own styles are on a page only when a block that needs them is on it.
 */
import { describe, expect, test } from 'vitest'

import * as code from '../src/blocks/code.ts'
import * as prose from '../src/blocks/prose.ts'
import type { CodeBlock, ProseBlock } from '../src/blocks/types.ts'
import { checkDoc, renderDoc, type ParleyDoc } from '../src/lib/compose.ts'

const p = (over: Partial<ProseBlock> = {}): ProseBlock => ({
  id: 'p',
  type: 'prose',
  text: 'Body with `code`.',
  ...over,
})
const c = (over: Partial<CodeBlock> = {}): CodeBlock => ({
  id: 'c',
  type: 'code',
  code: 'x',
  ...over,
})
const doc = (...blocks: ParleyDoc['blocks']): ParleyDoc => ({
  id: 'd',
  title: 'D',
  created: '2026-10-21',
  blocks,
})
const render = (b: ProseBlock | CodeBlock) =>
  (b.type === 'prose' ? prose.render(b) : code.render(b)).left

describe('prose tone: check', () => {
  test('every tone passes', () => {
    for (const tone of ['note', 'tip', 'warn', 'danger', 'quote'] as const)
      expect(prose.check(p({ tone }), 'at')).toEqual([])
  })
  test('an unknown tone names the allowed values', () => {
    const [e] = prose.check(p({ tone: 'loud' as never }), 'blocks[0]')
    expect(e).toContain('blocks[0]')
    expect(e).toContain('note, tip, warn, danger, quote')
  })
  test('cite goes with quote only', () => {
    expect(prose.check(p({ tone: 'quote', cite: 'Ada' }), 'at')).toEqual([])
    expect(prose.check(p({ tone: 'note', cite: 'Ada' }), 'at')[0]).toContain('quote')
    expect(prose.check(p({ cite: 'Ada' }), 'at')[0]).toContain('quote')
  })
  test('the whole document check reports it and the shape accepts the fields', () => {
    expect(checkDoc(doc(p({ tone: 'warn' })))).toEqual([])
    expect(checkDoc(doc(p({ tone: 'loud' as never })))).toHaveLength(1)
    expect(checkDoc(doc({ ...p(), tone: 3 } as never))[0]).toContain('tone')
  })
})

describe('prose tone: render', () => {
  test('no tone renders as before', () => {
    expect(render(p())).toBe(
      '<div class="prose-block" data-node="p"><p>Body with <code>code</code>.</p></div>',
    )
  })
  test.each([
    ['note', 'Note'],
    ['tip', 'Tip'],
    ['warn', 'Warning'],
    ['danger', 'Danger'],
  ] as const)('%s is a labelled note with an icon', (tone, label) => {
    const html = render(p({ tone }))
    expect(html).toContain(`callout-${tone}`)
    expect(html).toContain('role="note"')
    expect(html).toContain(`<span aria-hidden="true">`)
    expect(html).toContain(`</span> ${label}</p>`)
    expect(html).toContain('<code>code</code>')
  })
  test('a quote is a blockquote with its source after it', () => {
    const html = render(p({ tone: 'quote', cite: 'Ada, **1843**' }))
    expect(html).toContain('<blockquote class="callout-text">')
    expect(html).toContain(
      '<figcaption class="callout-cite"><p>Ada, <strong>1843</strong></p></figcaption>',
    )
    expect(render(p({ tone: 'quote' }))).not.toContain('figcaption')
  })
  test('the block is still one node', () => {
    for (const tone of ['note', 'quote'] as const) {
      expect(render(p({ tone }))).toContain('data-node="p"')
      expect(prose.render(p({ tone })).sections).toHaveLength(1)
    }
  })
  test('markup in text and cite stays inert', () => {
    const html = render(p({ tone: 'quote', text: '<script>x</script>', cite: '<img src=x>' }))
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
  })
  test('the markdown export quotes a callout and a quote', () => {
    expect(prose.markdown(p({ tone: 'warn', text: 'Careful.' }))).toBe(
      '> **Warning**\n>\n> Careful.',
    )
    expect(prose.markdown(p({ tone: 'quote', text: 'Said.', cite: 'Ada' }))).toBe(
      '> Said.\n>\n> — Ada',
    )
    expect(prose.markdown(p({ text: 'Plain.' }))).toBe('Plain.')
  })
})

describe('code console and log', () => {
  const lines = (b: CodeBlock) =>
    render(b)
      .match(/<pre[^>]*>([\s\S]*?)<\/pre>/)![1]!
      .split('\n')
  test('console marks prompt lines and error or warning output', () => {
    const out = lines(
      c({
        language: 'console',
        code: '$ make test error\nok\nwarning: slow\nerror: boom\nFailed to run',
      }),
    )
    // A prompt line is never read as output, even when the command says "error".
    expect(out[0]).toBe('<span class="lg-ps">$</span> make test error')
    expect(out[1]).toBe('ok')
    expect(out[2]).toBe('<span class="lg-warn">warning: slow</span>')
    expect(out[3]).toBe('<span class="lg-err">error: boom</span>')
    expect(out[4]).toBe('<span class="lg-err">Failed to run</span>')
  })
  test('a green run has no coloured line', () => {
    const green = [
      '$ npm test',
      'Tests: 0 failed, 12 passed',
      'All checks passed; 0 errors, 0 failures, 0 warnings',
      'no error found; error handling is on',
      'Done in 3.2s',
    ].join('\n')
    for (const language of ['console', 'log'])
      expect(render(c({ language, code: green }))).not.toMatch(/lg-(err|warn)/)
  })
  test('console takes other prompts and no prompt in a word', () => {
    const out = lines(
      c({ language: 'console', code: '% ls\n> next\nPS C:\\dev> dir\n$HOME is set\n$' }),
    )
    expect(out.slice(0, 3).every((l) => l.startsWith('<span class="lg-ps">'))).toBe(true)
    expect(out[3]).toBe('$HOME is set')
    expect(out[4]).toBe('<span class="lg-ps">$</span>')
  })
  test('log dims the time and bolds the level', () => {
    const out = lines(
      c({
        language: 'log',
        code: '2026-10-21T09:14:02Z INFO  start\n09:14:03.250 DEBUG noisy\n[2026-10-21 09:14:05] WARN slow\n2026-10-21T09:14:35Z ERROR timed out\nFailed to start\nplain line',
      }),
    )
    expect(out[0]).toBe(
      '<span class="lg-dim">2026-10-21T09:14:02Z</span> <span class="lg-lv">INFO</span>  start',
    )
    expect(out[1]).toBe(
      '<span class="lg-dim">09:14:03.250</span> <span class="lg-lv lg-dim">DEBUG</span><span class="lg-dim"> noisy</span>',
    )
    expect(out[2]).toContain(
      '<span class="lg-lv lg-warn">WARN</span><span class="lg-warn"> slow</span>',
    )
    expect(out[3]).toContain(
      '<span class="lg-lv lg-err">ERROR</span><span class="lg-err"> timed out</span>',
    )
    expect(out[4]).toBe('<span class="lg-err">Failed to start</span>')
    expect(out[5]).toBe('plain line')
  })
  test('the text is unchanged and escaped', () => {
    for (const language of ['console', 'log']) {
      const html = render(
        c({ language, code: '$ echo "<b>" & done\n2026-10-21T09:14:02Z ERROR <i>' }),
      )
      expect(html).not.toContain('<b>')
      expect(html).not.toContain('<i>')
      const text = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/)![1]!.replace(/<[^>]+>/g, '')
      expect(text).toBe(
        '$ echo &quot;&lt;b&gt;&quot; &amp; done\n2026-10-21T09:14:02Z ERROR &lt;i&gt;',
      )
    }
  })
  test('other languages are unchanged', () => {
    expect(render(c({ language: 'ts', code: 'const a = 1' }))).toContain('tk-kw')
    expect(render(c({ language: 'text', code: 'error: x' }))).toContain('>error: x</pre>')
  })
})

describe('per-block styles', () => {
  const plain = renderDoc(doc(p(), c({ language: 'ts' })))
  const styleOf = (html: string) => html.match(/<style>([\s\S]*?)<\/style>/)![1]!

  test('a page with no toned prose and no terminal code carries none of them', () => {
    expect(plain).not.toContain('.callout-note')
    expect(plain).not.toContain('.lg-err')
  })
  test('a tone adds the tone styles once, however many blocks use them', () => {
    const html = renderDoc(doc(p({ id: 'a', tone: 'note' }), p({ id: 'b', tone: 'danger' })))
    expect(html.split('.callout-note{').length - 1).toBe(1)
    expect(html).not.toContain('.lg-err')
  })
  test('plain prose, even beside a toned one, adds nothing of its own', () => {
    const html = renderDoc(doc(p({ id: 'a' }), c({ id: 'b', language: 'ts' })))
    expect(styleOf(html)).toBe(styleOf(plain))
  })
  test('console and log add the terminal styles, once', () => {
    const html = renderDoc(
      doc(c({ id: 'a', language: 'console' }), c({ id: 'b', language: 'log' })),
    )
    expect(html.split('.lg-err{').length - 1).toBe(1)
    expect(html).not.toContain('.callout-note')
  })
  test('the added styles come after the page stylesheet and use colour tokens only', () => {
    const base = styleOf(plain)
    const html = renderDoc(doc(p({ tone: 'warn' }), c({ language: 'log' })))
    const added = styleOf(html).slice(base.length)
    expect(styleOf(html).startsWith(base)).toBe(true)
    expect(added).toContain('.callout-warn')
    expect(added).toContain('.lg-err')
    expect(added).not.toMatch(/#[0-9a-f]{3,8}\b/i)
  })
  test('the page shell differs when the styles do, so an open page reloads instead of swapping', () => {
    const shell = (h: string) => h.match(/"shell":"([^"]*)"/)?.[1]
    expect(shell(renderDoc(doc(p({ tone: 'warn' }))))).not.toBe(shell(plain))
    expect(shell(plain)).toBeTruthy()
  })
})

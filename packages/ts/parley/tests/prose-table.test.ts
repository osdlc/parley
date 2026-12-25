import { describe, expect, it } from 'vitest'

import { linkTarget, prose } from '../src/lib/doc.ts'
import { prose as kitProse } from '../src/lib/prose-kit.ts'

describe('prose tables', () => {
  it('renders a header, a delimiter row and body rows', () => {
    expect(prose('| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |')).toBe(
      '<div class="tbl"><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></tbody></table></div>',
    )
  })

  it('keeps the alignment from the delimiter row', () => {
    const html = prose('| l | c | r | d |\n| :-- | :-: | --: | --- |\n| 1 | 2 | 3 | 4 |')
    expect(html).toContain('<th>l</th><th class="al-c">c</th><th class="al-r">r</th><th>d</th>')
    expect(html).toContain('<td>1</td><td class="al-c">2</td><td class="al-r">3</td><td>4</td>')
  })

  it('takes rows without outer pipes and a header-only table', () => {
    expect(prose('a | b\n-|-')).toBe(
      '<div class="tbl"><table><thead><tr><th>a</th><th>b</th></tr></thead></table></div>',
    )
  })

  it('pads short rows and drops extra cells', () => {
    const html = prose('| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |')
    expect(html).toContain('<tr><td>1</td><td></td></tr>')
    expect(html).toContain('<tr><td>1</td><td>2</td></tr>')
    expect(html).not.toContain('3')
  })

  it('uses the inline rules in cells', () => {
    const html = prose('| x |\n| --- |\n| `a<b` and **bold** |\n| [l](https://x.test) [[note]] |')
    expect(html).toContain('<code>a&lt;b</code> and <strong>bold</strong>')
    expect(html).toContain('<a href="https://x.test" target="_blank" rel="noopener">l</a>')
    expect(html).toContain('data-wikilink="note"')
  })

  it('escapes cell content', () => {
    const html = prose('| <img src=x onerror=alert(1)> |\n| --- |\n| <script>x</script> |')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('reads \\| as a literal pipe and splits on a bare one', () => {
    const html = prose('| a \\| b | c |\n| --- | --- |\n| 1 \\| 2 | 3 |')
    expect(html).toContain('<th>a | b</th><th>c</th>')
    expect(html).toContain('<td>1 | 2</td><td>3</td>')
  })

  it('keeps a labelled wikilink in one cell', () => {
    const html = prose('| a | b |\n| --- | --- |\n| [[x|y]] | [[p]] [[q|r]] |')
    expect(html).toContain('<td><a class="wikilink" data-wikilink="x"')
    expect(html).toContain('>y</a></td>')
    expect(html.match(/<td/g)).toHaveLength(2)
    expect(html).toContain('>r</a></td>')
  })

  it('leaves a paragraph that is not a table as a paragraph', () => {
    // No delimiter row.
    expect(prose('| a | b |\n| 1 | 2 |')).toBe('<p>| a | b | | 1 | 2 |</p>')
    // The delimiter has another number of cells.
    expect(prose('| a | b |\n| --- |')).not.toContain('<table')
    // A line of text above the table.
    expect(prose('Intro\n| a |\n| --- |\n| 1 |')).not.toContain('<table')
    // A line of text inside it.
    expect(prose('| a |\n| --- |\n| 1 |\nafter')).not.toContain('<table')
    // A single row.
    expect(prose('| a | b |')).toBe('<p>| a | b |</p>')
  })

  it('needs a blank line before a table and renders paragraphs around it', () => {
    expect(prose('Before\n\n| a |\n| --- |\n| 1 |\n\nAfter')).toMatch(
      /^<p>Before<\/p><div class="tbl">.*<\/div><p>After<\/p>$/,
    )
  })

  it('still renders bullet lists and paragraphs', () => {
    expect(prose('- a\n- b')).toBe('<ul><li>a</li><li>b</li></ul>')
    expect(prose('one\ntwo')).toBe('<p>one two</p>')
  })

  it('keeps a line break in a paragraph when asked', () => {
    expect(kitProse('one\ntwo', true)).toBe('<p>one\ntwo</p>')
  })

  it('does not throw on a value that is not a string', () => {
    expect(kitProse(42 as unknown as string)).toBe('<p>42</p>')
    expect(kitProse(null as unknown as string)).toBe('')
  })
})

describe('linkTarget', () => {
  it('a repo path with a lone surrogate names no file instead of throwing', () => {
    expect(linkTarget('\ud83d')).toBeUndefined()
  })
})

describe('linkTarget rebasing', () => {
  it('keeps a trailing slash and rejects a path that climbs out', () => {
    expect(linkTarget('sub/', 'docs/a.md')?.href).toBe('/f/docs/sub/')
    expect(linkTarget('../x.md', 'docs/a.md')?.href).toBe('/f/x.md')
    expect(linkTarget('../../x.md', 'docs/a.md')).toBeUndefined()
  })
})

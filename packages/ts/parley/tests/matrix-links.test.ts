/** A matrix cell can carry a link, and a question about a matrix column sits under the first row. */
import { describe, expect, test } from 'vitest'

import { compose, inspectDoc, type ParleyDoc, renderDoc } from '../src/lib/compose.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'

const matrix = (cells: unknown[], over: Record<string, unknown> = {}): ParleyDoc =>
  ({
    id: 'd',
    title: 'D',
    created: '2026-10-21',
    blocks: [
      {
        type: 'matrix',
        id: 'mx',
        rows: [
          { id: 'r-lib', title: 'lib' },
          { id: 'r-app', title: 'app' },
        ],
        columns: [
          { id: 'c-cut', title: 'Cutover' },
          { id: 'c-pub', title: 'Publish' },
        ],
        cells,
      },
    ],
    ...over,
  }) as ParleyDoc

const PR = 'https://github.com/acme/shop/pull/3287'
const linked = [{ row: 'r-lib', column: 'c-cut', state: 'warn', reason: 'dev cutover', href: PR }]

describe('matrix cell href', () => {
  test('a web href adds a link icon beside the glyph and a named link in the row details', () => {
    const html = renderDoc(matrix(linked))
    expect(html).toContain(`<td class="cell warn"`)
    expect(html).toContain(
      `!<a class="cell-link" href="${PR}" target="_blank" rel="noopener" aria-label="lib × Cutover: open link ${PR}">↗</a>`,
    )
    expect(html).toContain(
      `<a class="row-link" href="${PR}" target="_blank" rel="noopener" aria-label="Open Cutover link ${PR}">open Cutover link</a>`,
    )
  })

  test('a repo path opens in the file viewer, as in prose', () => {
    const html = renderDoc(matrix([{ ...linked[0], href: 'docs/a b.md#top' }]))
    expect(html).toContain('<a class="file-link cell-link" href="/f/docs/a%20b.md#top"')
  })

  test('a cell without href has no link', () => {
    const html = renderDoc(matrix([{ ...linked[0], href: undefined }]))
    expect(html).not.toContain('class="cell-link"')
    expect(html).not.toContain('class="row-link"')
  })

  test('check passes a good href and fails one the page cannot open, naming the field', () => {
    expect(inspectDoc(matrix(linked)).errors).toEqual([])
    for (const href of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '../x']) {
      expect(inspectDoc(matrix([{ ...linked[0], href }])).errors).toEqual([
        'blocks[0] (matrix mx).cells[0]: `href` must be an http or https link, mailto:, a #anchor or a repo path; other schemes cannot be opened',
      ])
    }
  })

  test('markup in an href stays inert', () => {
    const html = renderDoc(matrix([{ ...linked[0], href: 'https://x.test/"><script>1</script>' }]))
    expect(html).not.toContain('<script>1</script>')
  })

  test('the markdown export links the cell name for every kind, encoding what would break it', () => {
    expect(renderMarkdown(matrix(linked))).toContain(`[lib × Cutover](${PR})`)
    const md = (href: string) => renderMarkdown(matrix([{ ...linked[0], href }]))
    expect(md('docs/notes.md')).toContain('[lib × Cutover](docs/notes.md)')
    expect(md('docs/a b>c.md')).toContain('[lib × Cutover](docs/a%20b%3Ec.md)')
    expect(md('mailto:a@b.test')).toContain('[lib × Cutover](mailto:a@b.test)')
    expect(md('#r-lib')).toContain('[lib × Cutover](#r-lib)')
  })
})

describe('question about a matrix column', () => {
  const asked = (about: string) =>
    matrix([], {
      questions: [{ id: 'q', kind: 'text', prompt: 'Why?', about }],
    })

  test('sits under the first row, with no warning', () => {
    const d = asked('c-pub')
    expect(inspectDoc(d)).toEqual({ errors: [], warnings: [] })
    const q = compose(d).questions.find((p) => p.q.id === 'q')
    expect(q).toMatchObject({ place: 'section', section: 'r-lib' })
  })

  test('a row still gets its own section', () => {
    const q = compose(asked('r-app')).questions.find((p) => p.q.id === 'q')
    expect(q).toMatchObject({ place: 'section', section: 'r-app' })
  })

  test('the column header carries a badge for each question about it, linking to the question', () => {
    const d = matrix([], {
      questions: [
        { id: 'q1', kind: 'text', prompt: 'Why late?', about: 'c-cut' },
        { id: 'q2', kind: 'text', prompt: 'Who owns it?', about: 'c-cut' },
        { id: 'q3', kind: 'text', prompt: 'Any rush?', about: 'c-pub' },
      ],
    })
    expect(inspectDoc(d)).toEqual({ errors: [], warnings: [] })
    const html = renderDoc(d)
    const th = (id: string) =>
      html.match(new RegExp(`<th class="ch" data-node="${id}"[^]*?</th>`))![0]
    expect(th('c-cut').match(/class="col-q"/g)).toHaveLength(2)
    expect(th('c-cut')).toContain('href="#q-q1" data-nav-question="q1"')
    expect(th('c-cut')).toContain('aria-label="Question about Cutover: Who owns it?"')
    expect(th('c-pub').match(/class="col-q"/g)).toHaveLength(1)
    const placed = compose(d).questions.map((p) => [p.q.id, p.place, p.section])
    expect(placed).toEqual([
      ['q1', 'section', 'r-lib'],
      ['q2', 'section', 'r-lib'],
      ['q3', 'section', 'r-lib'],
    ])
  })
})

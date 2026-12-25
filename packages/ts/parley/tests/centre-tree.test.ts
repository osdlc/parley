/**
 * Detail in the reading and the nested contents: where `withDetail` folds each item's detail, how
 * `renderNav` nests sections, blocks and groups, the heading block's checks and markdown, and that
 * a narrative-only document has no folds.
 */
import { describe, expect, test } from 'vitest'

import type { Block } from '../src/blocks/types.ts'
import { checkDoc, compose, type ParleyDoc, renderDoc } from '../src/lib/compose.ts'
import { moreSlot, type Section } from '../src/lib/doc.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { withDetail } from '../src/lib/page/detail.ts'
import { renderNav } from '../src/lib/page/navigation.ts'

const doc = (blocks: Block[], extra: Partial<ParleyDoc> = {}): ParleyDoc => ({
  id: 'd',
  title: 'D',
  created: '2026-10-21',
  blocks,
  ...extra,
})
const prose = (id: string, title?: string): Block => ({
  id,
  type: 'prose',
  text: 'Words.',
  ...(title ? { title } : {}),
})
const heading = (id: string, title: string, level?: 1 | 2 | 3): Block => ({
  id,
  type: 'heading',
  title,
  ...(level ? { level } : {}),
})
const sec = (id: string, extra: Partial<Section> = {}): Section => ({
  id,
  title: id.toUpperCase(),
  html: `<p>${id} detail</p>`,
  ...extra,
})

describe('withDetail', () => {
  test('a slot takes its item; the rest follow the block, titled, in order', () => {
    const html = withDetail(
      `<li data-node="a">A${moreSlot('a')}</li><li data-node="b">B</li>`,
      [sec('a'), sec('b', { n: 2, summary: 'One line\nand more' }), sec('c', { html: ' ' })],
      () => '',
    )
    expect(html).toMatch(/^<li data-node="a">A<details class="more" id="more-a" data-more="a">/)
    expect(html).toContain('<span class="more-l">More</span><span class="sr-only"> on A</span>')
    expect(html).toContain(
      '<div class="mores"><details class="more titled" id="more-b" data-more="b"><summary><span class="more-n">2</span><span class="more-t">B</span><span class="more-s">One line</span></summary>',
    )
    // An item with no detail gets no fold.
    expect(html).not.toContain('more-c')
  })

  test('a titled slot names the item; a slot with no detail or seen twice leaves nothing', () => {
    const html = withDetail(
      `<table>${moreSlot('a', true)}${moreSlot('a')}${moreSlot('z')}</table>`,
      [sec('a')],
      (s) => `<i>${s.id} source</i>`,
    )
    expect(html).toBe(
      '<table><details class="more titled" id="more-a" data-more="a"><summary><span class="more-t">A</span></summary><div class="more-body"><p>a detail</p><i>a source</i></div></details></table>',
    )
  })

  test('an id with markup is escaped in the slot and the fold', () => {
    const html = withDetail(moreSlot('a"<b>'), [sec('a"<b>', { html: '<p>x</p>' })], () => '')
    expect(html).toContain('id="more-a&quot;&lt;b&gt;"')
    expect(html).not.toContain('<b>')
  })
})

describe('renderNav', () => {
  const nav = (blocks: Block[]) => renderNav(compose(doc(blocks)).nav)
  /** The tree as `depth:title` rows, from the markup. */
  const rows = (html: string) => {
    const out: string[] = []
    let depth = 0
    for (const m of html.matchAll(
      /<div class="nav-kids">|<\/div><\/div>|<span class="nav-title">([^<]*)<\/span>/g,
    )) {
      if (m[0] === '<div class="nav-kids">') depth++
      else if (m[0] === '</div></div>') depth--
      else out.push(`${depth}:${m[1]}`)
    }
    return out
  }

  test('headings nest by level, and a heading closes those at its level and below', () => {
    const html = nav([
      prose('p0', 'Intro'),
      heading('h1', 'One'),
      prose('p1', 'In one'),
      heading('h2', 'Two', 2),
      prose('p2', 'In two'),
      heading('h3', 'Three', 3),
      prose('p3', 'In three'),
      heading('h4', 'Four', 2),
      prose('p4', 'In four'),
      heading('h5', 'Five'),
      prose('p5', 'In five'),
    ])
    expect(rows(html)).toEqual([
      '0:Intro',
      '0:One',
      '1:In one',
      '1:Two',
      '2:In two',
      '2:Three',
      '3:In three',
      '1:Four',
      '2:In four',
      '0:Five',
      '1:In five',
    ])
  })

  test('a heading with nothing under it is one row with no fold', () => {
    const html = nav([heading('h1', 'Alone'), heading('h2', 'Next'), prose('p', 'Body')])
    expect(html.match(/nav-fold/g)).toHaveLength(1)
    expect(html).toContain('class="nav-item nav-head lvl-1" href="#h1"')
  })

  test("a block's items nest under their groups", () => {
    const ops: Block = {
      id: 'ops',
      type: 'operations',
      title: 'Ops',
      phases: [
        { id: 'p1', title: 'First', ops: ['a'] },
        { id: 'p2', title: 'Then', ops: ['b', 'c'] },
      ],
      operations: ['a', 'b', 'c'].map((id) => ({
        id,
        kind: 'raw',
        detail: 'Why.',
        title: id.toUpperCase(),
        risk: 'low' as const,
        reversible: true,
      })),
    }
    expect(rows(nav([ops]))).toEqual(['0:Ops', '1:First', '2:A', '1:Then', '2:B', '2:C'])
  })

  test('every row has room for its question and thread counts', () => {
    const html = nav([heading('h', 'H'), prose('p', 'P')])
    expect(
      html.match(/<span class="nav-q" hidden><\/span><span class="nav-c" hidden><\/span>/g),
    ).toHaveLength(2)
  })
})

describe('heading block', () => {
  test('check wants a title and a level of 1 to 3', () => {
    expect(checkDoc(doc([{ id: 'h', type: 'heading' } as Block]))).toEqual([
      'blocks[0] (heading h): a heading needs a `title`',
    ])
    expect(checkDoc(doc([{ id: 'h', type: 'heading', title: 'H', level: 4 } as never]))).toEqual([
      'blocks[0] (heading h): `level` must be 1, 2 or 3',
    ])
    expect(checkDoc(doc([heading('h', 'H', 3)]))).toEqual([])
  })

  test('the page shows it as its own title, at its level', () => {
    const html = renderDoc(doc([heading('h', 'The plan', 2), prose('p')]))
    expect(html).toContain('<h3 class="sec-head lvl-2" data-node="h">The plan</h3>')
    expect(html).not.toContain('<div class="block-title">The plan</div>')
  })

  test('markdown nests the blocks under each heading', () => {
    const md = renderMarkdown(
      doc([
        prose('a', 'A'),
        heading('h1', 'One'),
        prose('b', 'B'),
        heading('h2', 'Two', 2),
        prose('c', 'C'),
      ]),
    )
    const heads = md.split('\n').filter((l) => l.startsWith('#'))
    expect(heads).toEqual(['# D', '## A', '## One', '### B', '### Two', '#### C'])
  })
})

describe('the page', () => {
  test("a checklist item's detail folds inside its row", () => {
    const html = renderDoc(
      doc([
        {
          id: 'ck',
          type: 'checklist',
          items: [{ id: 'i1', title: 'Write it', state: 'done', detail: 'Merged.' }],
        } as Block,
      ]),
    )
    expect(html).toMatch(
      /<li class="row ck-item" data-node="i1">.*?<details class="more" id="more-i1" data-more="i1">.*?Merged\..*?<\/details><\/div><\/li>/s,
    )
  })

  test('a narrative-only document has no folds', () => {
    const html = renderDoc(doc([prose('a', 'A'), prose('b')]))
    expect(html).not.toMatch(/<details class="more|class="mores"/)
  })

  test('each question is counted under its item: a question block, or the item it is about', () => {
    const page = compose(
      doc(
        [
          prose('a', 'A'),
          { id: 'qs', type: 'question', questions: [{ id: 'q1', prompt: 'P?', kind: 'text' }] },
        ],
        {
          questions: [
            { id: 'q2', prompt: 'Q?', kind: 'text', about: 'a' },
            { id: 'q3', prompt: 'R?', kind: 'text' },
          ],
        },
      ),
    )
    expect(page.questions.map((p) => [p.q.id, p.section])).toEqual([
      ['q1', 'qs'],
      ['q2', 'a'],
      ['q3', undefined],
    ])
  })
})

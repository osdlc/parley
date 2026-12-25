/** The `tree` block: check rules, nesting and folding, items and markdown. */
import { describe, expect, test } from 'vitest'

import type { TreeBlock, TreeNode } from '../src/blocks/types.ts'
import * as tree from '../src/blocks/tree.ts'
import { checkDoc, renderDoc, type ParleyDoc } from '../src/lib/compose.ts'
import { applyOps } from '../src/lib/edit.ts'
import { indexItems } from '../src/lib/items.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { noIds } from './md-ids.ts'

const nodes: TreeNode[] = [
  { id: 'src', title: 'src' },
  { id: 'a', parent: 'src', title: 'a.ts', state: 'added', cells: { size: 3000 } },
  { id: 'b', parent: 'src', title: 'b.ts', cells: { size: 1000 }, detail: 'Notes.\n\nMore.' },
  { id: 'doc', title: 'README.md', cells: { size: 500 } },
]
const block = (over: Partial<TreeBlock> = {}): TreeBlock => ({
  id: 't',
  type: 'tree',
  title: 'Files',
  columns: [{ id: 'size', title: 'Size', kind: 'bytes' }],
  states: { added: 'ok' },
  nodes,
  ...over,
})
const doc = (b: TreeBlock): ParleyDoc => ({
  id: 'd',
  title: 'D',
  created: '2026-10-21',
  blocks: [b],
})
const errors = (b: TreeBlock) => checkDoc(doc(b))
const html = (b: TreeBlock) => renderDoc(doc(b)).replace(/<(style|script)[\s\S]*?<\/\1>/g, '')
const rowIds = (h: string) =>
  [...h.matchAll(/<div class="tr-row" data-node="([^"]+)"/g)].map((m) => m[1])

describe('check', () => {
  test('a good block passes, with or without columns', () => {
    expect(errors(block())).toEqual([])
    expect(errors(block({ columns: [] as never, nodes: [{ id: 'x', title: 'x' }] }))).toEqual([])
  })
  test('needs a node', () => {
    expect(errors(block({ nodes: [] })).join()).toContain('needs at least one node')
  })
  test('names a parent that is no node, the node itself and a loop', () => {
    const e = errors(
      block({
        nodes: [
          { id: 'a', parent: 'zzz', title: 'A' },
          { id: 'b', parent: 'b', title: 'B' },
          { id: 'c', parent: 'd', title: 'C' },
          { id: 'd', parent: 'c', title: 'D' },
        ],
      }),
    )
    expect(e).toHaveLength(4)
    expect(e[0]).toContain('nodes[0] (id a): `parent` "zzz" is not a node id')
    expect(e[1]).toContain('`parent` is the node itself')
    expect(e[2]).toContain('`parent` leads into a loop')
    expect(e[3]).toContain('`parent` leads into a loop')
  })
  test('a state needs a tone; cells are checked as in a table', () => {
    const e = errors(
      block({
        nodes: [{ id: 'a', title: 'A', state: 'moved', cells: { size: 'big', nope: 1 } }],
      }),
    ).join('\n')
    expect(e).toContain('nodes[0] (id a): `state` "moved" has no tone')
    expect(e).toContain('`cells.size` must be a number (bytes column)')
    expect(e).toContain('`cells.nope` names no column; use one of: size')
  })
  test('a link with a lone surrogate is refused, not thrown on', () => {
    const e = errors(block({ nodes: [{ id: 'a', title: 'A', href: '\ud83d' }] })).join()
    expect(e).toContain('`href` must be an http or https link')
  })
  test('bar names a number column; open is a whole number', () => {
    const e = errors(block({ bar: 'name', open: -1 })).join('\n')
    expect(e).toContain('`bar` must name a number column; number columns: size')
    expect(e).toContain('`open` must be a whole number, 0 or more')
    expect(errors(block({ bar: 'size', open: 0 }))).toEqual([])
  })
})

describe('render', () => {
  test('nests children under their parent, parents first, in the order written', () => {
    const h = html(block())
    expect(rowIds(h)).toEqual(['src', 'a', 'b', 'doc'])
    expect(h).toContain('<li style="--d:1"><div class="tr-row" data-node="a">')
    // A node with children is a native details; a leaf is not.
    expect(h.match(/<details[^>]*><summary class="tr-fold"/g)).toHaveLength(1)
    expect(h).toContain('<details open><summary class="tr-fold"><span class="sr-only">Fold src')
    // The row and its detail slot come before the folder, so they show when it is folded.
    expect(h).toContain('data-node="src">')
  })
  test('a child may be written before its parent', () => {
    const h = html(
      block({
        nodes: [
          { id: 'k', parent: 'p', title: 'K' },
          { id: 'p', title: 'P' },
        ],
      }),
    )
    expect(rowIds(h)).toEqual(['p', 'k'])
  })
  test('open sets how many levels start open', () => {
    const deep: TreeNode[] = [
      { id: 'r', title: 'R' },
      { id: 'm', parent: 'r', title: 'M' },
      { id: 'l', parent: 'm', title: 'L' },
    ]
    expect(html(block({ nodes: deep, open: 0 }))).not.toContain('<details open')
    const one = html(block({ nodes: deep, open: 1 }))
    expect(one.match(/<details open/g)).toHaveLength(1)
    expect(one.match(/<details>/g)).toHaveLength(1)
    expect(html(block({ nodes: deep })).match(/<details open/g)).toHaveLength(2)
  })
  test('a node in a parent loop still draws once', () => {
    const h = html(
      block({
        nodes: [
          { id: 'c', parent: 'd', title: 'C' },
          { id: 'd', parent: 'c', title: 'D' },
        ],
      }),
    )
    expect(rowIds(h).sort()).toEqual(['c', 'd'])
  })
  test('columns, a state chip with glyph and word, and a bar', () => {
    const h = html(block({ bar: 'size' }))
    expect(h).toContain(
      '<span class="sr-only">Size: </span>3 kB<span class="dt-bar" aria-hidden="true"><i style="width:100%"></i>',
    )
    expect(h).toContain('<span class="chip tone-ok"><span aria-hidden="true">✓</span> added</span>')
    expect(h).toContain('<span class="tr-c al-r">Size</span>')
  })
  test('hostile text is escaped', () => {
    const h = html(
      block({
        states: { '<b>': 'warn' },
        nodes: [
          { id: 'a', title: '<img src=x onerror=1>', state: '<b>', href: 'javascript:alert(1)' },
        ],
      }),
    )
    expect(h).not.toContain('<img src=x')
    expect(h).toContain('&lt;img src=x onerror=1&gt;')
    expect(h).toContain('&lt;b&gt;')
    expect(h).not.toContain('javascript:')
  })
  test('a link title opens the target', () => {
    const h = html(block({ nodes: [{ id: 'a', title: 'A', href: 'https://example.com/x' }] }))
    expect(h).toContain('<a href="https://example.com/x" target="_blank" rel="noopener">A</a>')
  })
})

describe('big and odd trees', () => {
  const chain = (n: number): TreeNode[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `n${i}`,
      title: `N${i}`,
      ...(i ? { parent: `n${i - 1}` } : {}),
    }))
  test('a deep chain checks and draws, in order, without overflowing the stack', () => {
    const b = block({ nodes: chain(20000) })
    const start = Date.now()
    expect(tree.check(b, 'blocks[0]')).toEqual([])
    const h = tree.render(b).left
    expect(rowIds(h)).toHaveLength(20000)
    expect(rowIds(h)[19999]).toBe('n19999')
    expect(Date.now() - start).toBeLessThan(5_000)
    // Through the whole document too, at a size the document checker handles quickly.
    expect(errors(block({ nodes: chain(300) }))).toEqual([])
  })
  test('a wide folder keeps the order written', () => {
    const kids = Array.from({ length: 20000 }, (_, i) => ({
      id: `k${i}`,
      parent: 'r',
      title: `K${i}`,
    }))
    const b = block({ nodes: [{ id: 'r', title: 'R' }, ...kids] })
    const start = Date.now()
    expect(tree.check(b, 'blocks[0]')).toEqual([])
    expect(rowIds(tree.render(b).left).slice(0, 3)).toEqual(['r', 'k0', 'k1'])
    expect(Date.now() - start).toBeLessThan(5_000)
  })
  test('a second node with the same id is reported and still drawn; children go to the first', () => {
    const b = block({
      nodes: [
        { id: 'a', title: 'A1' },
        { id: 'a', title: 'A2' },
        { id: 'c', parent: 'a', title: 'C' },
      ],
    })
    expect(errors(b).join()).toContain('"a"')
    expect(rowIds(html(b))).toEqual(['a', 'c', 'a'])
  })
  test('a loop with a node under it reports every node it holds', () => {
    const b = block({
      nodes: [
        { id: 'a', parent: 'b', title: 'A' },
        { id: 'b', parent: 'a', title: 'B' },
        { id: 'c', parent: 'b', title: 'C' },
      ],
    })
    expect(errors(b).filter((e) => e.includes('into a loop'))).toHaveLength(3)
  })
})

describe('reading and selecting', () => {
  test('a cell carries its column name for a screen reader; an empty cell has none', () => {
    const h = html(block())
    expect(h).toContain('<span class="sr-only">Size: </span>')
    expect(h).toContain('<span class="tr-c"></span>')
  })
  test('a folder has a row, then its detail slot, then its own fold control', () => {
    const h = html(
      block({
        nodes: [
          { id: 'f', title: 'F', detail: 'About F.' },
          { id: 'g', parent: 'f', title: 'G' },
        ],
      }),
    )
    const at = (s: string) => h.indexOf(s, h.indexOf('class="tr"'))
    expect(at('class="tr-row" data-node="f"')).toBeLessThan(at('class="more'))
    expect(at('class="more')).toBeLessThan(at('<details open'))
    expect(at('<details open')).toBeLessThan(at('data-node="g"'))
    expect(at('<summary class="tr-fold"')).toBeGreaterThan(at('<details open'))
  })
})

describe('items and edits', () => {
  test('each node is an item', () => {
    const idx = indexItems(doc(block()))
    for (const id of ['src', 'a', 'b', 'doc'])
      expect(idx.byId.get(id), id).toMatchObject({ kind: 'node', block: 't' })
  })
  test('set and add work on nodes', () => {
    const d = doc(block())
    const set = applyOps(d, [{ kind: 'doc.set', item: 'a', path: 'title', value: 'z.ts' }])
    expect(set, JSON.stringify(set)).toMatchObject({ ok: true })
    const add = applyOps(d, [
      {
        kind: 'doc.add',
        item: 'c',
        parent: 't',
        list: 'nodes',
        value: { id: 'c', parent: 'src', title: 'c.ts' },
      },
    ])
    expect(add, JSON.stringify(add)).toMatchObject({ ok: true })
  })
})

describe('markdown', () => {
  test('hostile text is escaped as markdown', () => {
    const md = renderMarkdown({
      ...doc(
        block({
          nodes: [
            {
              id: 'a',
              title: '<img src=x onerror=1> [x](y) *b*',
              href: 'https://e.com/x',
              detail: '```\ncode',
              cells: { size: 1 },
            },
          ],
        }),
      ),
      questions: [],
    })
    expect(md).toContain('- [\\<img src=x onerror=1\\> \\[x\\](y) \\*b\\*](https://e.com/x)')
    expect(md).toContain('— \\`\\`\\`')
  })
  test('an indented list with state, values and detail', () => {
    const md = noIds(renderMarkdown({ ...doc(block()), questions: [] }))
    expect(md).toContain(
      '- src\n  - a.ts `added` (Size: 3 kB)\n  - b.ts (Size: 1 kB) — Notes.\n- README.md (Size: 500 B)',
    )
  })
})

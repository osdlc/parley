/**
 * Every item a reader can point at has a place in the Threads tab: its own section, or the section
 * its block lists it under. An item with no place shows neither its name nor the comments on it.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { compose, type ParleyDoc } from '../src/lib/compose.ts'
import { sectionOf } from '../src/lib/shell.ts'

const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const docs = readdirSync(EXAMPLES, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.json') && !f.endsWith('.answers.json'))
  .map((f) => ({ f, doc: JSON.parse(readFileSync(join(EXAMPLES, f), 'utf8')) as ParleyDoc }))
  .filter(({ doc }) => Array.isArray(doc.blocks))
const itemsIn = (html: string) => [...html.matchAll(/data-node="([^"]+)"/g)].map((m) => m[1]!)

describe('every item has a place', () => {
  test.each(docs)('$f', ({ doc }) => {
    const page = compose(doc)
    const places = sectionOf(page)
    expect(itemsIn(page.left).filter((id) => !places[id])).toEqual([])
  })

  test('a cell is with its row, a mark, a line and a band with their chart, a column with the first row', () => {
    const columns = [
      { id: 'a', title: 'A' },
      { id: 'n', title: 'N', kind: 'number' },
    ]
    const rows = (id: string) => [{ id, cells: { a: 'One', n: 1 } }]
    const doc = {
      id: 'x',
      title: 'X',
      created: '2026-10-21',
      blocks: [
        { id: 't', type: 'table', columns, rows: rows('r') },
        {
          id: 'c',
          type: 'chart',
          mark: 'bar',
          x: 'a',
          y: ['n'],
          columns,
          rows: rows('q'),
          lines: [{ id: 'goal', title: 'Goal', at: 2 }],
          bands: [{ id: 'fine', title: 'Fine', from: 0, to: 1 }],
        },
        {
          id: 'm',
          type: 'matrix',
          columns: [{ id: 'col', title: 'Col' }],
          rows: [
            { id: 'm1', title: 'M1' },
            { id: 'm2', title: 'M2' },
          ],
          cells: [
            { row: 'm1', column: 'col', state: 'valid' },
            { row: 'm2', column: 'col', state: 'valid' },
          ],
        },
      ],
    } as unknown as ParleyDoc
    const page = compose(doc)
    const places = sectionOf(page)
    expect([places['r.n'], places['c.q.n'], places['goal'], places['fine'], places['col']]).toEqual(
      ['r', 'c', 'c', 'c', 'm1'],
    )
    expect(page.titles?.['goal']).toBe('Goal')
  })
})

/**
 * The edit ops: each op and each refusal, atomic batches, and properties over the examples (an edit
 * leaves other items as they were, add then remove restores the document, and any batch on a
 * document that passes check either fails with the input untouched or yields one that passes).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import fc from 'fast-check'
import { describe, expect, test } from 'vitest'

import { inspectDoc, type ParleyDoc } from '../src/lib/compose.ts'
import { applyOps, newId, opProblem } from '../src/lib/edit.ts'
import { type DocOp, indexItems, valueAt } from '../src/lib/items.ts'

const EXAMPLES = join(import.meta.dirname, '../examples')
const examples: ParleyDoc[] = readdirSync(EXAMPLES, { recursive: true })
  .map(String)
  .filter((f) => f.endsWith('.json') && !f.endsWith('.answers.json'))
  .map((f) => JSON.parse(readFileSync(join(EXAMPLES, f), 'utf8')) as ParleyDoc)

const seed = Number(process.env['PARLEY_FUZZ_SEED'] ?? 20261021)

const step = (id: string, exact: string) => ({
  id,
  title: id,
  summary: `The ${id} step.`,
  detail: 'More.',
  anchor: { type: 'TextQuoteSelector', exact },
})

const DOC = {
  id: 'review',
  title: 'Orders change',
  created: '2026-10-21',
  blocks: [
    { id: 'problem', type: 'prose', title: 'Why', text: 'Reads are slow.' },
    {
      id: 'query',
      type: 'annotated-text',
      title: 'The query',
      text: 'SELECT * FROM orders WHERE status = $1 ORDER BY id',
      steps: [
        step('scan', 'FROM orders'),
        step('filter', 'WHERE status = $1'),
        step('sort', 'ORDER BY id'),
      ],
    },
    {
      id: 'other',
      type: 'annotated-text',
      title: 'Another',
      text: 'ORDER BY id',
      steps: [step('order', 'ORDER BY id')],
    },
  ],
  questions: [
    {
      id: 'q-store',
      prompt: 'Where?',
      kind: 'single',
      options: [
        { id: 'db', title: 'Database' },
        { id: 'mem', title: 'Memory' },
      ],
    },
  ],
} as unknown as ParleyDoc

const ok = (ops: DocOp[], doc: unknown = DOC) => {
  const r = applyOps(doc, ops, 'review')
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`)
  return r
}
const refused = (ops: DocOp[], doc: unknown = DOC) => {
  const before = JSON.stringify(doc)
  const r = applyOps(doc, ops, 'review')
  expect(JSON.stringify(doc)).toBe(before)
  if (r.ok) throw new Error('expected a refusal')
  return r
}
const ids = (doc: ParleyDoc, list: unknown[]) => list.map((x) => (x as { id: string }).id)

test('the fixture passes check', () => {
  expect(inspectDoc(DOC, 'review').errors).toEqual([])
})

describe('doc.set', () => {
  test('sets a field, a nested field, a new field and an entry picked by id', () => {
    const r = ok([
      { kind: 'doc.set', item: 'problem', path: 'text', value: 'Reads take 900 ms.' },
      { kind: 'doc.set', item: 'scan', path: 'anchor.exact', value: 'FROM orders' },
      { kind: 'doc.set', item: 'filter', path: 'detail', value: 'Pending only.' },
      { kind: 'doc.set', item: 'q-store', path: 'options[db].title', value: 'Postgres' },
      { kind: 'doc.set', item: 'review', path: 'title', value: 'New title' },
    ])
    const d = r.doc as unknown as Record<string, any>
    expect(d.blocks[0].text).toBe('Reads take 900 ms.')
    expect(d.blocks[1].steps[1].detail).toBe('Pending only.')
    expect(d.questions[0].options[0].title).toBe('Postgres')
    expect(d.title).toBe('New title')
    expect(r.results.map((x) => x.at)).toEqual([
      'blocks[0].text',
      'blocks[1].steps[0].anchor.exact',
      'blocks[1].steps[1].detail',
      'questions[0].options[0].title',
      'title',
    ])
  })

  test('a JSON value is copied, not shared', () => {
    const value = ['a', 'b']
    const r = ok([{ kind: 'doc.set', item: 'filter', path: 'warnings', value }])
    value.push('c')
    expect(
      (r.doc.blocks[1] as unknown as { steps: { warnings: string[] }[] }).steps[1]!.warnings,
    ).toEqual(['a', 'b'])
  })

  test('refuses to change an id, directly or by replacing a list', () => {
    expect(refused([{ kind: 'doc.set', item: 'scan', path: 'id', value: 'x' }]).code).toBe(
      'id-permanent',
    )
    const r = refused([{ kind: 'doc.set', item: 'query', path: 'steps', value: [step('x', 'id')] }])
    expect(r.code).toBe('id-permanent')
    expect(r.message).toContain('drop scan, filter, sort')
  })

  test('a field check does not know is refused unless unknownFields; __proto__ is never a field', () => {
    const op: DocOp = { kind: 'doc.set', item: 'problem', path: 'summary', value: 'x' }
    const r = refused([op])
    expect(r.code).toBe('unknown-field')
    expect(r.errors![0]).toContain('unknown field `summary`')
    expect(applyOps(DOC, [op], 'review', { unknownFields: true }).ok).toBe(true)
    for (const path of ['__proto__.x', 'constructor', 'anchor.prototype'])
      expect(refused([{ kind: 'doc.set', item: 'scan', path, value: 1 }]).code).toBe('bad-path')
  })

  test('names an unknown item with candidates, an unknown field, and a bad path', () => {
    const r = refused([{ kind: 'doc.set', item: 'filtr', path: 'text', value: 'x' }])
    expect(r).toMatchObject({ op: 0, code: 'unknown-item', candidates: ['filter'] })
    expect(refused([{ kind: 'doc.set', item: 'scan', path: 'anchor.nope.x', value: 1 }]).code).toBe(
      'unknown-field',
    )
    expect(
      refused([{ kind: 'doc.set', item: 'q-store', path: 'options[zz].title', value: 1 }]).code,
    ).toBe('unknown-field')
    expect(refused([{ kind: 'doc.set', item: 'scan', path: 'title.', value: 1 }]).code).toBe(
      'bad-path',
    )
    expect(refused([{ kind: 'doc.set', item: 'scan', path: 'title.x', value: 1 }]).code).toBe(
      'unknown-field',
    )
  })

  test('an anchor that no longer matches fails check; text and anchor together pass', () => {
    const r = refused([{ kind: 'doc.set', item: 'sort', path: 'anchor.exact', value: 'GROUP BY' }])
    expect(r.code).toBe('check-failed')
    expect(r.op).toBeUndefined()
    expect(r.errors!.length).toBeGreaterThan(0)
    ok([
      {
        kind: 'doc.set',
        item: 'query',
        path: 'text',
        value: 'SELECT * FROM orders WHERE status = $1 GROUP BY id',
      },
      { kind: 'doc.set', item: 'sort', path: 'anchor.exact', value: 'GROUP BY id' },
    ])
  })
})

describe('doc.add', () => {
  test('a block at the end, before or after another; a question goes in questions', () => {
    const block = (id: string) => ({ id, type: 'prose', text: id })
    let r = ok([{ kind: 'doc.add', item: 'end', parent: 'review', value: block('end') }])
    expect(ids(r.doc, r.doc.blocks)).toEqual(['problem', 'query', 'other', 'end'])
    r = ok([
      { kind: 'doc.add', item: 'a', parent: 'review', before: 'problem', value: block('a') },
      { kind: 'doc.add', item: 'b', parent: 'review', after: 'problem', value: block('b') },
    ])
    expect(ids(r.doc, r.doc.blocks)).toEqual(['a', 'problem', 'b', 'query', 'other'])
    expect(r.results.map((x) => x.at)).toEqual(['blocks[0]', 'blocks[2]'])
    r = ok([
      {
        kind: 'doc.add',
        item: 'q-two',
        parent: 'review',
        value: { prompt: 'Why?', kind: 'text' },
      },
    ])
    expect(ids(r.doc, r.doc.questions!)).toEqual(['q-store', 'q-two'])
  })

  test('an item goes in the one list that holds its siblings', () => {
    const r = ok([
      { kind: 'doc.add', item: 'star', parent: 'query', after: 'scan', value: step('star', '*') },
      { kind: 'doc.add', item: 'last', parent: 'query', value: step('last', 'SELECT') },
    ])
    expect(ids(r.doc, valueAt(r.doc, ['blocks', 1, 'steps']) as unknown[])).toEqual([
      'scan',
      'star',
      'filter',
      'sort',
      'last',
    ])
  })

  test('refuses a taken id, a mismatched value id, a sibling elsewhere, and a list that holds no items', () => {
    expect(refused([{ kind: 'doc.add', item: 'scan', parent: 'query', value: {} }]).code).toBe(
      'id-taken',
    )
    expect(
      refused([{ kind: 'doc.add', item: 'x', parent: 'query', value: { id: 'y' } }]).code,
    ).toBe('bad-op')
    expect(
      refused([
        { kind: 'doc.add', item: 'x', parent: 'other', after: 'scan', value: step('x', 'id') },
      ]).code,
    ).toBe('not-beside')
    expect(refused([{ kind: 'doc.add', item: 'x', parent: 'problem', value: {} }]).code).toBe(
      'which-list',
    )
    expect(
      refused([
        { kind: 'doc.add', item: 'x', parent: 'q-store', list: 'options', value: { title: 'X' } },
      ]).code,
    ).toBe('not-an-item')
    expect(refused([{ kind: 'doc.add', item: 'x', parent: 'nope', value: {} }]).code).toBe(
      'unknown-item',
    )
  })

  test('a new entry that does not pass check fails the batch', () => {
    const r = refused([{ kind: 'doc.add', item: 'x', parent: 'review', value: { type: 'prose' } }])
    expect(r.code).toBe('check-failed')
  })

  test('newId makes an id from a title, with -2 on a clash', () => {
    const index = indexItems(DOC)
    expect(newId(index, 'Sort the rows!')).toBe('sort-the-rows')
    expect(newId(index, 'Sort')).toBe('sort-2')
    expect(newId(index, '!!!')).toBeUndefined()
    expect(newId(index, 'Gone', new Set(['gone']))).toBe('gone-2')
  })
})

describe('doc.move', () => {
  test('after, before, and last in another item', () => {
    let r = ok([{ kind: 'doc.move', item: 'scan', after: 'sort' }])
    expect(ids(r.doc, valueAt(r.doc, ['blocks', 1, 'steps']) as unknown[])).toEqual([
      'filter',
      'sort',
      'scan',
    ])
    expect(r.results[0]!.at).toBe('blocks[1].steps[2]')
    r = ok([{ kind: 'doc.move', item: 'other', before: 'problem' }])
    expect(ids(r.doc, r.doc.blocks)).toEqual(['other', 'problem', 'query'])
    r = ok([{ kind: 'doc.move', item: 'sort', parent: 'other' }])
    expect(ids(r.doc, valueAt(r.doc, ['blocks', 2, 'steps']) as unknown[])).toEqual([
      'order',
      'sort',
    ])
  })

  test('refuses moving into itself, the document, and a move that fails check', () => {
    expect(refused([{ kind: 'doc.move', item: 'query', parent: 'scan' }]).code).toBe(
      'inside-itself',
    )
    expect(refused([{ kind: 'doc.move', item: 'scan', after: 'scan' }]).code).toBe('inside-itself')
    expect(refused([{ kind: 'doc.move', item: 'review', after: 'scan' }]).code).toBe(
      'not-in-a-list',
    )
    // `filter` anchors on text the other block does not hold.
    expect(refused([{ kind: 'doc.move', item: 'filter', parent: 'other' }]).code).toBe(
      'check-failed',
    )
  })
})

describe('doc.del', () => {
  test('removes an item and lists every id that went with it', () => {
    const r = ok([{ kind: 'doc.del', item: 'query' }])
    expect(ids(r.doc, r.doc.blocks)).toEqual(['problem', 'other'])
    expect(r.results[0]!.removed).toEqual(['query', 'scan', 'filter', 'sort'])
    expect(refused([{ kind: 'doc.del', item: 'review' }]).code).toBe('not-in-a-list')
  })

  test('removing every block fails check', () => {
    expect(
      refused(['problem', 'query', 'other'].map((item) => ({ kind: 'doc.del', item }) as DocOp))
        .code,
    ).toBe('check-failed')
  })
})

describe('batches and derived items', () => {
  test('a later op that fails rejects the batch and names its index', () => {
    const r = refused([
      { kind: 'doc.set', item: 'problem', path: 'text', value: 'changed' },
      { kind: 'doc.del', item: 'nope' },
    ])
    expect(r.op).toBe(1)
  })

  test('a later op sees the earlier ones', () => {
    ok([
      { kind: 'doc.add', item: 'new', parent: 'review', value: { type: 'prose', text: 'x' } },
      { kind: 'doc.set', item: 'new', path: 'text', value: 'y' },
      { kind: 'doc.move', item: 'new', before: 'problem' },
    ])
  })

  test('a derived item cannot be edited', () => {
    const doc = examples.find((d) => indexItems(d).items.some((it) => it.derived))!
    const it = indexItems(doc).items.find((x) => x.derived)!
    for (const op of [
      { kind: 'doc.set', item: it.id, path: 'title', value: 'x' },
      { kind: 'doc.del', item: it.id },
      { kind: 'doc.move', item: it.id, after: it.block! },
      { kind: 'doc.add', item: 'zz', parent: it.id, value: {} },
    ] as DocOp[])
      expect(refused([op], doc).code).toBe('derived')
  })

  test('opProblem names what is wrong with an op read from a file', () => {
    expect(opProblem(null)).toMatch(/object/)
    expect(opProblem({ kind: 'doc.rename', item: 'x' })).toMatch(/kind/)
    expect(opProblem({ kind: 'doc.del' })).toMatch(/item/)
    expect(opProblem({ kind: 'doc.set', item: 'x', value: 1 })).toMatch(/path/)
    expect(opProblem({ kind: 'doc.set', item: 'x', path: 'p' })).toMatch(/value/)
    expect(opProblem({ kind: 'doc.add', item: 'x', parent: 'p', value: 1 })).toMatch(/value/)
    expect(opProblem({ kind: 'doc.add', item: 'x', value: {} })).toMatch(/parent/)
    expect(opProblem({ kind: 'doc.move', item: 'x' })).toMatch(/after/)
    expect(opProblem({ kind: 'doc.move', item: 'x', after: 'a', before: 'b' })).toMatch(/not both/)
    expect(opProblem({ kind: 'doc.del', item: 'x', after: 1 })).toMatch(/string/)
    expect(applyOps(DOC, [{ kind: 'doc.del' } as unknown as DocOp])).toMatchObject({
      ok: false,
      op: 0,
      code: 'bad-op',
    })
  })
})

/** Every non-derived item id in a document. */
const editable = (doc: ParleyDoc) =>
  indexItems(doc)
    .items.filter((it) => !it.derived)
    .map((it) => it.id)

// Each property runs a few hundred cases. They pass the 15 s default alone but not in a full run
// under load, so each test sets its own timeout.
describe('properties over the examples', () => {
  const docs = examples.filter((d) => !inspectDoc(d, d.id).errors.length)

  test('the examples pass check', () => {
    expect(docs.length).toBe(examples.length)
  })

  test('a set leaves every item outside the one it edits as it was', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...docs),
        fc.nat(),
        fc.string({ maxLength: 12 }),
        (doc, at, text) => {
          const items = indexItems(doc).items.filter((it) => !it.derived && it.kind !== 'document')
          const it = items[at % items.length]!
          const o = valueAt(doc, it.path) as Record<string, unknown> | undefined
          // A table cell with no value has no object to edit.
          if (typeof o !== 'object' || o === null) return
          const key = Object.keys(o).find((k) => k !== 'id' && typeof o[k] === 'string')
          if (!key) return
          const r = applyOps(
            doc,
            [{ kind: 'doc.set', item: it.id, path: key, value: text }],
            doc.id,
          )
          if (!r.ok) return
          const after = indexItems(r.doc)
          for (const other of indexItems(doc).items) {
            const ancestor = other.path.every((s, i) => it.path[i] === s)
            if (ancestor || other.derived) continue
            expect(valueAt(r.doc, after.byId.get(other.id)!.path), other.id).toEqual(
              valueAt(doc, other.path),
            )
          }
        },
      ),
      { seed, numRuns: 200 },
    )
  }, 60_000)

  test('add then remove restores the document', () => {
    fc.assert(
      fc.property(fc.constantFrom(...docs), fc.nat(), fc.boolean(), (doc, at, before) => {
        const items = indexItems(doc).items.filter(
          (it) => !it.derived && typeof it.path.at(-1) === 'number',
        )
        const it = items[at % items.length]!
        const o = valueAt(doc, it.path) as Record<string, unknown>
        if (o.id !== it.id) return
        const value = { ...o, id: 'zz-added' }
        const r = applyOps(
          doc,
          [
            {
              kind: 'doc.add',
              item: 'zz-added',
              parent: it.parent!,
              ...(before ? { before: it.id } : { after: it.id }),
              value,
            },
          ],
          doc.id,
        )
        if (!r.ok) return
        const back = applyOps(r.doc, [{ kind: 'doc.del', item: 'zz-added' }], doc.id)
        expect(back.ok && back.doc).toEqual(doc)
      }),
      { seed, numRuns: 200 },
    )
  }, 60_000)

  test('a batch on a document that passes check fails untouched or yields one that passes', () => {
    const op = (ids: string[]) =>
      fc.oneof(
        fc.record({
          kind: fc.constant('doc.set' as const),
          item: fc.constantFrom(...ids),
          path: fc.constantFrom('title', 'text', 'summary', 'detail', 'id', 'anchor.exact', 'x.y'),
          value: fc.oneof(fc.string({ maxLength: 8 }), fc.integer(), fc.constant(null)),
        }),
        fc.record({
          kind: fc.constant('doc.add' as const),
          item: fc.constantFrom('zz-a', 'zz-b', ...ids),
          parent: fc.constantFrom(...ids),
          value: fc.constantFrom(
            { type: 'prose', text: 'x' },
            { title: 'T', summary: 'S' },
            { prompt: 'Why?', kind: 'text' },
          ),
        }),
        fc.record({
          kind: fc.constant('doc.move' as const),
          item: fc.constantFrom(...ids),
          after: fc.constantFrom(...ids),
        }),
        fc.record({ kind: fc.constant('doc.del' as const), item: fc.constantFrom(...ids) }),
      )
    fc.assert(
      fc.property(
        fc
          .constantFrom(...docs)
          .chain((doc) =>
            fc.tuple(fc.constant(doc), fc.array(op(editable(doc)), { minLength: 1, maxLength: 4 })),
          ),
        ([doc, ops]) => {
          const before = JSON.stringify(doc)
          const r = applyOps(doc, ops as DocOp[], doc.id)
          expect(JSON.stringify(doc)).toBe(before)
          if (r.ok) expect(inspectDoc(r.doc, doc.id).errors).toEqual([])
          else expect(r.code).toMatch(/^[a-z-]+$/)
        },
      ),
      { seed, numRuns: 300 },
    )
  }, 60_000)
})

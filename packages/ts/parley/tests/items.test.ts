/**
 * The item id module: every addressable item in a document, its path, and how an address
 * resolves. Run over every example, and as properties over generated documents.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import fc from 'fast-check'
import { describe, expect, test } from 'vitest'

import type { Block } from '../src/blocks/types.ts'
import { inspectDoc, itemIds, type ParleyDoc } from '../src/lib/compose.ts'
import {
  childrenOf,
  fieldAt,
  indexItems,
  parseFieldPath,
  pathText,
  resolve,
  siblingsOf,
  singular,
  splitAddress,
  valueAt,
} from '../src/lib/items.ts'

const EXAMPLES = join(import.meta.dirname, '../examples')
const examples: [string, ParleyDoc][] = readdirSync(EXAMPLES, { recursive: true })
  .map(String)
  .filter((f) => f.endsWith('.json') && !f.endsWith('.answers.json'))
  .map((f) => [f, JSON.parse(readFileSync(join(EXAMPLES, f), 'utf8')) as ParleyDoc])

const seed = Number(process.env['PARLEY_FUZZ_SEED'] ?? 20261021)

describe('indexItems over the examples', () => {
  test.each(examples)('%s: ids are unique and cover every id check holds', (_, doc) => {
    const index = indexItems(doc)
    const ids = index.items.map((it) => it.id)
    expect(new Set(ids).size).toBe(ids.length)
    const held = new Set<string>([doc.id, ...(doc.questions ?? []).map((q) => q.id)])
    for (const b of doc.blocks) {
      held.add(b.id)
      for (const id of itemIds(b, doc) ?? []) held.add(id)
    }
    expect(new Set(ids)).toEqual(held)
  })

  test.each(examples)('%s: every item resolves to itself and its path holds it', (_, doc) => {
    const index = indexItems(doc)
    for (const it of index.items) {
      const r = resolve(index, it.id)
      expect(r.ok && r.item === it && r.field === undefined, it.id).toBe(true)
      // A table cell sits at `cells.<column id>` in its row, holding a bare value or nothing.
      if (it.kind === 'cell') {
        expect(it.path.slice(-2, -1), it.id).toEqual(['cells'])
        expect(`${it.parent}.${String(it.path.at(-1))}`, it.id).toBe(it.id)
        continue
      }
      const v = valueAt(doc, it.path) as Record<string, unknown>
      expect(typeof v, it.id).toBe('object')
      if (!it.derived && it.kind !== 'document')
        expect([v.id, `${it.parent}.${String(v.id ?? v.name)}`], it.id).toContain(it.id)
    }
  })

  test.each(examples)('%s: gains no id warning from check', (_, doc) => {
    expect(inspectDoc(doc, doc.id).warnings.filter((w) => w.includes('break CLI'))).toEqual([])
  })
})

const design = examples.find(([f]) => f.endsWith('orders-design-review.json'))![1]

describe('resolve', () => {
  const index = indexItems(design)
  test('a dotted id is matched whole; the rest after the longest id prefix is a field path', () => {
    expect(resolve(index, 'orders.status')).toMatchObject({
      ok: true,
      item: { id: 'orders.status', kind: 'column', parent: 'orders', block: 'schema' },
    })
    expect(resolve(index, 'orders.status.purpose')).toMatchObject({
      ok: true,
      item: { id: 'orders.status' },
      field: 'purpose',
    })
    expect(resolve(index, 'orders.title')).toMatchObject({ item: { id: 'orders' }, field: 'title' })
  })
  test('an id followed by a bare . names no field and fails', () => {
    const r = resolve(index, 'orders.status.')
    expect(r).toMatchObject({ ok: false, candidates: ['orders.status'] })
    expect(!r.ok && r.message).toContain('ends in .')
    expect(resolve(index, 'worker.')).toMatchObject({ ok: false })
  })
  test('kinds are the singular of the list key', () => {
    const cases = {
      steps: 'step',
      entries: 'entry',
      criteria: 'criterion',
      matches: 'match',
      boxes: 'box',
      statuses: 'status',
      status: 'status',
      class: 'class',
      axes: 'axis',
      phases: 'phase',
    }
    for (const [k, v] of Object.entries(cases)) expect(singular(k), k).toBe(v)
  })
  test('an unknown id fails with close ids', () => {
    const r = resolve(index, 'ordrs')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.candidates).toContain('orders')
  })
  test('kinds, paths, parents, children and siblings', () => {
    const it = index.byId.get('w-cancel')!
    expect(it).toMatchObject({ kind: 'step', block: 'worker', parent: 'worker' })
    expect(pathText(it.path)).toBe('blocks[5].steps[1]')
    expect(childrenOf(index, 'worker').map((c) => c.id)).toEqual([
      'w-load',
      'w-cancel',
      'w-write',
      'w-event',
    ])
    const sib = siblingsOf(index, it)
    expect(sib.before.map((s) => s.id)).toEqual(['w-load'])
    expect(sib.after.map((s) => s.id)).toEqual(['w-write', 'w-event'])
    expect(index.byId.get('worker')).toMatchObject({ kind: 'block', type: 'annotated-text' })
    expect(index.items[0]).toMatchObject({ id: design.id, kind: 'document', path: [] })
  })
  test('a question is an item; its options are fields', () => {
    const q = design.questions![0]!
    const it = index.byId.get(q.id)!
    expect(it).toMatchObject({ kind: 'question', parent: design.id })
    for (const o of q.options ?? []) expect(index.byId.has(o.id)).toBe(false)
  })
})

describe('field paths', () => {
  const q = {
    prompt: 'P',
    options: [
      { id: 'db', title: 'Database' },
      { id: 'mem', title: 'Memory' },
    ],
    tags: ['a', 'b'],
    anchor: { exact: 'x' },
  }
  test('keys, [id] picks and [n] picks on lists without ids', () => {
    const at = (p: string) => {
      const steps = parseFieldPath(p)
      if (typeof steps === 'string') throw new Error(steps)
      return fieldAt(q, steps)
    }
    expect(at('options[db].title')).toEqual({
      ok: true,
      path: ['options', 0, 'title'],
      value: 'Database',
    })
    expect(at('anchor.exact')).toMatchObject({ ok: true, value: 'x' })
    expect(at('tags[1]')).toMatchObject({ ok: true, value: 'b' })
    expect(at('options[1]')).toMatchObject({ ok: false })
    expect(at('options[nope]')).toEqual({ ok: false, message: 'no entry [nope] in "options"' })
    expect(at('missing')).toEqual({ ok: false, message: 'no field "missing"' })
  })
  test('malformed paths are messages', () => {
    for (const p of ['', 'a.', 'a[]', '.a', 'a..b'])
      expect(typeof parseFieldPath(p), p).toBe('string')
  })
  test('<doc>#<item> splits on the first #', () => {
    expect(splitAddress('review#filter')).toEqual({ doc: 'review', address: 'filter' })
    expect(splitAddress('filter')).toEqual({ address: 'filter' })
  })
})

/** A small document whose prose blocks carry the given ids. */
const proseDoc = (ids: string[]): ParleyDoc => ({
  id: 'gen',
  title: 'Generated',
  created: '2026-10-21',
  blocks: ids.map((id) => ({ id, type: 'prose', text: `Text of ${id}.` }) as Block),
})

describe('properties', () => {
  test('indexItems never throws, whatever the JSON', () => {
    fc.assert(
      fc.property(fc.anything(), (v) => {
        indexItems(v)
        indexItems({ id: 'x', blocks: [v, { id: 'b', type: 'plan', phases: v }] })
      }),
      { seed, numRuns: 300 },
    )
  })

  test('every id resolves to itself, dots and all; a longer address resolves to its longest id prefix', () => {
    const id = fc.stringMatching(/^[a-c][a-c.]{0,5}$/)
    fc.assert(
      fc.property(
        fc.uniqueArray(id, { minLength: 1, maxLength: 8 }),
        fc.stringMatching(/^[a-z]{1,4}$/),
        (ids, tail) => {
          const index = indexItems(proseDoc(ids))
          for (const x of ids) {
            const r = resolve(index, x)
            expect(r.ok && r.item.id).toBe(x)
            const longer = `${x}.${tail}`
            const want = [...ids, 'gen']
              .filter((p) => longer === p || longer.startsWith(`${p}.`))
              .sort((a, b) => b.length - a.length)[0]
            const r2 = resolve(index, longer)
            expect(r2.ok && r2.item.id).toBe(want)
          }
        },
      ),
      { seed, numRuns: 200 },
    )
  })

  test('resolution is stable across unrelated edits: a block added anywhere moves nothing else', () => {
    fc.assert(
      fc.property(fc.constantFrom(...examples.map(([, d]) => d)), fc.nat(), (doc, at) => {
        const before = indexItems(doc)
        const blocks = [...doc.blocks]
        blocks.splice(at % (blocks.length + 1), 0, {
          id: 'zz-added',
          type: 'prose',
          text: 'New.',
        } as Block)
        const after = indexItems({ ...doc, blocks })
        for (const it of before.items) {
          const r = resolve(after, it.id)
          expect(r.ok, it.id).toBe(true)
          if (!r.ok) continue
          expect(r.item.kind).toBe(it.kind)
          expect(r.item.parent).toBe(it.parent)
          if (it.kind !== 'document')
            expect(valueAt({ ...doc, blocks }, r.item.path)).toEqual(valueAt(doc, it.path))
        }
        expect(after.items.length).toBe(before.items.length + 1)
      }),
      { seed, numRuns: 100 },
    )
  })
})

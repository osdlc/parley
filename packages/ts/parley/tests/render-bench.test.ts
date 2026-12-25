import { join } from 'node:path'

import { expect, test } from 'vitest'

import { inspectDoc, renderDoc } from '../src/lib/compose.ts'
import {
  benchDocs,
  benchExamples,
  BENCH_EXAMPLES,
  interleaved,
  LARGE_COPIES,
  timeHeadOnly,
  tryRender,
  rendersWith,
  roundOrder,
  selectBench,
} from '../scripts/render-bench.ts'

const PKG = join(import.meta.dirname, '..')

test('the benchmark documents are the examples plus one large document, all valid', () => {
  const docs = benchDocs(PKG)
  expect(docs).toHaveLength(BENCH_EXAMPLES.length + 1)
  for (const d of docs) expect(inspectDoc(d, d.id), d.id).toEqual({ errors: [], warnings: [] })
  expect(new Set(docs.map((d) => d.id)).size).toBe(docs.length)
})

test('the large document is several times the largest example', () => {
  const docs = benchDocs(PKG)
  const large = docs.at(-1)!
  const blocks = docs.slice(0, -1).reduce((n, d) => n + d.blocks.length, 0)
  expect(large.blocks).toHaveLength(blocks * LARGE_COPIES)
  const sizes = docs.map((d) => renderDoc(d).length)
  expect(sizes.at(-1)).toBeGreaterThan(2 * Math.max(...sizes.slice(0, -1)))
})

test('rounds alternate the order of the sides', () => {
  expect(roundOrder(0, 'a', 'b')).toEqual(['a', 'b'])
  expect(roundOrder(1, 'a', 'b')).toEqual(['b', 'a'])
  expect(roundOrder(2, 'a', 'b')).toEqual(['a', 'b'])
})

test('interleaved runs both sides each round and drops the warm-up', async () => {
  const calls: string[] = []
  let n = 0
  const s = await interleaved(
    (side) => {
      calls.push(side)
      return ++n
    },
    { warmup: 1, rounds: 2 },
  )
  expect(calls).toEqual(['before', 'after', 'after', 'before', 'before', 'after'])
  expect(s).toEqual({ before: [4, 5], after: [3, 6] })
})

test('selectBench keeps every example when the base renders them all', () => {
  const examples = benchExamples(PKG)
  const { common, headOnly } = selectBench(examples, () => true)
  expect(headOnly).toEqual([])
  expect(common).toEqual(benchDocs(PKG))
})

test('selectBench makes an example the base rejects head-only and builds the large document without it', () => {
  const examples = benchExamples(PKG)
  const isNew = (d: { blocks: unknown[] }) =>
    d.blocks.some((b) => ['diff', 'code-flow'].includes((b as { type?: string }).type ?? ''))
  const codeDocs = examples.filter((e) => isNew(e.doc))
  expect(codeDocs.length).toBeGreaterThan(0)
  const { common, headOnly } = selectBench(examples, (d) => !isNew(d))
  expect(headOnly).toEqual(codeDocs)
  expect(common).toHaveLength(examples.length - codeDocs.length + 1)
  const blocks = common.slice(0, -1).reduce((n, d) => n + d.blocks.length, 0)
  expect(common.at(-1)!.blocks).toHaveLength(blocks * LARGE_COPIES)
  expect(common.some((d) => codeDocs.some((e) => e.doc === d))).toBe(false)
})

test('rendersWith is false for a document whose block type the renderer does not know', () => {
  const doc = benchExamples(PKG)[0]!.doc
  const unknown = { ...doc!, blocks: [{ id: 'x', type: 'no-such-block' }] } as unknown as typeof doc
  expect(rendersWith(renderDoc)(doc!)).toBe(true)
  expect(rendersWith(renderDoc)(unknown!)).toBe(false)
})

test('tryRender returns undefined for an unknown block type and rethrows any other error', () => {
  const unknown = new Error('block x: unknown type "nope"')
  expect(tryRender(() => 'page', benchExamples(PKG)[0]!.doc)).toBe('page')
  expect(
    tryRender(() => {
      throw unknown
    }, benchExamples(PKG)[0]!.doc),
  ).toBeUndefined()
  expect(() =>
    tryRender(() => {
      throw new Error('boom')
    }, benchExamples(PKG)[0]!.doc),
  ).toThrow('boom')
})

test('timeHeadOnly times each example after the warm-up and reports its gzip size', () => {
  const examples = benchExamples(PKG).slice(0, 2)
  const calls: string[] = []
  const out = timeHeadOnly(
    (d) => {
      calls.push(d.id)
      return 'x'.repeat(1000)
    },
    examples,
    { warmup: 2, rounds: 3 },
  )
  expect(out.map((o) => o.file)).toEqual(examples.map((e) => e.file))
  expect(calls).toHaveLength(2 * 5)
  for (const o of out) {
    expect(o.gzip).toBeGreaterThan(0)
    expect(o.gzip).toBeLessThan(100)
    expect(o.nodeMs).toBeGreaterThanOrEqual(0)
  }
})

/**
 * Extension blocks, `@osdlc/parley`: declare a block type with `defineBlock`, add it with
 * `registerBlock`, and read the registry (`BLOCKS`, `blockModule`). These are experimental. The
 * registry is per process, so this file registers `gauge` once and no other test file sees it.
 */
import { expect, test } from 'vitest'

import {
  BLOCKS,
  blockModule,
  checkDoc,
  defineBlock,
  escapeHtml,
  registerBlock,
  renderDoc,
  renderMarkdown,
} from '@osdlc/parley'
import type { ParleyDoc } from '@osdlc/parley'

/** A block of the new type: the fields `shape` names, beside the `id` and `type` every block has. */
interface Gauge {
  id: string
  type: 'gauge'
  title?: string
  value: number
  max: number
}

const gauge = defineBlock<Gauge>({
  type: 'gauge',
  category: 'data',
  tags: ['numbers'],
  summary: 'One value against a maximum.',
  example: { id: 'g', type: 'gauge', value: 3, max: 10 },
  shape: { value: 'number', max: 'number' },
  render: (b) => ({ left: `<p>${escapeHtml(b.value)} of ${escapeHtml(b.max)}</p>`, sections: [] }),
  check: (b, at) => (b.value > b.max ? [`${at}: \`value\` is above \`max\``] : []),
  markdown: (b) => `${b.value} of ${b.max}`,
})

/** A document with one gauge; the `Block` union does not know the new type, so it is cast. */
const doc = (value: number): ParleyDoc =>
  ({
    id: 'load',
    title: 'Load',
    created: '2026-10-18',
    blocks: [{ id: 'g', type: 'gauge', value, max: 10 }],
  }) as unknown as ParleyDoc

test('defineBlock returns the definition, and refuses a bad one where it is written', () => {
  expect(gauge.type).toBe('gauge')
  expect(() => defineBlock({ ...gauge, type: 'Not A Type' })).toThrow('lower-case words')
})

test('a registered block is checked, rendered and exported like a built-in one', () => {
  expect(BLOCKS['gauge']).toBeUndefined()
  registerBlock(gauge)
  expect(BLOCKS['gauge']).toBe(gauge)
  expect(blockModule('gauge')).toBe(gauge)

  expect(checkDoc(doc(3))).toEqual([])
  expect(checkDoc(doc(30)).join('\n')).toContain('`value` is above `max`')
  expect(renderDoc(doc(3))).toContain('3 of 10')
  expect(renderMarkdown(doc(3))).toContain('3 of 10')

  // A second block of the same type cannot replace the first.
  expect(() => registerBlock(gauge)).toThrow('already registered')
})

test('the registry holds the built-in blocks, and blockModule finds only registered types', () => {
  expect(Object.keys(BLOCKS)).toContain('prose')
  expect(blockModule('prose')).toBe(BLOCKS['prose'])
  expect(blockModule('no-such-block')).toBeUndefined()
  expect(blockModule('constructor')).toBeUndefined()
})

/** `defineBlock` and the registry: what a definition must hold, and what registering does. */
import { afterEach, describe, expect, test } from 'vitest'

import { defineBlock } from '../src/blocks/define.ts'
import { BLOCKS, registerBlock, unregisterBlock } from '../src/blocks/index.ts'
import { typesIn } from '../src/lib/catalogue.ts'

const good = () => ({
  type: 'gauge',
  category: 'data' as const,
  tags: ['numbers'] as const,
  summary: 'One value against a maximum.',
  example: { id: 'g', type: 'gauge', value: 1 },
  shape: { value: 'number' as const },
  render: () => ({ left: '', sections: [] }),
  check: () => [],
  markdown: () => '',
})

const bad = (over: Record<string, unknown>) => () =>
  defineBlock({ ...good(), ...over } as unknown as Parameters<typeof defineBlock>[0])

describe('defineBlock', () => {
  test('returns a valid definition as given', () => {
    const d = good()
    expect(defineBlock(d)).toBe(d)
  })

  test.each([
    ['a type with capitals', { type: 'Gauge' }, 'lower-case words'],
    ['a type with a space', { type: 'big gauge' }, 'lower-case words'],
    ['an unknown category', { category: 'misc' }, '`category` must be one of: writing'],
    ['an unknown tag', { tags: ['numbers', 'shiny'] }, 'tag "shiny" is not in the closed list'],
    ['tags that are not a list', { tags: 'numbers' }, '`tags` must be a list'],
    ['an empty summary', { summary: ' ' }, '`summary` must be one line'],
    ['a two-line summary', { summary: 'a\nb' }, '`summary` must be one line'],
    ['no shape', { shape: undefined }, '`shape` must be an object'],
    ['no render', { render: undefined }, '`render` must be a function'],
    ['no check', { check: 1 }, '`check` must be a function'],
    ['no markdown', { markdown: undefined }, '`markdown` must be a function'],
    ['a nodeIds that is not a function', { nodeIds: [] }, '`nodeIds` must be a function'],
    ['a css that is a number', { css: 1 }, '`css` must be a string or a function'],
    ['an example of another type', { example: { id: 'g', type: 'x' } }, 'block of type "gauge"'],
    ['an example with no id', { example: { type: 'gauge' } }, 'with an `id`'],
    ['notes with no about', { notes: { fields: {} } }, '`notes` must hold `about`'],
    [
      'notes with a non-string line',
      { notes: { about: 'a', fields: { v: 1 } } },
      '`notes` must hold',
    ],
  ])('rejects %s', (_, over, message) => {
    expect(bad(over)).toThrow(message)
    expect(bad(over)).toThrow('defineBlock')
  })

  test('accepts css as a string or a function, and notes', () => {
    expect(() => defineBlock({ ...good(), css: '.g{}' })).not.toThrow()
    expect(() => defineBlock({ ...good(), css: () => '.g{}' })).not.toThrow()
    expect(() =>
      defineBlock({ ...good(), notes: { about: 'A gauge.', fields: { value: 'The value.' } } }),
    ).not.toThrow()
  })
})

describe('registerBlock', () => {
  afterEach(() => unregisterBlock('gauge'))

  test('adds the block to every view', () => {
    registerBlock(defineBlock(good()))
    expect(BLOCKS.gauge).toBeDefined()
    expect(BLOCKS.gauge).toMatchObject({
      category: 'data',
      tags: ['numbers'],
      summary: 'One value against a maximum.',
    })
    expect(BLOCKS.gauge?.example).toEqual({ id: 'g', type: 'gauge', value: 1 })
    expect(typesIn('data')).toContain('gauge')
  })

  test('refuses a type that is taken', () => {
    expect(() => registerBlock({ ...defineBlock(good()), type: 'prose' })).toThrow(
      'block type "prose" is already registered',
    )
    registerBlock(defineBlock(good()))
    expect(() => registerBlock(defineBlock(good()))).toThrow('already registered')
  })

  test('unregister removes it everywhere', () => {
    registerBlock(defineBlock(good()))
    unregisterBlock('gauge')
    expect(BLOCKS.gauge).toBeUndefined()
    expect(typesIn('data')).not.toContain('gauge')
  })
})

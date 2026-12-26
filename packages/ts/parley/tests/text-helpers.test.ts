/** `cut`, `plural`, `proseWords` and inline code in `prose`: text helpers the server and the page script share. */
import { expect, test } from 'vitest'

import { cut, plural, prose, proseWords } from '../src/lib/prose-kit.ts'

test('cut keeps a text that fits, and fills the limit with the mark in one that does not', () => {
  expect(cut('ten chars.', 10)).toBe('ten chars.')
  expect(cut('eleven char', 10)).toBe('eleven ch…')
  expect(cut('eleven char', 10)).toHaveLength(10)
})

test('cut leaves no space before the mark, and keeps the line breaks of quoted code', () => {
  expect(cut('one two three', 5)).toBe('one…')
  expect(cut('a\n  b\n  c', 7)).toBe('a\n  b…')
})

test('plural takes an s, or the plural it is given', () => {
  expect([0, 1, 2].map((n) => plural(n, 'thread'))).toEqual(['0 threads', '1 thread', '2 threads'])
  expect(plural(1, 'new reply', 'new replies')).toBe('1 new reply')
  expect(plural(3, 'new reply', 'new replies')).toBe('3 new replies')
})

test('a line break at either end of inline code goes outside it, and one inside it stays', () => {
  const fence = ['```', 'a <b>', 'c', '```'].join('\n')
  expect(prose(fence, true)).toBe(
    '<p><code></code>\n<code>a &lt;b&gt;\nc</code>\n<code></code></p>',
  )
  expect(prose('See `a b` now', true)).toBe('<p>See <code>a b</code> now</p>')
})

test('proseWords takes the marks out of prose text and keeps its words on one line', () => {
  expect(
    proseWords('**Split** the [orders](docs/a.md) table with `ALTER`,\nsee [[design|the design]].'),
  ).toBe('Split the orders table with ALTER, see the design.')
  expect(proseWords('- one\n- two [[plan]]')).toBe('one two plan')
})

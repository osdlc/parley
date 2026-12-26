/** `cut` and `plural`, the text helpers the server and the page script share. */
import { expect, test } from 'vitest'

import { cut, plural } from '../src/lib/prose-kit.ts'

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

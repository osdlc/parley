/**
 * The browser build's stand-ins for `node:path` and `node:crypto` (src/browser/) give node's
 * results: the page library must render the same page in a browser as under node.
 */
import { createHash } from 'node:crypto'
import { posix } from 'node:path'

import fc from 'fast-check'
import { describe, expect, test } from 'vitest'

import { createHash as browserHash } from '../src/browser/crypto.ts'
import * as path from '../src/browser/path.ts'

const nodeHex = (s: string) => createHash('sha256').update(s).digest('hex')
const browserHex = (s: string) => browserHash('sha256').update(s).digest('hex')

/** Paths built from the segments a document's paths hold. */
const segment = fc.constantFrom('', '.', '..', 'a', 'b', 'src', 'x', 'file.ts', '.hidden', 'a.b.c')
const pathArb = fc
  .tuple(fc.boolean(), fc.array(segment, { maxLength: 6 }), fc.boolean())
  .map(([abs, parts, trail]) => `${abs ? '/' : ''}${parts.join('/')}${trail ? '/' : ''}`)

describe('sha256', () => {
  test('known vectors', () => {
    expect(browserHex('')).toBe(nodeHex(''))
    expect(browserHex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })

  test('matches node for any text, across block boundaries', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (s) => {
        expect(browserHex(s)).toBe(nodeHex(s))
      }),
    )
    for (let n = 50; n < 140; n++) expect(browserHex('x'.repeat(n))).toBe(nodeHex('x'.repeat(n)))
  })

  test('update can be called more than once', () => {
    expect(browserHash('sha256').update('ab').update('c').digest('hex')).toBe(nodeHex('abc'))
  })
})

describe('posix path', () => {
  test('normalize, dirname, basename and extname match node', () => {
    fc.assert(
      fc.property(pathArb, (p) => {
        expect(path.normalize(p)).toBe(posix.normalize(p))
        expect(path.dirname(p)).toBe(posix.dirname(p))
        expect(path.basename(p)).toBe(posix.basename(p))
        expect(path.extname(p)).toBe(posix.extname(p))
      }),
      { numRuns: 2000 },
    )
  })

  test('join matches node', () => {
    fc.assert(
      fc.property(fc.array(pathArb, { maxLength: 4 }), (parts) => {
        expect(path.join(...parts)).toBe(posix.join(...parts))
      }),
      { numRuns: 2000 },
    )
  })

  test('resolve and relative match node for absolute paths', () => {
    const abs = pathArb.map((p) => `/${p}`)
    fc.assert(
      fc.property(abs, abs, (a, b) => {
        expect(path.resolve(a, b)).toBe(posix.resolve(a, b))
        expect(path.relative(a, b)).toBe(posix.relative(a, b))
      }),
      { numRuns: 2000 },
    )
  })
})

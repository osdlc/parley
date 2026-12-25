import { expect, test } from 'vitest'

import { packedEntry } from '../scripts/npm-pack.ts'

const entry = { filename: 'osdlc-parley-0.5.0.tgz', files: [{ path: 'README.md' }] }

test('reads the list npm 11 prints', () => {
  expect(packedEntry(JSON.stringify([entry]))).toEqual(entry)
})

test('reads the object keyed by package name that npm 12 prints', () => {
  expect(packedEntry(JSON.stringify({ '@osdlc/parley': entry }, null, 2))).toEqual(entry)
})

test('skips what a prepack script printed before the JSON', () => {
  expect(
    packedEntry(`> parley@0.5.0 build\nbundle: wrote dist\n${JSON.stringify([entry])}`),
  ).toEqual(entry)
})

test('fails when no package is described', () => {
  expect(() => packedEntry('[]')).toThrow('described no package')
})

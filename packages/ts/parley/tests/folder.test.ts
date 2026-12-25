/** A folder as a map of files (scripts/folder.ts): reading it whole and writing it exactly. */
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterAll, describe, expect, test } from 'vitest'

import { readTree, sameBytes, sha256, writeExactly } from '../scripts/folder.ts'

const roots: string[] = []
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true })
})

/** A temp folder holding `files`, by path relative to it. */
function folder(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'parley-folder-'))
  roots.push(root)
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), text)
  }
  return root
}

/** A tree's contents as text, for comparing with `files`. */
const asText = (tree: Map<string, Buffer>) =>
  new Map([...tree].map(([rel, data]) => [rel, data.toString('utf8')]))
const files = new Map([
  ['parley.mjs', 'bundle'],
  ['examples/b.json', '{}'],
  ['answers.md', '# Answers\n'],
])

describe('writing the folder', () => {
  test('removes what is not wanted, empty folders too, and sets modes', () => {
    const dir = folder({
      'blocks.md': 'retired',
      'old/deep/file.txt': 'x',
      'examples/gone.json': '{}',
      'answers.md': 'old',
    })
    const removed = writeExactly(dir, files, (rel) => (rel === 'parley.mjs' ? 0o755 : undefined))
    expect(removed).toEqual(['blocks.md', 'examples/gone.json', 'old/deep/file.txt'])
    expect(existsSync(join(dir, 'old'))).toBe(false)
    expect([...asText(readTree(dir))].sort()).toEqual([...files].sort())
    expect(statSync(join(dir, 'parley.mjs')).mode & 0o777).toBe(0o755)
  })

  test('bytes are hashed and written as they are, not as decoded text', () => {
    const binary = Buffer.from([0xff, 0xfe, 0x00, 0x80])
    const dir = folder()
    writeExactly(dir, new Map([['blob.bin', binary]]))
    expect(readFileSync(join(dir, 'blob.bin')).equals(binary)).toBe(true)
    expect(sha256(readTree(dir).get('blob.bin')!)).toBe(
      createHash('sha256').update(binary).digest('hex'),
    )
    expect(sameBytes(readTree(dir).get('blob.bin'), binary)).toBe(true)
    expect(sameBytes(undefined, binary)).toBe(false)
  })

  test('a missing folder reads as empty', () => {
    expect(readTree(join(folder(), 'missing')).size).toBe(0)
  })

  test('a symlink in the folder is refused with its name, not followed', () => {
    const outside = folder({ 'secret.txt': 'x' })
    const dir = folder({ 'a.md': 'a' })
    symlinkSync(outside, join(dir, 'linked'))
    expect(() => readTree(dir)).toThrow(/linked in .* is a symlink/)
    expect(existsSync(join(outside, 'secret.txt'))).toBe(true)
  })
})

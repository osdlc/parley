/** `shellArg` and `shortArg`: a quoted name must reach a real shell as the same text. */
import { describe, expect, test } from 'vitest'
import { spawnRunner } from '@osdlc/command-seam'

import { shellArg, shortArg } from '../src/lib/cli-path.ts'

const bash = spawnRunner('bash')
const echoed = (quoted: string) =>
  bash.run(['-c', `printf %s -- ${quoted}`], { cwd: process.cwd() }).stdout

describe('shellArg', () => {
  test.each([
    ['plain', 'docs/parley'],
    ['space', 'my docs'],
    ['single quote', "it's"],
    ['dollar', '$HOME'],
    ['double quote', 'say "hi"'],
    ['newline', 'a\nb'],
    ['unicode', 'né/日本'],
    ['backtick', 'a`b`'],
    ['semicolon and ampersand', 'a;b&c'],
    ['tilde', '~tilde'],
    ['empty', ''],
  ])('%s round-trips through bash', (_, name) => {
    expect(echoed(shellArg(name))).toBe(`--${name}`)
  })

  test('a leading dash gets ./ so it is not a flag', () => {
    expect(shellArg('-dash')).toBe('./-dash')
    expect(echoed(shellArg('-dash'))).toBe('--./-dash')
  })

  test('safe names stay bare', () => {
    expect(shellArg('docs/a-b_c.d')).toBe('docs/a-b_c.d')
  })
})

describe('shortArg', () => {
  test('is relative only when shorter, and quoted', () => {
    expect(shortArg('/w/docs/sp ace', '/w')).toBe("'docs/sp ace'")
    expect(shortArg('/w/docs', '/w/docs')).toBe('/w/docs')
    expect(shortArg('/w/docs')).toBe('/w/docs')
    expect(shortArg('/a/b', '/x/y/z/q')).toBe('/a/b')
  })
})
